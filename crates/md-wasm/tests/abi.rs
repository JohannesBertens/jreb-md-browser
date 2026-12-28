//! The ABI natively, through the real exports with their pointers: what the Node smoke test runs on the `.wasm`
//! (crates/md-wasm/tools/smoke.mjs), the same calls here. `cargo test --locked -p md-wasm` builds reader-core
//! without its `native` feature, so every entry and text comes from the fixture through the snapshot source.
mod common;
use common::fixture_files;
use md_wasm::{
    mdx_abi_version, mdx_alloc, mdx_call, mdx_core_version, mdx_drop, mdx_free, mdx_load, mdx_open,
};
use serde_json::{Value, json};
use std::slice;

// The wrapper a host writes once, in Rust: put bytes, call, take the NUL-terminated answer, free both.
struct Handle(u32);
impl Handle {
    fn open() -> Self {
        let handle = unsafe { mdx_open() };
        assert!(handle > 0, "mdx_open failed");
        Self(handle)
    }
    fn put(bytes: &[u8]) -> (*mut u8, usize) {
        let ptr = unsafe { mdx_alloc(bytes.len()) };
        assert!(!ptr.is_null());
        unsafe { slice::from_raw_parts_mut(ptr, bytes.len()) }.copy_from_slice(bytes);
        (ptr, bytes.len())
    }
    fn take(ptr: *mut u8, len: usize) -> String {
        assert!(!ptr.is_null());
        let text =
            unsafe { String::from_utf8(slice::from_raw_parts(ptr, len - 1).to_vec()) }.unwrap();
        assert_eq!(unsafe { *ptr.add(len - 1) }, 0, "the answer ends in a NUL");
        unsafe { mdx_free(ptr, len) };
        text
    }
    fn call(&self, method: &str, args: Value) -> Value {
        let args = args.to_string();
        let (method_ptr, method_len) = Self::put(method.as_bytes());
        let (args_ptr, args_len) = Self::put(args.as_bytes());
        let (len_ptr, _) = Self::put(&[0; 4]);
        let ptr = unsafe {
            mdx_call(
                self.0,
                method_ptr,
                method_len,
                args_ptr,
                args_len,
                len_ptr as *mut u32,
            )
        };
        let len = u32::from_le_bytes(
            unsafe { slice::from_raw_parts(len_ptr, 4) }
                .try_into()
                .unwrap(),
        ) as usize;
        unsafe { mdx_free(method_ptr, method_len) };
        unsafe { mdx_free(args_ptr, args_len) };
        let text = Self::take(ptr, len);
        unsafe { mdx_free(len_ptr, 4) };
        serde_json::from_str(&text).unwrap()
    }
    fn load(&self, args: Value) -> Value {
        let args = args.to_string();
        let (args_ptr, args_len) = Self::put(args.as_bytes());
        let (len_ptr, _) = Self::put(&[0; 4]);
        let ptr = unsafe { mdx_load(self.0, args_ptr, args_len, len_ptr as *mut u32) };
        let len = u32::from_le_bytes(
            unsafe { slice::from_raw_parts(len_ptr, 4) }
                .try_into()
                .unwrap(),
        ) as usize;
        unsafe { mdx_free(args_ptr, args_len) };
        let text = Self::take(ptr, len);
        unsafe { mdx_free(len_ptr, 4) };
        serde_json::from_str(&text).unwrap()
    }
}

// Only the notes: the fixture's JSON files are neither notes nor media to the core.
fn notes() -> Vec<(String, String)> {
    fixture_files()
        .into_iter()
        .filter(|(path, _)| matches!(path.rsplit_once('.').map(|(_, e)| e), Some("md")))
        .collect()
}

// The fixture as a host lists and reads it: directory entries, file entries with byte lengths, then the texts.
// One attachment stands in for the fixture's images, which it has none of.
fn entries() -> Value {
    let files = notes();
    let mut list = vec![json!({ "dir": "", "name": "pic.png", "kind": "file", "len": 3 })];
    let mut dirs = std::collections::BTreeSet::new();
    for (path, text) in &files {
        let (dir, name) = path.rsplit_once('/').unwrap_or(("", path));
        if !dir.is_empty() {
            dirs.insert(dir.to_owned());
        }
        list.push(json!({ "dir": dir, "name": name, "kind": "file", "len": text.len() }));
    }
    for dir in dirs {
        let (parent, name) = dir.rsplit_once('/').unwrap_or(("", &dir));
        list.push(json!({ "dir": parent, "name": name, "kind": "dir", "len": 0 }));
    }
    json!({ "entries": list, "folder": "fixtures" })
}
fn texts(files: &[(String, String)]) -> Value {
    json!({ "files": files.iter().map(|(file, text)| json!({ "file": file, "text": text })).collect::<Vec<_>>() })
}
fn loaded() -> (Handle, Value) {
    let handle = Handle::open();
    let loaded = handle.load(entries());
    handle.call("texts", texts(&notes()));
    (handle, loaded)
}

#[test]
fn load_catalog_files_graph_search_resolve() {
    let expected: Value =
        serde_json::from_str(include_str!("../../../fixtures/expected.json")).unwrap();
    let (h, loaded) = loaded();
    assert_eq!(
        loaded["revision"], 2,
        "an empty source is revision 1, the load raises it"
    );
    assert_eq!(loaded["files"], expected["files"]);
    assert_eq!(loaded["initial"], expected["initial"]);
    assert_eq!(
        loaded["media"],
        json!([{ "file": "pic.png", "mime": "image/png" }])
    );
    assert_eq!(
        loaded["need"].as_array().unwrap().len(),
        3,
        "nothing read yet"
    );
    let total: usize = notes().iter().map(|(_, t)| t.len()).sum();
    assert_eq!(loaded["needBytes"], total);
    assert!(loaded["partial"] == false || loaded["needBytes"] == total);
    let catalog = h.call("catalog", json!({}));
    assert_eq!(
        catalog["media"], loaded["media"],
        "the media table comes from the core"
    );
    assert_eq!(catalog["revision"], 2);
    assert_eq!(catalog["missing"], json!([]));
    assert_eq!(catalog["partial"], false);
    assert_eq!(
        h.call("files", json!({ "q": "guide" }))["results"][0]["file"],
        expected["target"]
    );
    assert_eq!(
        h.call("files", json!({ "q": "nomatch" }))["results"],
        json!([])
    );
    let doc = h.call("document", json!({ "file": expected["target"] }));
    let ids: Vec<&str> = doc["outline"]
        .as_array()
        .unwrap()
        .iter()
        .map(|h| h["id"].as_str().unwrap())
        .collect();
    assert_eq!(ids, ["guide", "setup", "setup-1"]);
    assert_eq!(doc["revision"], 2);
    assert_eq!(doc["file"], expected["target"]);
    assert_eq!(doc["length"], doc["source"].as_str().unwrap().len());
    assert_eq!(doc["definitions"], json!([]));
    assert_eq!(doc["tree"]["kind"], "Root");
    assert_eq!(doc["tree"]["children"][0]["kind"]["kind"], "Properties");
    let found = h.call("search", json!({ "q": "body" }));
    assert_eq!(found["results"].as_array().unwrap().len(), 0);
    let found = h.call("search", json!({ "q": "second target" }));
    assert_eq!(found["results"][0]["file"], expected["target"]);
    assert_eq!(found["truncated"], false);
    assert_eq!(found["skipped"], json!([]));
    assert_eq!(found["missing"], json!([]));
    assert_eq!(found["partial"], false);
    assert_eq!(found["revision"], 2);
    let backlinks = h.call(
        "search",
        json!({ "q": "", "backlinks": expected["target"] }),
    );
    assert_eq!(backlinks["results"].as_array().unwrap().len(), 1);
    assert!(
        backlinks["results"][0]["excerpt"]
            .as_str()
            .unwrap()
            .contains("the second setup")
    );
    let graph = h.call("graph", json!({ "file": "README.md" }));
    assert_eq!(graph["nodes"].as_array().unwrap().len(), 2);
    assert_eq!(
        graph["edges"],
        json!([[0, 1], [1, 0]]),
        "README and the guide link both ways"
    );
    assert_eq!(graph["nodes"][0]["display"], "fixtures");
    assert_eq!(graph["nodes"][0]["relation"], "current");
    assert_eq!(
        h.call("graph", json!({}))["nodes"][0]["file"],
        "README.md",
        "no file: the initial one"
    );
    let dest = h.call(
        "resolve",
        json!({ "file": "README.md", "raw": "notes/Guide#Setup-1", "wiki": true }),
    );
    assert_eq!(
        dest,
        json!({ "kind": "Local", "file": "notes/Guide.md", "fragment": "setup-1" })
    );
    assert_eq!(
        h.call(
            "resolve",
            json!({ "file": "README.md", "raw": "https://example.com" })
        ),
        json!({ "kind": "External", "url": "https://example.com" })
    );
    assert_eq!(
        h.call(
            "resolve",
            json!({ "file": "README.md", "raw": "missing.png", "image": true })
        ),
        json!({ "kind": "Missing" })
    );
    assert_eq!(h.call("version", json!({}))["abi"], 1);
}

#[test]
fn a_reloaded_change_asks_for_the_text_again() {
    let h = Handle::open();
    let note = |len: u64| json!({ "dir": "", "name": "README.md", "kind": "file", "len": len, "modified": 1 });
    h.load(json!({ "entries": [note(7)] }));
    h.call(
        "texts",
        json!({ "files": [{ "file": "README.md", "text": "# Title" }] }),
    );
    assert_eq!(
        h.call("document", json!({ "file": "README.md" }))["source"],
        "# Title"
    );
    // A new listing: the same note with a new length. The held text is stale.
    let moved = h.load(json!({ "entries": [note(11)] }));
    assert_eq!(moved["revision"], 3);
    assert_eq!(moved["need"], json!(["README.md"]));
    assert_eq!(moved["needBytes"], 11);
    assert_eq!(
        h.call("document", json!({ "file": "README.md" }))["error"]["kind"],
        "need_text"
    );
    assert_eq!(
        h.call("catalog", json!({}))["missing"],
        json!(["README.md"])
    );
    h.call(
        "texts",
        json!({ "files": [{ "file": "README.md", "text": "# Elsewhere" }] }),
    );
    let doc = h.call("document", json!({ "file": "README.md" }));
    assert_eq!(doc["source"], "# Elsewhere");
    assert_eq!(doc["revision"], 3);
    // An identical listing keeps everything.
    assert_eq!(h.load(json!({ "entries": [note(11)] }))["revision"], 3);
    assert_eq!(
        h.call("document", json!({ "file": "README.md" }))["source"],
        "# Elsewhere"
    );
}

#[test]
fn need_text_then_texts_then_document() {
    let h = Handle::open();
    let loaded = h.load(entries());
    assert_eq!(loaded["need"].as_array().unwrap().len(), 3);
    let doc = h.call("document", json!({ "file": "README.md" }));
    assert_eq!(doc["error"]["kind"], "need_text");
    let read = h.call(
        "texts",
        json!({ "files": [{ "file": "README.md", "text": "# Field guide\n" }] }),
    );
    assert_eq!(
        read["revision"], 2,
        "the entry is the note's identity; a text alone moves nothing"
    );
    assert_eq!(read["indexed"], 1);
    assert_eq!(read["partial"], false, "three notes fit in the budget");
    let doc = h.call("document", json!({ "file": "README.md" }));
    assert_eq!(doc["source"], "# Field guide\n");
    assert_eq!(
        h.call("document", json!({ "file": "notes/Guide.md" }))["error"]["kind"],
        "need_text"
    );
    let found = h.call("search", json!({ "q": "field" }));
    assert_eq!(found["skipped"], json!(["math.md", "notes/Guide.md"]));
    assert_eq!(found["missing"], json!(["math.md", "notes/Guide.md"]));
    let unreadable = h.call("texts", json!({ "failed": ["math.md"] }));
    assert_eq!(unreadable["partial"], false);
    assert_eq!(
        h.call("document", json!({ "file": "math.md" }))["error"]["kind"],
        "invalid"
    );
    assert_eq!(
        h.call("catalog", json!({}))["missing"],
        json!(["notes/Guide.md"])
    );
    // A budget below a note's bytes leaves it out of `need` and reports partial.
    let small = h.call(
        "load",
        json!({ "entries": entries()["entries"], "budget": 1 }),
    );
    assert_eq!(small["need"], json!([]));
    assert_eq!(small["revision"], 2, "nothing changed");
}

#[test]
fn every_error_kind() {
    let h = Handle::open();
    h.load(entries());
    assert_eq!(
        h.call("document", json!({ "file": "README.md" }))["error"]["kind"],
        "need_text"
    );
    let h = Handle::open();
    h.load(entries());
    assert_eq!(
        h.call("document", json!({ "file": "missing.md" }))["error"]["kind"],
        "not_found"
    );
    assert_eq!(
        h.call("document", json!({ "file": "README.md" }))["error"]["kind"],
        "need_text"
    );
    assert_eq!(h.call("nope", json!({}))["error"]["kind"], "invalid");
    assert_eq!(
        h.call("load", json!({ "entries": "x" }))["error"]["kind"],
        "invalid"
    );
    assert_eq!(
        h.call(
            "load",
            json!({ "entries": [{ "name": "a.md", "kind": "strange" }] })
        )["error"]["kind"],
        "invalid"
    );
    assert_eq!(h.call("document", json!({}))["error"]["kind"], "invalid");
    h.call("texts", texts(&notes()));
    assert_eq!(
        h.call("draft", json!({ "file": "README.md" }))["error"]["kind"],
        "unsupported"
    );
    assert_eq!(
        h.call(
            "check_save",
            json!({ "file": "README.md", "tag": "\"x\"", "text": "y" })
        )["error"]["kind"],
        "unsupported"
    );
    assert_eq!(
        h.call("search", json!({ "q": "", "backlinks": "missing.md" }))["results"],
        json!([])
    );
    assert_eq!(
        h.call("graph", json!({ "file": "missing.md" }))["error"]["kind"],
        "not_found"
    );
    assert_eq!(h.call("__panic", json!({}))["error"]["kind"], "panic");
    assert!(
        h.call("__panic", json!({}))["error"]["message"]
            .as_str()
            .unwrap()
            .contains("asked for a panic")
    );
    // The answer is still served after a panic, and the same bytes come out of `mdx_call` as of `mdx_load`.
    assert_eq!(h.call("version", json!({}))["abi"], 1);
    let raw = entries().to_string();
    let (ptr, len) = Handle::put(raw.as_bytes());
    let (out, _) = Handle::put(&[0; 4]);
    let answer = unsafe { mdx_load(h.0, ptr, len, out as *mut u32) };
    let n =
        u32::from_le_bytes(unsafe { slice::from_raw_parts(out, 4) }.try_into().unwrap()) as usize;
    let text = Handle::take(answer, n);
    unsafe { mdx_free(ptr, len) };
    unsafe { mdx_free(out, 4) };
    assert_eq!(
        serde_json::from_str::<Value>(&text).unwrap()["revision"],
        2,
        "{text}"
    );
}

#[test]
fn stale_and_dropped_handles() {
    let one = Handle::open();
    let two = Handle::open();
    assert_ne!(two.0, one.0, "handles are distinct; tests share the table");
    let stale = Handle(999);
    assert_eq!(
        stale.call("version", json!({}))["error"]["kind"],
        "not_found"
    );
    unsafe { mdx_drop(one.0) };
    assert_eq!(one.call("version", json!({}))["error"]["kind"], "not_found");
    unsafe { mdx_drop(0) };
    unsafe { mdx_drop(999) };
    assert_eq!(two.call("version", json!({}))["abi"], 1);
}

#[test]
fn spans_are_bytes_of_the_utf8_source() {
    let (h, _) = loaded();
    let target = "notes/Guide.md";
    let source = fixture_files()
        .into_iter()
        .find(|(f, _)| f == target)
        .unwrap()
        .1;
    let bytes = source.as_bytes();
    for (query, original) in [
        ("a special phrase", "a **special** phrase"),
        ("at&t", "AT&amp;T"),
        ("東京", "東京"),
    ] {
        let hit = &h.call("search", json!({ "q": query }))["results"][0];
        let (start, end) = (
            hit["start"].as_u64().unwrap() as usize,
            hit["end"].as_u64().unwrap() as usize,
        );
        assert_eq!(std::str::from_utf8(&bytes[start..end]).unwrap(), original);
        assert!(hit["revision"].is_u64());
    }
    // The tree's spans are bytes too: the paragraph naming 東京 and the emoji.
    let tree = h.call("document", json!({ "file": target }))["tree"].clone();
    let mut spans = vec![];
    fn walk(n: &Value, out: &mut Vec<(usize, usize, String)>) {
        let span = n["span"].as_array().unwrap();
        out.push((
            span[0].as_u64().unwrap() as usize,
            span[1].as_u64().unwrap() as usize,
            n["kind"].to_string(),
        ));
        for c in n["children"].as_array().unwrap() {
            walk(c, out)
        }
    }
    walk(&tree, &mut spans);
    let text = spans.iter().find(|(_, _, k)| k.contains("東京")).unwrap();
    let (a, b) = (text.0, text.1);
    assert!(std::str::from_utf8(&bytes[a..b]).unwrap().contains("東京"));
    assert_eq!(spans[0].0, 0);
    assert_eq!(spans[0].1, bytes.len());
}

#[test]
fn version_matches_the_crate() {
    let h = Handle::open();
    let version = h.call("version", json!({}));
    assert_eq!(version["abi"], json!(unsafe { mdx_abi_version() }));
    let core = unsafe { std::ffi::CStr::from_ptr(mdx_core_version() as *const std::ffi::c_char) }
        .to_str()
        .unwrap();
    assert_eq!(core, env!("CARGO_PKG_VERSION"));
    assert_eq!(version["core"], core);
}

#[test]
fn a_host_declares_the_snapshot_writable() {
    // Read-only by default: the editing rules cannot even start.
    let h = Handle::open();
    h.load(json!({ "entries": [{ "dir": "", "name": "README.md", "kind": "file", "len": 7 }] }));
    h.call(
        "texts",
        json!({ "files": [{ "file": "README.md", "text": "# Title" }] }),
    );
    assert_eq!(
        h.call("draft", json!({ "file": "README.md" }))["error"]["kind"],
        "unsupported"
    );
    assert_eq!(
        h.call(
            "check_save",
            json!({ "file": "README.md", "tag": "\"x\"", "text": "y" })
        )["error"]["kind"],
        "unsupported"
    );
    // Writable: the checks run, the host writes.
    let loaded = h.load(json!({
        "entries": [{ "dir": "", "name": "README.md", "kind": "file", "len": 7 }],
        "writable": true
    }));
    assert_eq!(loaded["revision"], 2, "the entries did not change");
    let draft = h.call("draft", json!({ "file": "README.md" }));
    assert_eq!(
        draft,
        json!({ "text": "# Title", "tag": draft["tag"], "crlf": false })
    );
    let tag = draft["tag"].as_str().unwrap();
    assert_eq!(
        h.call(
            "check_save",
            json!({ "file": "README.md", "tag": tag, "text": "# Title" })
        ),
        json!({ "ok": true })
    );
    assert_eq!(
        h.call(
            "check_save",
            json!({ "file": "README.md", "tag": tag, "text": "# Draft" })
        ),
        json!({ "ok": true })
    );
    assert_eq!(
        h.call(
            "check_save",
            json!({ "file": "README.md", "tag": tag, "text": "# Draft\r\n" })
        )["reason"],
        "Use LF in drafts"
    );
    assert_eq!(
        h.call(
            "check_save",
            json!({ "file": "README.md", "tag": tag, "text": "# \u{1b}" })
        )["reason"],
        "Unsupported size or control characters"
    );
    // The file changed on the machine and the host re-lists its new length: the held text is stale, so the
    // host re-reads it first, and then the draft's tag no longer matches.
    let moved = h.load(json!({
        "entries": [{ "dir": "", "name": "README.md", "kind": "file", "len": 11 }],
        "writable": true
    }));
    assert_eq!(moved["revision"], 3);
    assert_eq!(moved["need"], json!(["README.md"]));
    assert_eq!(
        h.call(
            "check_save",
            json!({ "file": "README.md", "tag": tag, "text": "# Draft" })
        )["error"]["kind"],
        "need_text"
    );
    h.call(
        "texts",
        json!({ "files": [{ "file": "README.md", "text": "# Elsewhere" }] }),
    );
    assert_eq!(
        h.call(
            "check_save",
            json!({ "file": "README.md", "tag": tag, "text": "# Draft" })
        )["reason"],
        "File changed on disk"
    );
    // A later load without the flag is read-only again.
    h.load(json!({ "entries": [{ "dir": "", "name": "README.md", "kind": "file", "len": 11 }] }));
    assert_eq!(
        h.call("draft", json!({ "file": "README.md" }))["error"]["kind"],
        "unsupported"
    );
}

#[test]
fn edit_methods_against_a_writable_source() {
    let h = Handle::open();
    h.load(entries());
    h.call("texts", texts(&notes()));
    assert_eq!(
        h.call("draft", json!({ "file": "README.md" }))["error"]["kind"],
        "unsupported"
    );
    assert_eq!(h.call("__mem", json!({})), json!({ "memory": true }));
    h.load(json!({ "entries": [{ "dir": "", "name": "README.md", "kind": "file", "len": 7 }] }));
    h.call(
        "texts",
        json!({ "files": [{ "file": "README.md", "text": "# Title" }] }),
    );
    let draft = h.call("draft", json!({ "file": "README.md" }));
    assert_eq!(draft["text"], "# Title");
    assert_eq!(draft["crlf"], false);
    assert!(draft["tag"].as_str().unwrap().starts_with('"'));
    let preview = h.call(
        "preview",
        json!({ "file": "README.md", "text": "# Draft\n\nBody" }),
    );
    assert_eq!(preview["source"], "# Draft\n\nBody");
    assert_eq!(preview["tree"]["children"][0]["kind"]["id"], "draft");
    assert_eq!(
        preview["revision"],
        h.call("catalog", json!({}))["revision"]
    );
    assert_eq!(
        h.call(
            "check_save",
            json!({ "file": "README.md", "tag": draft["tag"], "text": "# Draft" })
        ),
        json!({ "ok": true })
    );
    assert_eq!(
        h.call(
            "check_save",
            json!({ "file": "README.md", "tag": draft["tag"], "text": "# Draft\r\n" })
        )["reason"],
        "Use LF in drafts"
    );
    assert_eq!(
        h.call(
            "check_save",
            json!({ "file": "README.md", "tag": "\"stale\"", "text": "# Draft" })
        )["reason"],
        "File changed on disk"
    );
    assert_eq!(
        h.call(
            "check_save",
            json!({ "file": "missing.md", "tag": "\"x\"", "text": "y" })
        )["error"]["kind"],
        "not_found"
    );
    // The footnote definitions are reported by their spans.
    h.call(
        "texts",
        json!({ "files": [{ "file": "README.md", "text": "Note[^1]\n\n[^1]: The note" }] }),
    );
    let doc = h.call("document", json!({ "file": "README.md" }));
    assert_eq!(doc["definitions"], json!([[10, 24]]));
}
