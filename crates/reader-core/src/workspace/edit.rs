use super::*;
use std::io::ErrorKind;

pub const EDIT_LIMIT: usize = 1024 * 1024;

pub struct Draft {
    pub text: String,
    pub tag: String,
    pub crlf: bool,
}

fn validate(text: &str) -> io::Result<()> {
    if text.len() > EDIT_LIMIT
        || text.lines().count() > 60000
        || text.lines().any(|line| line.len() > 32000)
        || text
            .chars()
            .any(|c| c.is_control() && !matches!(c, '\n' | '\r' | '\t'))
    {
        return Err(io::Error::new(
            ErrorKind::InvalidData,
            "Unsupported size or control characters",
        ));
    }
    Ok(())
}

impl Workspace {
    pub fn with_editing(mut self, enabled: bool) -> Self {
        self.editing = enabled;
        self
    }
    pub fn editing(&self) -> bool {
        self.editing
    }
    pub fn saves(&self) -> u64 {
        self.saves.load(Ordering::Acquire)
    }

    pub fn draft(&self, file: &str) -> io::Result<Draft> {
        if !self.editing || !is_note(file) || !self.catalog().contains(file) {
            return Err(missing());
        }
        let mut input = self.source.open(file)?;
        let key = input.stamp()?;
        if key.length > EDIT_LIMIT as u64 {
            return Err(io::Error::new(ErrorKind::InvalidData, "Over 1 MiB"));
        }
        let text = input.read_to_string(EDIT_LIMIT as u64 + 1)?;
        if input.stamp()? != key || self.source.readonly(file)? {
            return Err(io::Error::other("Changed or read-only file"));
        }
        validate(&text)?;
        let bare = text.replace("\r\n", "");
        if bare.contains('\r') || (bare.contains('\n') && text.contains('\r')) {
            return Err(io::Error::other("Mixed line endings"));
        }
        let mut hash = blake3::Hasher::new();
        hash.update(format!("{file:?}{key:?}").as_bytes())
            .update(text.as_bytes());
        Ok(Draft {
            text: text.replace("\r\n", "\n"),
            crlf: text.contains('\r'),
            tag: format!("\"{}\"", hash.finalize()),
        })
    }

    pub fn preview(&self, file: &str, text: &str) -> io::Result<Document> {
        if !self.editing || !is_note(file) || !self.catalog().contains(file) {
            return Err(missing());
        }
        validate(text)?;
        let (mut root, outline) = parse(text)?;
        let library = self.catalog();
        root.resolve(&library, file);
        Ok(Document {
            file: file.to_owned(),
            source: text.into(),
            root,
            outline,
            revision: library.revision,
        })
    }

    /// The checks a save runs before writing: the draft's tag still matches, the text is LF-only, valid and
    /// parses. `Unsupported` where the source cannot tell whether the file is read-only.
    pub fn check_save(&self, file: &str, tag: &str, text: &str) -> io::Result<()> {
        self.checked_bytes(file, tag, text).map(|_| ())
    }
    // `None` when the text equals the file; otherwise the bytes with the file's line endings.
    fn checked_bytes(&self, file: &str, tag: &str, text: &str) -> io::Result<Option<Vec<u8>>> {
        let original = self.draft(file)?;
        if original.tag != tag {
            return Err(io::Error::new(
                ErrorKind::AlreadyExists,
                "File changed on disk",
            ));
        }
        if original.text == text {
            return Ok(None);
        }
        if text.contains('\r') {
            return Err(io::Error::new(ErrorKind::InvalidData, "Use LF in drafts"));
        }
        self.preview(file, text)?;
        let bytes = if original.crlf {
            text.replace('\n', "\r\n")
        } else {
            text.to_owned()
        };
        validate(&bytes)?;
        Ok(Some(bytes.into_bytes()))
    }

    pub fn save(&self, file: &str, tag: &str, text: &str) -> io::Result<()> {
        let _guard = self.writer.lock().unwrap();
        let Some(bytes) = self.checked_bytes(file, tag, text)? else {
            return Ok(());
        };
        let check = || {
            if self.draft(file)?.tag != tag {
                return Err(io::Error::new(
                    ErrorKind::AlreadyExists,
                    "File changed on disk",
                ));
            }
            Ok(())
        };
        self.source.save_atomic(file, &bytes, &mut || check())?;
        self.saves.fetch_add(1, Ordering::Release);
        Ok(())
    }
}

#[cfg(all(test, feature = "native"))]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn unchanged_bytes_and_versioned_saves() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("README.md");
        let text = "---\r\ntitle: X\r\n---\r\n# Cafe\u{301} 🌵\r\n\r\n[[Guide]]";
        fs::write(&path, text).unwrap();
        let ws = Workspace::open(dir.path()).unwrap();
        assert!(ws.draft("README.md").is_err());
        let ws = ws.with_editing(true);
        let draft = ws.draft("README.md").unwrap();
        ws.save("README.md", &draft.tag, &draft.text).unwrap();
        assert_eq!(ws.saves(), 0);
        assert_eq!(fs::read_to_string(&path).unwrap(), text);
        std::thread::scope(|s| {
            let save =
                |suffix: &str| ws.save("README.md", &draft.tag, &format!("{}{suffix}", draft.text));
            let one = s.spawn(move || save("1"));
            let two = s.spawn(move || save("2"));
            assert_ne!(one.join().unwrap().is_ok(), two.join().unwrap().is_ok());
        });
        assert_eq!(ws.saves(), 1);
        assert!(fs::read_to_string(&path).unwrap().starts_with(text));
        assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 1);
        assert_eq!(
            ws.read("README.md").unwrap().source.as_ref(),
            fs::read_to_string(path).unwrap()
        );
    }

    #[test]
    fn rejects_invalid_and_unindexed_targets() {
        let dir = tempfile::tempdir().unwrap();
        for (file, data) in [
            ("README.md", "hello"),
            ("foo.png", "x"),
            ("mixed.md", "a\nb\r\n"),
            ("bad.md", "\x1b"),
        ] {
            fs::write(dir.path().join(file), data).unwrap();
        }
        let ws = Workspace::open(dir.path()).unwrap().with_editing(true);
        let tag = ws.draft("README.md").unwrap().tag;
        for file in [
            "../README.md",
            "foo.png",
            "mixed.md",
            "bad.md",
            "new.md",
            "/README.md",
            ".hidden.md",
        ] {
            assert!(ws.save(file, &tag, "test").is_err());
        }
        for data in [
            "x".repeat(EDIT_LIMIT + 1),
            "y".repeat(32001),
            "\n".repeat(60001),
            "\0".to_string(),
        ] {
            assert!(ws.save("README.md", &tag, &data).is_err());
        }
        assert_eq!(
            fs::read_to_string(dir.path().join("README.md")).unwrap(),
            "hello"
        );
    }

    #[cfg(unix)]
    #[test]
    fn permissions_and_redirects() {
        use std::os::unix::fs::{PermissionsExt, symlink};
        let dir = tempfile::tempdir().unwrap();
        let folder = dir.path().join("notes");
        fs::create_dir(&folder).unwrap();
        let path = folder.join("a.md");
        fs::write(&path, "old").unwrap();
        fs::set_permissions(&path, fs::Permissions::from_mode(0o640)).unwrap();
        let ws = Workspace::open(dir.path()).unwrap().with_editing(true);
        let file = "notes/a.md";
        let tag = ws.draft(file).unwrap().tag;
        ws.save(file, &tag, "new").unwrap();
        assert_eq!(
            fs::metadata(&path).unwrap().permissions().mode() & 0o777,
            0o640
        );
        let tag = ws.draft(file).unwrap().tag;
        let outside = dir.path().join("outside");
        fs::rename(&folder, &outside).unwrap();
        symlink(&outside, &folder).unwrap();
        assert!(ws.save(file, &tag, "bad").is_err());
        fs::remove_file(&folder).unwrap();
        fs::create_dir(&folder).unwrap();
        symlink(outside.join("a.md"), &path).unwrap();
        assert!(ws.save(file, &tag, "bad").is_err());
        assert_eq!(fs::read_to_string(outside.join("a.md")).unwrap(), "new");
    }
}
