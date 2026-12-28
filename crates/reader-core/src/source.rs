//! The one way files reach the core: a source lists directory entries, opens files and, where it can, writes
//! them. A source follows no symbolic link and names paths relative to the root with `/`.
use crate::Catalog;
use std::io;

/// The error kind of `Source::open` when the host must supply the text before the core can read it.
pub const NEED_TEXT: io::ErrorKind = io::ErrorKind::WouldBlock;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum EntryKind {
    Dir,
    File,
    Symlink,
    Other,
}

/// One entry of a listing: its byte length and modification time in milliseconds since the epoch where known.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Entry {
    pub name: String,
    pub kind: EntryKind,
    pub len: u64,
    pub modified: Option<u64>,
    // A native listing adds the inode and change time, so a replaced file never passes for the scanned one.
    #[cfg(all(unix, feature = "native"))]
    pub(crate) inode: u64,
    #[cfg(all(unix, feature = "native"))]
    pub(crate) change: (i64, i64),
}
impl Entry {
    /// An entry as a host lists it; what only a native listing can tell stays unknown.
    pub fn new(name: impl Into<String>, kind: EntryKind, len: u64, modified: Option<u64>) -> Self {
        Self {
            name: name.into(),
            kind,
            len,
            modified,
            #[cfg(all(unix, feature = "native"))]
            inode: 0,
            #[cfg(all(unix, feature = "native"))]
            change: (0, 0),
        }
    }
    pub(crate) fn stamp(&self) -> Stamp {
        Stamp {
            length: self.len,
            modified: self.modified,
            #[cfg(all(unix, feature = "native"))]
            inode: self.inode,
            #[cfg(all(unix, feature = "native"))]
            change: self.change,
        }
    }
}

/// What the core can tell about a file's contents without reading it. Equal stamps mean the same catalog revision.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Stamp {
    pub length: u64,
    pub modified: Option<u64>,
    #[cfg(all(unix, feature = "native"))]
    pub(crate) inode: u64,
    #[cfg(all(unix, feature = "native"))]
    pub(crate) change: (i64, i64),
}

pub trait Source: Send + Sync {
    /// The entries of `dir` ("" is the root, otherwise a path without a trailing `/`), in any order; the core
    /// sorts and filters them.
    fn list(&self, dir: &str) -> io::Result<Vec<Entry>>;
    /// Opens a regular file at `path`; `NEED_TEXT` means the host must supply the text first.
    fn open(&self, path: &str) -> io::Result<Box<dyn Opened>>;
    /// Whether `path` is read-only for the editing rules; `Unsupported` when the source cannot tell.
    fn readonly(&self, path: &str) -> io::Result<bool>;
    /// Writes `bytes` to `path` atomically: a temp file in the folder, `before_replace` (the caller's last
    /// check), then a rename. `Unsupported` on a source that cannot write.
    fn save_atomic(
        &self,
        path: &str,
        bytes: &[u8],
        before_replace: &mut dyn FnMut() -> io::Result<()>,
    ) -> io::Result<()>;
    /// Hands a media file to a reader that streams it; `Unsupported` where there is no file to hand over.
    fn open_asset(&self, path: &str) -> io::Result<std::fs::File> {
        let _ = path;
        Err(unsupported())
    }
    /// The catalog a scan installed. A host-fed source learns which notes the core saw, in catalog order.
    fn scanned(&self, catalog: &Catalog) {
        let _ = catalog;
    }
}

pub trait Opened: Send {
    fn stamp(&self) -> io::Result<Stamp>;
    /// At most `max` bytes as UTF-8; an error past the limit or on invalid UTF-8.
    fn read_to_string(&mut self, max: u64) -> io::Result<String>;
}

pub(crate) fn missing() -> io::Error {
    io::ErrorKind::NotFound.into()
}
pub(crate) fn unsupported() -> io::Error {
    io::ErrorKind::Unsupported.into()
}
