//! A source a host feeds: the entries of its listing and the texts it has read so far. `open` answers `NEED_TEXT`
//! for a note whose text is still missing, so a host reads pages one by one within its budget.
use crate::{Catalog, Entry, EntryKind, Opened, Source, Stamp, missing, unsupported};
use std::{
    collections::{HashMap, HashSet},
    io,
    sync::{Arc, Mutex},
};

/// The directory and the name of a path relative to the root.
pub(crate) fn split(path: &str) -> (&str, &str) {
    path.rsplit_once('/').unwrap_or(("", path))
}

#[derive(Default)]
struct State {
    dirs: HashMap<String, HashMap<String, Entry>>,
    texts: HashMap<String, Arc<str>>,
    failed: HashSet<String>,
    order: Vec<String>,
    writable: bool,
}
// A host may list files alone: the folders on their paths are directories then.
fn folders(dirs: &mut HashMap<String, HashMap<String, Entry>>) {
    let keys: Vec<String> = dirs.keys().filter(|d| !d.is_empty()).cloned().collect();
    for dir in keys {
        let mut path = String::new();
        for part in dir.split('/') {
            dirs.entry(path.clone())
                .or_default()
                .entry(part.to_owned())
                .or_insert_with(|| Entry::new(part, EntryKind::Dir, 0, None));
            path = if path.is_empty() {
                part.to_owned()
            } else {
                format!("{path}/{part}")
            };
        }
    }
}

impl State {
    fn entry(&self, path: &str) -> Option<&Entry> {
        let (dir, name) = split(path);
        self.dirs.get(dir)?.get(name)
    }
}

pub struct SnapshotSource {
    budget: usize,
    state: Mutex<State>,
}
impl SnapshotSource {
    /// A source whose host may supply `budget` bytes of text; `partial` reports when notes stay beyond it.
    pub fn new(budget: usize) -> Self {
        Self {
            budget,
            state: Mutex::default(),
        }
    }
    fn lock(&self) -> std::sync::MutexGuard<'_, State> {
        self.state.lock().unwrap()
    }
    /// Replaces the listing; the next `Workspace::refresh` scans it. A changed entry is a new note to the core:
    /// its held text and its failure no longer apply, so the host is asked for it again. Texts of entries that
    /// left the listing are dropped; they could never be asked for again.
    pub fn load(&self, entries: impl IntoIterator<Item = (String, Entry)>) {
        let mut state = self.lock();
        let mut dirs: HashMap<String, HashMap<String, Entry>> = HashMap::new();
        let mut listed = HashSet::new();
        for (dir, entry) in entries {
            let path = if dir.is_empty() {
                entry.name.clone()
            } else {
                format!("{dir}/{}", entry.name)
            };
            if state.entry(&path) != Some(&entry) {
                state.failed.remove(&path);
                state.texts.remove(&path);
            }
            listed.insert(path);
            dirs.entry(dir)
                .or_default()
                .insert(entry.name.clone(), entry);
        }
        state.texts.retain(|path, _| listed.contains(path));
        folders(&mut dirs);
        state.dirs = dirs;
    }
    /// Supplies the texts of notes as `(file, text)`, replacing earlier ones.
    pub fn put_texts(
        &self,
        files: impl IntoIterator<Item = (impl Into<String>, impl Into<String>)>,
    ) {
        let mut state = self.lock();
        for (file, text) in files {
            let (file, text): (String, String) = (file.into(), text.into());
            state.failed.remove(&file);
            state.texts.insert(file, Arc::from(text));
        }
    }
    /// Notes the host could not read; they are not asked for again until their entry changes.
    pub fn fail(&self, files: impl IntoIterator<Item = impl Into<String>>) {
        self.lock().failed.extend(files.into_iter().map(Into::into));
    }
    fn missing_notes(&self, state: &State) -> Vec<(Option<u64>, usize, String, u64)> {
        state
            .order
            .iter()
            .enumerate()
            .filter(|(_, file)| !state.texts.contains_key(*file) && !state.failed.contains(*file))
            .map(|(i, file)| {
                let entry = state.entry(file);
                (
                    entry.and_then(|e| e.modified),
                    i,
                    file.clone(),
                    entry.map_or(0, |e| e.len),
                )
            })
            .collect()
    }
    /// The notes whose text is missing: the newest first, then in catalog order, stopping where their bytes
    /// would exceed `budget`.
    pub fn needed(&self, budget: usize) -> Vec<String> {
        let state = self.lock();
        let mut missing = self.missing_notes(&state);
        missing.sort_by_key(|(modified, order, ..)| (std::cmp::Reverse(*modified), *order));
        let mut used = 0usize;
        let mut out = vec![];
        for (_, _, file, len) in missing {
            if used.saturating_add(len as usize) > budget {
                break;
            }
            used += len as usize;
            out.push(file)
        }
        out
    }
    /// The byte length a listing gave `file`.
    pub fn len(&self, file: &str) -> Option<u64> {
        self.lock().entry(file).map(|e| e.len)
    }
    /// How many of the cataloged notes have their text.
    pub fn held(&self) -> usize {
        let state = self.lock();
        state
            .order
            .iter()
            .filter(|file| state.texts.contains_key(*file))
            .count()
    }
    /// Whether notes lack text beyond the budget the source was given.
    /// Lets the host declare the library writable: the editing rules then run (`readonly` answers false);
    /// the host still performs every write itself.
    pub fn set_writable(&self, writable: bool) {
        self.lock().writable = writable;
    }
    pub fn partial(&self) -> bool {
        self.needed(self.budget).len() < self.needed(usize::MAX).len()
    }
    pub(crate) fn text(&self, file: &str) -> Option<String> {
        Some(self.lock().texts.get(file)?.to_string())
    }
    // A save on a source that holds its texts in memory: the new text and a stamp the next scan sees as a change.
    pub(crate) fn replace_text(&self, path: &str, text: String, modified: u64) {
        let mut state = self.lock();
        let (dir, name) = split(path);
        if let Some(entry) = state.dirs.entry(dir.to_owned()).or_default().get_mut(name) {
            entry.len = text.len() as u64;
            entry.modified = Some(modified.max(entry.modified.map_or(0, |m| m + 1)));
        }
        state.failed.remove(path);
        state.texts.insert(path.to_owned(), Arc::from(text));
    }
}

struct TextOpened {
    text: Arc<str>,
    stamp: Stamp,
}
impl Opened for TextOpened {
    fn stamp(&self) -> io::Result<Stamp> {
        Ok(self.stamp)
    }
    fn read_to_string(&mut self, max: u64) -> io::Result<String> {
        if self.text.len() as u64 > max {
            return Err(io::Error::new(
                io::ErrorKind::InvalidData,
                "Text exceeds the limit",
            ));
        }
        Ok(self.text.to_string())
    }
}

impl Source for SnapshotSource {
    fn list(&self, dir: &str) -> io::Result<Vec<Entry>> {
        Ok(self
            .lock()
            .dirs
            .get(dir)
            .map(|entries| entries.values().cloned().collect())
            .unwrap_or_default())
    }
    fn open(&self, path: &str) -> io::Result<Box<dyn Opened>> {
        let state = self.lock();
        let entry = state.entry(path).ok_or_else(missing)?;
        if state.failed.contains(path) {
            return Err(io::Error::new(
                io::ErrorKind::InvalidData,
                "Text unreadable on the host",
            ));
        }
        let text = state.texts.get(path).ok_or(crate::NEED_TEXT)?;
        Ok(Box::new(TextOpened {
            text: text.clone(),
            stamp: entry.stamp(),
        }))
    }
    fn readonly(&self, path: &str) -> io::Result<bool> {
        let _ = path;
        if self.lock().writable {
            Ok(false)
        } else {
            Err(unsupported())
        }
    }
    fn save_atomic(
        &self,
        path: &str,
        bytes: &[u8],
        before_replace: &mut dyn FnMut() -> io::Result<()>,
    ) -> io::Result<()> {
        let _ = (path, bytes, before_replace);
        Err(unsupported())
    }
    fn scanned(&self, catalog: &Catalog) {
        self.lock().order.clone_from(&catalog.files);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::Workspace;
    use std::sync::Arc;

    fn entries(files: &[(&str, Option<u64>)]) -> Vec<(String, Entry)> {
        files
            .iter()
            .map(|(path, modified)| {
                let (dir, name) = split(path);
                (
                    dir.to_owned(),
                    Entry::new(name, EntryKind::File, 4, *modified),
                )
            })
            .collect()
    }

    #[test]
    fn refresh_after_load_keeps_catalog_and_revision() {
        let source = Arc::new(SnapshotSource::new(8));
        let ws = Workspace::with_source("notes", source.clone()).unwrap();
        assert_eq!(ws.catalog().revision, 1);
        let files = [
            ("README.md", Some(3)),
            ("b.md", Some(5)),
            ("notes/a.md", Some(5)),
        ];
        source.load(entries(&files));
        let catalog = ws.refresh().unwrap();
        assert_eq!(catalog.revision, 2);
        assert_eq!(catalog.files, ["b.md", "notes/a.md", "README.md"]);
        assert!(Arc::ptr_eq(&catalog, &ws.refresh().unwrap()));
        source.load(entries(&files));
        assert!(Arc::ptr_eq(&catalog, &ws.refresh().unwrap()));
        assert_eq!(ws.read("README.md").unwrap_err().kind(), crate::NEED_TEXT);
        // Newest first, then catalog order; the budget of 8 bytes stops before the third note.
        assert_eq!(source.needed(8), ["b.md", "notes/a.md"]);
        assert!(source.partial());
        source.put_texts([("notes/a.md", "a"), ("README.md", "readme")]);
        assert_eq!(source.needed(usize::MAX), ["b.md"]);
        assert_eq!(ws.read("README.md").unwrap().source.as_ref(), "readme");
        assert_eq!(ws.read("notes/a.md").unwrap().source.as_ref(), "a");
        source.fail(["b.md"]);
        assert!(source.needed(usize::MAX).is_empty());
        assert!(!source.partial());
        assert_eq!(
            ws.read("b.md").unwrap_err().kind(),
            io::ErrorKind::InvalidData
        );
        // A changed entry reads again; an unchanged one stays failed.
        source.load(entries(&files));
        assert!(source.needed(usize::MAX).is_empty());
        source.load(entries(&[
            ("README.md", Some(3)),
            ("b.md", Some(6)),
            ("notes/a.md", Some(5)),
        ]));
        assert_eq!(source.needed(usize::MAX), ["b.md"]);
    }

    #[test]
    fn a_changed_entry_loses_its_stale_text() {
        let source = Arc::new(SnapshotSource::new(usize::MAX));
        let ws = Workspace::with_source("notes", source.clone()).unwrap();
        let listing = |readme: (u64, Option<u64>), gone: Option<(u64, Option<u64>)>| {
            let mut list = vec![(
                String::new(),
                Entry::new("README.md", EntryKind::File, readme.0, readme.1),
            )];
            if let Some((len, modified)) = gone {
                list.push((
                    "notes".to_owned(),
                    Entry::new("Gone.md", EntryKind::File, len, modified),
                ));
            }
            list
        };
        let first = listing((4, Some(1)), Some((4, Some(1))));
        source.load(first.clone());
        source.put_texts([("README.md", "old"), ("notes/Gone.md", "bye")]);
        assert_eq!(ws.catalog().revision, 1);
        assert_eq!(ws.refresh().unwrap().revision, 2);
        assert_eq!(ws.read("README.md").unwrap().source.as_ref(), "old");
        // A new length or time makes the held text stale: the host is asked again.
        source.load(listing((3, Some(2)), None));
        let catalog = ws.refresh().unwrap();
        assert_eq!(catalog.revision, 3);
        assert_eq!(catalog.files, ["README.md"]);
        assert_eq!(source.needed(usize::MAX), ["README.md"]);
        assert_eq!(ws.read("README.md").unwrap_err().kind(), crate::NEED_TEXT);
        assert_eq!(
            source.text("notes/Gone.md"),
            None,
            "a vanished entry's text is dropped"
        );
        source.put_texts([("README.md", "new")]);
        assert_eq!(ws.read("README.md").unwrap().source.as_ref(), "new");
        assert!(Arc::ptr_eq(&catalog, &ws.refresh().unwrap()));
        // An identical listing keeps the held text.
        source.load(listing((3, Some(2)), None));
        assert!(Arc::ptr_eq(&catalog, &ws.refresh().unwrap()));
        assert_eq!(ws.read("README.md").unwrap().source.as_ref(), "new");
    }

    #[test]
    fn lists_filter_and_stay_relative() {
        let source = Arc::new(SnapshotSource::new(0));
        let entries = vec![
            ("", Entry::new("notes", EntryKind::Dir, 0, None)),
            ("", Entry::new("README.md", EntryKind::File, 6, None)),
            ("", Entry::new(".hidden", EntryKind::Dir, 0, None)),
            ("", Entry::new("pic.png", EntryKind::File, 3, None)),
            ("", Entry::new("link.md", EntryKind::Symlink, 3, None)),
            ("notes", Entry::new("Guide.md", EntryKind::File, 4, Some(9))),
            ("notes", Entry::new("node_modules", EntryKind::Dir, 0, None)),
        ]
        .into_iter()
        .map(|(dir, entry)| (dir.to_owned(), entry));
        source.load(entries);
        source.put_texts([("notes/Guide.md", "# Guide"), ("README.md", "Guide")]);
        let ws = Workspace::with_source("x", source.clone()).unwrap();
        let catalog = ws.catalog();
        assert_eq!(catalog.files, ["notes/Guide.md", "README.md"]);
        assert_eq!(catalog.initial.as_deref(), Some("README.md"));
        assert!(catalog.contains("pic.png"));
        assert!(!catalog.contains("link.md"));
        assert!(source.needed(usize::MAX).is_empty());
        assert!(ws.read("pic.png").is_err());
        assert!(ws.read(".hidden/x.md").is_err());
        assert_eq!(ws.read("README.md").unwrap().root.text(), "Guide");
    }
}
