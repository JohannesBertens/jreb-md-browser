//! An in-memory source for tests and for the ABI's native run: a `SnapshotSource` whose saves land in memory.
use crate::{Catalog, Entry, EntryKind, Opened, SnapshotSource, Source, split, unsupported};
use std::{
    io,
    sync::Arc,
    time::{SystemTime, UNIX_EPOCH},
};

#[doc(hidden)]
pub struct MemSource(Arc<SnapshotSource>);

#[doc(hidden)]
impl MemSource {
    /// A source holding `files` as `(path, text)`, all of it within the budget.
    pub fn new(files: impl IntoIterator<Item = (impl Into<String>, impl Into<String>)>) -> Self {
        let source = Arc::new(SnapshotSource::new(usize::MAX));
        let files: Vec<(String, String)> = files
            .into_iter()
            .map(|(path, text)| (path.into(), text.into()))
            .collect();
        source.load(entries(&files));
        source.put_texts(files);
        Self(source)
    }
    /// The snapshot every load and text goes through.
    pub fn snapshot(&self) -> Arc<SnapshotSource> {
        Arc::clone(&self.0)
    }
    pub fn load(&self, entries: impl IntoIterator<Item = (String, Entry)>) {
        self.0.load(entries)
    }
    pub fn put_texts(
        &self,
        files: impl IntoIterator<Item = (impl Into<String>, impl Into<String>)>,
    ) {
        self.0.put_texts(files)
    }
    pub fn needed(&self, budget: usize) -> Vec<String> {
        self.0.needed(budget)
    }
    pub fn partial(&self) -> bool {
        self.0.partial()
    }
    /// The text a save left, where the source holds it.
    pub fn text(&self, file: &str) -> Option<String> {
        self.0.text(file)
    }
}

fn entries(files: &[(String, String)]) -> Vec<(String, Entry)> {
    files
        .iter()
        .map(|(path, text)| {
            let (dir, name) = split(path);
            (
                dir.to_owned(),
                Entry::new(name, EntryKind::File, text.len() as u64, None),
            )
        })
        .collect()
}

#[doc(hidden)]
impl Source for MemSource {
    fn list(&self, dir: &str) -> io::Result<Vec<Entry>> {
        self.0.list(dir)
    }
    fn open(&self, path: &str) -> io::Result<Box<dyn Opened>> {
        self.0.open(path)
    }
    fn readonly(&self, path: &str) -> io::Result<bool> {
        let _ = path;
        Ok(false)
    }
    fn save_atomic(
        &self,
        path: &str,
        bytes: &[u8],
        before_replace: &mut dyn FnMut() -> io::Result<()>,
    ) -> io::Result<()> {
        before_replace()?;
        let text = String::from_utf8(bytes.to_vec())
            .map_err(|_| io::Error::new(io::ErrorKind::InvalidData, "Not UTF-8"))?;
        let now = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map_or(0, |d| d.as_millis() as u64);
        self.0.replace_text(path, text, now);
        Ok(())
    }
    fn open_asset(&self, path: &str) -> io::Result<std::fs::File> {
        let _ = path;
        Err(unsupported())
    }
    fn scanned(&self, catalog: &Catalog) {
        self.0.scanned(catalog)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::Workspace;

    #[test]
    fn saves_land_in_memory_and_move_the_revision() {
        let ws =
            Workspace::with_source("notes", Arc::new(MemSource::new([("README.md", "# Old")])))
                .unwrap()
                .with_editing(true);
        let draft = ws.draft("README.md").unwrap();
        assert_eq!(draft.text, "# Old");
        assert_eq!(ws.catalog().revision, 1);
        ws.save("README.md", &draft.tag, "# New").unwrap();
        assert_eq!(ws.saves(), 1);
        assert_eq!(ws.read("README.md").unwrap().source.as_ref(), "# New");
        assert_eq!(ws.catalog().revision, 2);
        assert!(ws.save("README.md", &draft.tag, "# Later").is_err());
        ws.save("README.md", &ws.draft("README.md").unwrap().tag, "# New")
            .unwrap();
        assert_eq!(ws.saves(), 1);
    }
}
