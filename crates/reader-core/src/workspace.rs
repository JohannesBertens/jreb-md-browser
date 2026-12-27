use crate::{Document, Names, index::Index, is_note, media, parse::parse, valid};
use cap_fs_ext::{DirExt, FollowSymlinks, OpenOptionsFollowExt};
use cap_std::fs::{Dir, File, Metadata, OpenOptions};
use std::{
    collections::{HashMap, VecDeque},
    io::{self, Read},
    path::Path,
    sync::{
        Arc, Mutex,
        atomic::{AtomicU64, Ordering},
    },
};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct Stamp {
    length: u64,
    modified: Option<cap_std::time::SystemTime>,
    #[cfg(unix)]
    inode: u64,
    #[cfg(unix)]
    change: (i64, i64),
}
fn stamp(m: &Metadata) -> Stamp {
    #[cfg(unix)]
    use cap_fs_ext::OsMetadataExt;
    Stamp {
        length: m.len(),
        modified: m.modified().ok(),
        #[cfg(unix)]
        inode: cap_fs_ext::MetadataExt::ino(m),
        #[cfg(unix)]
        change: (m.ctime(), m.ctime_nsec()),
    }
}

#[derive(Default, Debug)]
pub struct Catalog {
    pub files: Vec<String>,
    pub revision: u64,
    pub initial: Option<String>,
    pub(crate) names: Names,
    pub(crate) stamps: HashMap<String, Stamp>,
}
impl Catalog {
    pub fn contains(&self, name: &str) -> bool {
        self.stamps.contains_key(name)
    }
}
fn scan(dir: &Dir, prefix: &str, out: &mut Catalog) -> io::Result<()> {
    let mut entries: Vec<_> = dir
        .entries()?
        .flatten()
        .filter_map(|entry| {
            let name = entry.file_name().into_string().ok()?;
            valid(&name).then(|| (name.to_lowercase(), name, entry))
        })
        .collect();
    entries.sort_by(|a, b| natord::compare(&a.0, &b.0).then(a.1.cmp(&b.1)));
    for (_, name, entry) in entries {
        let path = format!("{prefix}{name}");
        let Ok(meta) = entry.metadata() else { continue };
        if meta.is_dir() {
            if let Ok(child) = dir.open_dir_nofollow(&name) {
                let _ = scan(&child, &format!("{path}/"), out);
            }
        } else if meta.is_file() && (is_note(&path) || media(&path).is_some()) {
            if is_note(&path) {
                out.files.push(path.clone())
            }
            out.names.add(&path);
            out.stamps.insert(path, stamp(&meta));
        }
    }
    Ok(())
}

mod edit;
pub use edit::*;
pub struct Workspace {
    editing: bool,
    saves: AtomicU64,
    writer: Mutex<()>,
    dir: Dir,
    pub folder: String,
    snapshot: Mutex<Arc<Catalog>>,
    scans: AtomicU64,
    syntax: Mutex<VecDeque<(Stamp, Arc<Document>)>>,
    pub(crate) index: Mutex<Index>,
}
fn missing() -> io::Error {
    io::ErrorKind::NotFound.into()
}
impl Workspace {
    pub fn open(path: impl AsRef<Path>) -> io::Result<Self> {
        let dir = Dir::open_ambient_dir(path.as_ref(), cap_std::ambient_authority())?;
        let folder = path
            .as_ref()
            .canonicalize()?
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_else(|| "/".into());
        let ws = Self {
            editing: false,
            saves: AtomicU64::new(0),
            writer: Mutex::new(()),
            dir,
            folder,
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
            scan(&self.dir, "", &mut next)?;
            if current.revision == 0 || next.stamps != current.stamps {
                next.revision = current.revision + 1;
                next.initial = next
                    .files
                    .iter()
                    .find(|f| {
                        f.rsplit_once('.')
                            .is_some_and(|(stem, _)| stem.eq_ignore_ascii_case("readme"))
                    })
                    .or(next.files.first())
                    .cloned();
                *current = Arc::new(next)
            }
            self.scans.fetch_add(1, Ordering::Release);
        }
        Ok(current.clone())
    }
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
    fn open_file(&self, path: &str) -> io::Result<(File, Stamp)> {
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
        Ok((f, stamp(&m)))
    }
    pub fn asset(&self, file: &str) -> io::Result<(std::fs::File, &'static str)> {
        let mime = media(file).ok_or_else(missing)?;
        Ok((self.open_file(file)?.0.into_std(), mime))
    }
    pub fn read(&self, file: &str) -> io::Result<Document> {
        let library = self.refresh()?;
        self.document(&library, file)
    }
    pub fn document(&self, library: &Catalog, file: &str) -> io::Result<Document> {
        if !is_note(file) || !library.contains(file) {
            return Err(missing());
        }
        let (mut input, key) = self.open_file(file)?;
        if library.stamps[file] != key {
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
            let mut source = String::new();
            (&mut input).take(MAX + 1).read_to_string(&mut source)?;
            if source.len() as u64 > MAX || stamp(&input.metadata()?) != key {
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
