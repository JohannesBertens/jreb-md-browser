mod common;
use common::fixture_files;
use reader_core::*;
use std::{fs, sync::Arc};
#[cfg(feature = "native")]
use tempfile::tempdir;

// The same notes through the filesystem and through a host's texts answer the same.
fn shared_fixture(ws: &Workspace) {
    let expected: serde_json::Value =
        serde_json::from_str(include_str!("../../../fixtures/expected.json")).unwrap();
    let catalog = ws.catalog();
    assert_eq!(expected["files"], serde_json::json!(catalog.files));
    assert_eq!(expected["initial"], serde_json::json!(catalog.initial));
    let file = expected["target"].as_str().unwrap();
    let doc = ws.read(file).unwrap();
    assert_eq!(
        expected["headings"],
        serde_json::json!(doc.outline.iter().map(|h| &h.id).collect::<Vec<_>>())
    );
    let links = ws.search("", Some(file)).unwrap().results;
    assert_eq!(links.len(), 1);
    assert!(links[0].excerpt.contains("the second setup"));
    let text = fs::read_to_string(format!("../../fixtures/{file}")).unwrap();
    for (query, original) in [
        (expected["query"].as_str().unwrap(), "a **special** phrase"),
        ("at&t", "AT&amp;T"),
        ("東京", "東京"),
    ] {
        let found = ws.search(query, None).unwrap();
        let h = &found.results[0];
        assert_eq!(&text[h.start..h.end], original);
    }
}
#[test]
#[cfg(feature = "native")]
fn shared_fixture_on_disk() {
    shared_fixture(&Workspace::open("../../fixtures").unwrap());
}
#[test]
fn shared_fixture_from_memory() {
    let source = Arc::new(MemSource::new(fixture_files()));
    shared_fixture(&Workspace::with_source("fixtures", source).unwrap());
}
#[test]
#[cfg(feature = "native")]
fn resolution_and_refresh() {
    let d = tempdir().unwrap();
    let root = d.path();
    for dir in ["one", "two", "node_modules", ".hidden"] {
        fs::create_dir(root.join(dir)).unwrap()
    }
    for f in [
        "one/Café #1.md",
        "one/Note.md",
        "one/Only.md",
        "Note.md",
        "two/b.md",
        "one/pic.png",
        "node_modules/no.md",
        ".hidden/no.md",
    ] {
        fs::write(root.join(f), "").unwrap()
    }
    let source = "[[Only]] [[Only]] [[Café \\#1#Go here|go]] ![[pic.png|73]]\n\n`[[Only]]` \\[[Only]]\n\n```\n[[Only]]\n```\n\nİx <script>invisible</script>";
    fs::write(root.join("one/a.md"), source).unwrap();
    fs::write(root.join("two/b.md"), "[[Only]]").unwrap();
    let ws = Workspace::open(root).unwrap();
    let c = ws.catalog();
    let resolve = |target| c.resolve("one/a.md", target, true, false);
    for (path, file) in [
        ("Note", "one/Note.md"),
        ("/Note", "Note.md"),
        ("Cafe\u{301} %231", "one/Café #1.md"),
        ("two/b", "two/b.md"),
    ] {
        assert_eq!(
            resolve(path),
            Destination::Local {
                file: file.into(),
                fragment: String::new()
            }
        );
    }
    for p in ["../../Note", ".hidden/no", "node_modules/no"] {
        assert_eq!(resolve(p), Destination::Missing)
    }
    let mut refs = vec![];
    ws.read("one/a.md").unwrap().root.visit(&mut |n| {
        if let Kind::Ref(link) = &n.kind {
            refs.push(link.clone())
        }
    });
    assert_eq!(refs.len(), 4);
    assert_eq!(refs[3].width, Some(73));
    assert!(matches!(&refs[2].dest,Destination::Local{fragment,..} if fragment=="go-here"));
    let found = &ws.search("x", None).unwrap().results[0];
    assert_eq!(&source[found.start..found.end], "x");
    assert!(ws.search("invisible", None).unwrap().results.is_empty());
    assert_eq!(ws.search("", Some("one/Only.md")).unwrap().results.len(), 2);
    fs::create_dir(root.join("three")).unwrap();
    fs::write(root.join("three/Only.md"), "").unwrap();
    assert_eq!(ws.search("", Some("one/Only.md")).unwrap().results.len(), 1);
    fs::write(root.join("one/a.md"), "# Updated\n\n# Updated").unwrap();
    let doc = ws.read("one/a.md").unwrap();
    assert_eq!(doc.outline[1].id, "updated-1");
    assert!(doc.revision > c.revision);
    fs::remove_file(root.join("one/Only.md")).unwrap();
    assert_eq!(
        ws.search("", Some("three/Only.md")).unwrap().results.len(),
        1
    );
    assert!(ws.search_until("query", None, || true).is_err());
}
#[cfg(all(unix, feature = "native"))]
#[test]
fn swap_symlinks_after_discovery() {
    use std::os::unix::fs::symlink;
    let d = tempdir().unwrap();
    let root = d.path();
    let nested = root.join("nested");
    fs::create_dir(&nested).unwrap();
    for name in ["x.md", "a.svg"] {
        fs::write(nested.join(name), "original").unwrap()
    }
    let ws = Workspace::open(root).unwrap();
    let snapshot = ws.catalog();
    fs::rename(&nested, root.join("old")).unwrap();
    symlink(root.join("old"), &nested).unwrap();
    for _ in 0..2 {
        assert!(ws.document(&snapshot, "nested/x.md").is_err());
        assert!(ws.asset("nested/a.svg").is_err());
        assert!(!ws.refresh().unwrap().contains("nested/x.md"));
        if nested.is_symlink() {
            fs::remove_file(&nested).unwrap();
        }
        if !nested.exists() {
            fs::create_dir(&nested).unwrap();
            for name in ["x.md", "a.svg"] {
                symlink(root.join("old").join(name), nested.join(name)).unwrap()
            }
        }
    }
}
#[test]
#[cfg(feature = "native")]
fn front_matter_limits() {
    let d = tempdir().unwrap();
    let file = d.path().join("README.md");
    let ws = Workspace::open(d.path()).unwrap();
    let props = |s: &str| {
        fs::write(&file, s).unwrap();
        matches!(
            ws.read("README.md").unwrap().root.children[0].kind,
            Kind::Properties(_)
        )
    };
    assert!(props("---\ntitle: Café\n---\n# Body"));
    assert!(!props("---\na: &a [1]\nb: *a\n---"));
    assert!(!props("---\na: [invalid\n---"));
    assert!(!props(&format!("---\na: {}\n---", "😀".repeat(8192))));
    assert!(props(&format!("---\na: {}\n---", "😀".repeat(8100))));
}

#[test]
#[cfg(feature = "native")]
fn repeated_headings_and_complete_search_excerpts() {
    let dir = tempdir().unwrap();
    let source = format!(
        "# Setup\n# Setup-1\n{}\nSee report.final.md in the index.\n\nNext paragraph.",
        "# Setup\n".repeat(5000)
    );
    fs::write(dir.path().join("README.md"), source).unwrap();
    let ws = Workspace::open(dir.path()).unwrap();
    let doc = ws.read("README.md").unwrap();
    assert_eq!(doc.outline[2].id, "setup-2");
    assert_eq!(doc.outline.last().unwrap().id, "setup-5001");
    assert_eq!(
        ws.search("report.final.md", None).unwrap().results[0].excerpt,
        "See report.final.md in the index."
    );
}
