//! The local filesystem behind feature `native`: the walk's stamps, no-follow opens, permission checks, atomic
//! saves and the files the readers stream. Everything that needs an OS lives here.
use crate::{Entry, EntryKind, Opened, Source, Stamp, missing, valid};
use cap_fs_ext::{DirExt, FollowSymlinks, OpenOptionsFollowExt};
use cap_std::fs::{Dir, File, Metadata, OpenOptions};
use std::{
    io::{self, Read, Write},
    path::Path,
    time::{Duration, UNIX_EPOCH},
};

pub struct CapSource {
    dir: Dir,
}

fn modified(m: &Metadata) -> Option<u64> {
    m.modified()
        .ok()
        .and_then(|t| {
            t.duration_since(cap_std::time::SystemTime::from_std(UNIX_EPOCH))
                .ok()
        })
        .map(|d: Duration| d.as_millis() as u64)
}

/// Length and modification time in milliseconds, plus the inode and change time on Unix.
pub(crate) fn stamp(m: &Metadata) -> Stamp {
    #[cfg(unix)]
    use cap_fs_ext::OsMetadataExt;
    Stamp {
        length: m.len(),
        modified: modified(m),
        #[cfg(unix)]
        inode: cap_fs_ext::MetadataExt::ino(m),
        #[cfg(unix)]
        change: (m.ctime(), m.ctime_nsec()),
    }
}

impl CapSource {
    pub fn open(path: impl AsRef<Path>) -> io::Result<Self> {
        Ok(Self {
            dir: Dir::open_ambient_dir(path.as_ref(), cap_std::ambient_authority())?,
        })
    }
    /// The directory above `path`'s last component and that component; no symbolic link is followed.
    fn parent<'a>(&self, path: &'a str) -> io::Result<(Dir, &'a str)> {
        let mut parts = path.split('/');
        let last = parts.next_back().ok_or_else(missing)?;
        if !valid(last) {
            return Err(missing());
        }
        let mut dir = self.dir.try_clone()?;
        for part in parts {
            if !valid(part) {
                return Err(missing());
            }
            dir = dir.open_dir_nofollow(part)?;
        }
        Ok((dir, last))
    }
    fn directory(&self, path: &str) -> io::Result<Dir> {
        if path.is_empty() {
            return self.dir.try_clone();
        }
        let (dir, last) = self.parent(path)?;
        dir.open_dir_nofollow(last)
    }
    fn open_file(&self, path: &str) -> io::Result<(File, Metadata)> {
        let (dir, last) = self.parent(path)?;
        let mut options = OpenOptions::new();
        options.read(true).follow(FollowSymlinks::No);
        #[cfg(unix)]
        {
            use cap_fs_ext::OpenOptionsExt;
            options.custom_flags(libc::O_NONBLOCK);
        }
        let f = dir.open_with(last, &options)?;
        let m = f.metadata()?;
        if !m.is_file() {
            return Err(missing());
        }
        Ok((f, m))
    }
}

struct OpenedFile(File);
impl Opened for OpenedFile {
    fn stamp(&self) -> io::Result<Stamp> {
        Ok(stamp(&self.0.metadata()?))
    }
    fn read_to_string(&mut self, max: u64) -> io::Result<String> {
        let mut text = String::new();
        (&mut self.0).take(max).read_to_string(&mut text)?;
        Ok(text)
    }
}

impl Source for CapSource {
    fn list(&self, dir: &str) -> io::Result<Vec<Entry>> {
        #[cfg(unix)]
        use cap_fs_ext::OsMetadataExt;
        let mut out = vec![];
        for entry in self.directory(dir)?.entries()?.flatten() {
            let Ok(name) = entry.file_name().into_string() else {
                continue;
            };
            let Ok(meta) = entry.metadata() else {
                continue;
            };
            let kind = if meta.is_dir() {
                EntryKind::Dir
            } else if meta.is_file() {
                EntryKind::File
            } else if meta.is_symlink() {
                EntryKind::Symlink
            } else {
                EntryKind::Other
            };
            out.push(Entry {
                name,
                kind,
                len: meta.len(),
                modified: modified(&meta),
                #[cfg(unix)]
                inode: cap_fs_ext::MetadataExt::ino(&meta),
                #[cfg(unix)]
                change: (meta.ctime(), meta.ctime_nsec()),
            })
        }
        Ok(out)
    }
    fn open(&self, path: &str) -> io::Result<Box<dyn Opened>> {
        Ok(Box::new(OpenedFile(self.open_file(path)?.0)))
    }
    fn readonly(&self, path: &str) -> io::Result<bool> {
        let meta = self.open_file(path)?.1;
        if meta.permissions().readonly() {
            return Ok(true);
        }
        #[cfg(unix)]
        {
            use cap_fs_ext::{MetadataExt, OsMetadataExt};
            if MetadataExt::nlink(&meta) != 1 || OsMetadataExt::mode(&meta) & 0o7000 != 0 {
                return Err(io::Error::other(
                    "Unsupported file permissions or hard link",
                ));
            }
        }
        Ok(false)
    }
    fn save_atomic(
        &self,
        path: &str,
        bytes: &[u8],
        before_replace: &mut dyn FnMut() -> io::Result<()>,
    ) -> io::Result<()> {
        let (dir, name) = self.parent(path)?;
        let (input, meta) = self.open_file(path)?;
        let mut temp = cap_tempfile::TempFile::new(&dir)?;
        temp.write_all(bytes)?;
        temp.as_file().set_permissions(meta.permissions())?;
        temp.as_file().sync_all()?;
        drop(input);
        before_replace()?;
        temp.replace(name)
    }
    fn open_asset(&self, path: &str) -> io::Result<std::fs::File> {
        Ok(self.open_file(path)?.0.into_std())
    }
}
