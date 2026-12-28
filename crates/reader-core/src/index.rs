use crate::{Catalog, Destination, Kind, Node, Stamp, Workspace};
use serde::Serialize;
use std::{collections::HashMap, io, ops::Range, sync::Arc};

#[derive(Debug, Serialize, Clone)]
pub struct Hit {
    pub file: String,
    pub excerpt: String,
    pub start: usize,
    pub end: usize,
    pub revision: u64,
}
#[derive(Debug, Serialize)]
pub struct Results {
    pub revision: u64,
    pub results: Vec<Hit>,
    pub truncated: bool,
    pub skipped: Vec<String>,
}
#[derive(Default)]
struct Projection {
    text: String,
    folded: String,
    spans: Vec<(Range<usize>, Range<usize>, Range<usize>)>,
    links: Vec<(String, bool, usize, Range<usize>)>,
}
impl Projection {
    fn push(&mut self, s: &str, span: Range<usize>) {
        let start = self.text.len();
        let low = self.folded.len();
        self.text.push_str(s);
        self.folded.push_str(&s.to_lowercase());
        self.spans
            .push((low..self.folded.len(), start..self.text.len(), span))
    }
    fn visit(&mut self, n: &Node) {
        use Kind::*;
        let block = matches!(
            n.kind,
            Paragraph
                | Heading(..)
                | List(_)
                | Item
                | Cell
                | Row
                | Quote
                | Fence(_)
                | Callout { .. }
                | Properties(_)
                | Term
                | Description
                | Rule
                | Break(true)
        );
        let r = n.span.clone();
        if block {
            self.push("\n", r.clone())
        }
        match &n.kind {
            Text(s) | Code(s) => self.push(s, r.clone()),
            Math(..) => {
                let text = n.text();
                self.push(&text, r.clone())
            }
            Break(false) => self.push(" ", r.clone()),
            Ref(link) if !link.image && !matches!(link.dest, Destination::External(_)) => {
                self.links
                    .push((link.raw.clone(), link.wiki, self.text.len(), r.clone()));
            }
            Properties(p) => {
                for (k, v) in p {
                    self.push(&format!("{k} {v}\n"), r.clone())
                }
            }
            Callout { title, .. } => self.push(&format!("{title}\n"), r.clone()),
            _ => (),
        }
        for child in &n.children {
            self.visit(child)
        }
        if block {
            self.push("\n", r)
        }
    }
    fn position(&self, offset: usize, end: bool) -> (usize, usize) {
        let i = self
            .spans
            .partition_point(|(range, _, _)| range.end <= offset);
        let (fold, text, src) = &self.spans[i];
        let original = &self.text[text.clone()];
        let shift = if original.is_ascii() {
            offset - fold.start + usize::from(end)
        } else {
            let mut pos = fold.start;
            original
                .char_indices()
                .find_map(|(i, c)| {
                    pos += c.to_lowercase().map(char::len_utf8).sum::<usize>();
                    (offset < pos).then(|| i + if end { c.len_utf8() } else { 0 })
                })
                .unwrap_or(original.len())
        };
        let source = if src.len() == text.len() {
            src.start + shift
        } else if end {
            src.end
        } else {
            src.start
        };
        (text.start + shift, source)
    }
    fn excerpt(&self, matched: Range<usize>) -> String {
        let start = self
            .text
            .ceil_char_boundary(matched.start.saturating_sub(95));
        let end = self
            .text
            .floor_char_boundary((matched.end + 140).min(self.text.len()));
        let before = &self.text[start..matched.start];
        let after = &self.text[matched.end..end];
        let start = before.rfind('\n').map_or(start, |i| start + i + 1);
        let end = after.find('\n').map_or(end, |i| matched.end + i);
        self.text[start..end].trim().to_owned()
    }
}
#[derive(Default)]
pub(crate) struct Index {
    pub(crate) network: Option<crate::graph::Network>,
    revision: u64,
    skipped: Vec<String>,
    entries: HashMap<String, (Stamp, Arc<Projection>)>,
}
impl Index {
    pub(crate) fn connections(&self, catalog: &Catalog) -> crate::graph::Network {
        crate::graph::Network::new(
            catalog,
            self.entries.iter().map(|(file, (_, p))| {
                (
                    file.as_str(),
                    p.links.iter().filter_map(move |(raw, wiki, ..)| {
                        match catalog.resolve(file, raw, *wiki, false) {
                            Destination::Local { file, .. } => Some(file),
                            _ => None,
                        }
                    }),
                )
            }),
        )
    }
}
impl Workspace {
    pub(crate) fn indexed(
        &self,
        catalog: &Catalog,
        cancel: impl Fn() -> bool,
    ) -> io::Result<std::sync::MutexGuard<'_, Index>> {
        let revision = catalog.revision;
        let mut index = self.index.lock().unwrap();
        let interrupted = || io::Error::new(io::ErrorKind::Interrupted, "Search superseded");
        if index.revision != revision || !index.skipped.is_empty() {
            let mut skipped = vec![];
            let mut entries = HashMap::new();
            // A single producer bounds disk work. Readers can still open documents concurrently.
            for file in &catalog.files {
                if cancel() {
                    return Err(interrupted());
                }
                let stamp = catalog.stamps[file];
                if let Some((old, p)) = index.entries.get(file)
                    && *old == stamp
                {
                    entries.insert(file.clone(), (stamp, p.clone()));
                    continue;
                }
                if let Ok(doc) = self.document(catalog, file) {
                    let mut p = Projection::default();
                    p.visit(&doc.root);
                    entries.insert(file.clone(), (stamp, Arc::new(p)));
                } else {
                    skipped.push(file.clone());
                }
            }
            if self.catalog().revision != revision || cancel() {
                return Err(interrupted());
            }
            *index = Index {
                network: None,
                revision,
                skipped,
                entries,
            };
        }
        Ok(index)
    }

    pub fn search(&self, query: &str, backlinks: Option<&str>) -> io::Result<Results> {
        self.search_until(query, backlinks, || false)
    }
    pub fn search_until(
        &self,
        query: &str,
        backlinks: Option<&str>,
        cancel: impl Fn() -> bool,
    ) -> io::Result<Results> {
        let catalog = self.refresh()?;
        let revision = catalog.revision;
        let mut out = Results {
            revision,
            results: vec![],
            truncated: false,
            skipped: vec![],
        };
        let q = query.trim().to_lowercase();
        if backlinks.map_or(q.is_empty(), |f| !catalog.contains(f)) {
            return Ok(out);
        }
        let index = self.indexed(&catalog, &cancel)?;
        let interrupted = || io::Error::new(io::ErrorKind::Interrupted, "Search superseded");
        out.skipped.clone_from(&index.skipped);
        for file in &catalog.files {
            if cancel() {
                return Err(interrupted());
            }
            let Some((_, p)) = index.entries.get(file) else {
                continue;
            };
            let hit = |offset, start, end| Hit {
                file: file.clone(),
                excerpt: p.excerpt(offset),
                start,
                end,
                revision,
            };
            if let Some(target) = backlinks {
                if file != target
                    && let Some((_, _, offset, r)) = p.links.iter().find(|(raw, wiki, ..)| {
                        matches!(catalog.resolve(file, raw, *wiki, false), Destination::Local { file, .. } if file == target)
                    })
                {
                    out.results.push(hit(*offset..*offset, r.start, r.end))
                }
            } else {
                for (at, _) in p.folded.match_indices(&q) {
                    if out.results.len() == 200 {
                        out.truncated = true;
                        return Ok(out);
                    }
                    let (offset, start) = p.position(at, false);
                    let (stop, end) = p.position(at + q.len() - 1, true);
                    out.results.push(hit(offset..stop, start, end))
                }
            }
        }
        Ok(out)
    }
}

// These change files on disk; the memory source has its own tests in snapshot.rs.
#[cfg(all(test, feature = "native"))]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn membership_changes_reuse_text_and_retarget_links() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        fs::create_dir(root.join("notes")).unwrap();
        fs::write(root.join("notes/start.md"), "[[Guide]]").unwrap();
        fs::write(root.join("Guide.md"), "").unwrap();
        let ws = Workspace::open(root).unwrap();
        let count = |file| ws.search("", Some(file)).unwrap().results.len();
        assert_eq!(count("Guide.md"), 1);
        let text = || ws.index.lock().unwrap().entries["notes/start.md"].1.clone();
        let before = text();
        fs::write(root.join("notes/guide.md"), "").unwrap();
        assert_eq!(count("notes/guide.md"), 1);
        assert_eq!(count("Guide.md"), 0);
        assert!(Arc::ptr_eq(&before, &text()));
        fs::rename(root.join("notes/guide.md"), root.join("notes/other.md")).unwrap();
        assert_eq!(count("Guide.md"), 1);
        assert!(Arc::ptr_eq(&before, &text()));
    }
}
