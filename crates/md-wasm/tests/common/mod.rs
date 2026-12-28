//! The shared fixture folder as the texts a host would supply.
use std::{fs, path::Path};

pub fn fixture_files() -> Vec<(String, String)> {
    fn walk(root: &Path, dir: &str, out: &mut Vec<(String, String)>) {
        let full = if dir.is_empty() {
            root.to_path_buf()
        } else {
            root.join(dir)
        };
        let mut entries: Vec<_> = fs::read_dir(full).unwrap().flatten().collect();
        entries.sort_by_key(|entry| entry.file_name());
        for entry in entries {
            let name = entry.file_name().to_string_lossy().into_owned();
            let path = if dir.is_empty() {
                name.clone()
            } else {
                format!("{dir}/{name}")
            };
            if entry.file_type().unwrap().is_dir() {
                walk(root, &path, out)
            } else {
                out.push((path, fs::read_to_string(entry.path()).unwrap()))
            }
        }
    }
    let mut out = vec![];
    walk(Path::new("../../fixtures"), "", &mut out);
    out
}
