use crate::{
    Document, EntryKind, Names, Source, Stamp, index::Index, is_note, media, missing, parse::parse,
    valid,
};
#[cfg(feature = "native")]
use std::path::Path;
use std::{
    collections::{HashMap, VecDeque},
    io,
    sync::{
        Arc, Mutex,
        atomic::{AtomicU64, Ordering},
    },
};

#[derive(Default, Debug)]
pub struct Catalog {
    pub files: Vec<String>,
    /// The cataloged attachments (images and the like) in scan order.
    pub media: Vec<String>,
    pub revision: u64,
    pub initial: Option<String>,
    pub(crate) names: Names,
    pub(crate) stamps: HashMap<String, Stamp>,
}
impl Catalog {
    pub fn contains(&self, name: &str) -> bool {
        self.stamps.contains_key(name)
    }
    /// Finishes a scan: the root README or the first file opens first, and the revision rises with the stamps.
    /// Answers `None` when nothing changed, so the caller keeps its catalog.
    fn finish(mut next: Catalog, previous: &Catalog) -> Option<Catalog> {
        if previous.revision != 0 && next.stamps == previous.stamps {
            return None;
        }
        next.revision = previous.revision + 1;
        next.initial = next
            .files
            .iter()
            .find(|f| {
                f.rsplit_once('.')
                    .is_some_and(|(stem, _)| stem.eq_ignore_ascii_case("readme"))
            })
            .or(next.files.first())
            .cloned();
        Some(next)
    }
}

mod edit;
pub use edit::*;
pub struct Workspace {
    editing: bool,
    saves: AtomicU64,
    writer: Mutex<()>,
    source: Arc<dyn Source>,
    pub folder: String,
    snapshot: Mutex<Arc<Catalog>>,
    scans: AtomicU64,
    syntax: Mutex<VecDeque<(Stamp, Arc<Document>)>>,
    pub(crate) index: Mutex<Index>,
}
impl Workspace {
    #[cfg(feature = "native")]
    pub fn open(path: impl AsRef<Path>) -> io::Result<Self> {
        let source = Arc::new(crate::CapSource::open(path.as_ref())?);
        let folder = path
            .as_ref()
            .canonicalize()?
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_else(|| "/".into());
        Self::with_source(&folder, source)
    }
    /// A workspace over any source: the local folder, or entries and texts a host supplies.
    pub fn with_source(folder: &str, source: Arc<dyn Source>) -> io::Result<Self> {
        let ws = Self {
            editing: false,
            saves: AtomicU64::new(0),
            writer: Mutex::new(()),
            source,
            folder: folder.to_owned(),
            snapshot: Mutex::default(),
            scans: AtomicU64::new(0),
            syntax: Mutex::default(),
            index: Mutex::default(),
        };
        ws.refresh()?;
        Ok(ws)
    }
    pub fn catalog(&self) -> Arc<Catalog> {
        self.snapshot.lock().unwrap().clone()
    }
    pub fn refresh(&self) -> io::Result<Arc<Catalog>> {
        let id = self.scans.load(Ordering::Acquire);
        let mut current = self.snapshot.lock().unwrap();
        if id == self.scans.load(Ordering::Acquire) {
            let mut next = Catalog::default();
            self.scan_into(&mut next)?;
            if let Some(next) = Catalog::finish(next, &current) {
                self.source.scanned(&next);
                *current = Arc::new(next)
            }
            self.scans.fetch_add(1, Ordering::Release);
        }
        Ok(current.clone())
    }
    // The one scan path, for every source: each directory is sorted naturally and case-insensitively, a
    // folder's contents follow at the folder's place, and hidden paths, links and node_modules stay out.
    fn scan_into(&self, out: &mut Catalog) -> io::Result<()> {
        fn walk(source: &dyn Source, dir: &str, out: &mut Catalog) -> io::Result<()> {
            let mut entries: Vec<_> = source
                .list(dir)?
                .into_iter()
                .filter(|entry| valid(&entry.name))
                .collect();
            entries.sort_by(|a, b| {
                natord::compare(&a.name.to_lowercase(), &b.name.to_lowercase())
                    .then_with(|| a.name.cmp(&b.name))
            });
            for entry in entries {
                let path = if dir.is_empty() {
                    entry.name.clone()
                } else {
                    format!("{dir}/{}", entry.name)
                };
                match entry.kind {
                    EntryKind::Dir => {
                        let _ = walk(source, &path, out);
                    }
                    EntryKind::File if is_note(&path) || media(&path).is_some() => {
                        if is_note(&path) {
                            out.files.push(path.clone())
                        } else {
                            out.media.push(path.clone())
                        }
                        out.names.add(&path);
                        out.stamps.insert(path, entry.stamp());
                    }
                    _ => (),
                }
            }
            Ok(())
        }
        walk(self.source.as_ref(), "", out)
    }
    pub fn asset(&self, file: &str) -> io::Result<(std::fs::File, &'static str)> {
        let mime = media(file).ok_or_else(missing)?;
        Ok((self.source.open_asset(file)?, mime))
    }
    pub fn read(&self, file: &str) -> io::Result<Document> {
        let library = self.refresh()?;
        self.document(&library, file)
    }
    pub fn document(&self, library: &Catalog, file: &str) -> io::Result<Document> {
        if !is_note(file) || !library.contains(file) {
            return Err(missing());
        }
        let key = library.stamps[file];
        let mut input = self.source.open(file)?;
        if input.stamp()? != key {
            return Err(io::Error::other(
                "File changed during scan. Refresh to retry.",
            ));
        }
        let cached = self
            .syntax
            .lock()
            .unwrap()
            .iter()
            .find(|(stamp, d)| *stamp == key && d.file == file)
            .map(|(_, d)| d.clone());
        let mut doc = if let Some(d) = cached {
            (*d).clone()
        } else {
            const MAX: u64 = 32 * 1024 * 1024;
            if key.length > MAX {
                return Err(io::Error::other("Markdown file exceeds 32 MiB"));
            }
            let source = input.read_to_string(MAX + 1)?;
            if source.len() as u64 > MAX || input.stamp()? != key {
                return Err(io::Error::other("File changed during read"));
            }
            let (root, outline) = parse(&source)?;
            let d = Document {
                source: source.into(),
                root,
                outline,
                file: file.to_owned(),
                revision: 0,
            };
            if key.length <= 256 * 1024 {
                let mut cache = self.syntax.lock().unwrap();
                cache.retain(|(_, c)| c.file != file);
                cache.push_front((key, Arc::new(d.clone())));
                cache.truncate(32)
            }
            d
        };
        doc.revision = library.revision;
        doc.root.resolve(library, file);
        Ok(doc)
    }
}
