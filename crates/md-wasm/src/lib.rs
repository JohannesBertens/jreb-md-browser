//! The C ABI over reader-core: JSON in, JSON out, no glue code. One handle is one `Instance`: a `Workspace` over
//! the `SnapshotSource` a host feeds. Every export catches panics and answers them as JSON, so the host never sees
//! a trap it did not cause. Strings cross as (pointer, length); an answer is one JSON buffer with a trailing NUL,
//! its length through `out_len`, and the host frees it with `mdx_free`.
//!
//! Exports: `mdx_abi_version() -> 1`, `mdx_core_version() -> *const u8` (NUL-terminated), `mdx_alloc(len) -> *mut u8`,
//! `mdx_free(ptr, len)`, `mdx_open() -> handle` (0 on failure), `mdx_drop(handle)`, `mdx_load(handle, json, len,
//! out_len) -> *mut u8` and `mdx_call(handle, method, mlen, args, alen, out_len) -> *mut u8`. `mdx_load` is
//! `mdx_call` with the method `load`.
//!
//! Methods, with their arguments and answers:
//!
//! | Method | Arguments | Answer |
//! | --- | --- | --- |
//! | `load` | `{ entries: [{ dir, name, kind: "dir"\|"file"\|"symlink"|"other", len, modified? }], folder?, budget?, writable? }` | `{ revision, files, media: [{ file, mime }], initial, need: [file], needBytes, partial }` |
//! | `texts` | `{ files: [{ file, text, modified? }], failed: [file] }` | `{ revision, indexed, partial }` |
//! | `document` | `{ file }` (no refresh) | `{ revision, file, source, outline, tree, definitions: [[start, end]], length }`, or `need_text` |
//! | `catalog` | `{}` | `{ revision, files, media: [{ file, mime }], initial, partial, missing: [file] }` |
//! | `files` | `{ q }` | `{ results: [{ file }], truncated }` |
//! | `search` | `{ q, backlinks?: file }` | `{ results: [{ file, excerpt, start, end, revision }], truncated, skipped: [file], partial, missing: [file], revision }` |
//! | `graph` | `{ file?, scope?: "both"\|"in"\|"out"\|"folder", q?, expand?: [file] }` | `{ nodes, edges: [[from, to]], visible_edges, hidden, skipped }` |
//! | `resolve` | `{ file, raw, wiki?, image? }` | the `Destination`: `{ kind: "Local", file, fragment }`, `{ kind: "Asset", path }`, `{ kind: "External", url }`, `{ kind: "Choices", candidates, fragment }` or `{ kind: "Missing" }` |
//! | `draft` | `{ file }` | `{ text, tag, crlf }` |
//! | `preview` | `{ file, text }` | the `document` shape for the draft |
//! | `check_save` | `{ file, tag, text }` | `{ ok }` or `{ ok: false, reason }`; `not_found`, `need_text` or `unsupported` as errors |
//! | `version` | `{}` | `{ core, abi }` |
//!
//! `dir` is "" for the root and otherwise a path without a trailing `/`; `modified` is milliseconds since the
//! epoch; `budget` is the bytes of text the host may supply this round (64 MiB by default). `writable` (false by
//! default) lets the host declare the library writable, so `draft` and `check_save` run their checks; the host
//! declares it and the host enforces it: every write is the host's own (`save_atomic` stays `Unsupported`).
//! `media` carries each attachment's MIME type from the core's own table (a deliberate change from C2's
//! `media: [file]`, so no host mirrors the core's file rules). A re-`load` that changes an entry drops its held
//! text: the note returns in `need` and `document` answers `need_text` until the host supplies it again.
//! `definitions` are the spans of the footnote definitions, the link reference definitions having been resolved
//! into `Ref` nodes. All spans, `start`/`end` and `definitions` are bytes of the file's UTF-8.
//!
//! The `tree` of `document` and `preview` is reader-core's `Node` as JSON: `{ kind, span: [a, b], children }` where
//! `kind` is a string for a childless marker (`Root`, `Paragraph`, `Rule`, `Quote`, `Item`, `Bold`, `Italic`,
//! `Strike`, `Head`, `Row`, `Cell`, `Definition`, `Term`, `Description`) and an object with its fields otherwise:
//! `Heading{level, id, text}`, `Text{text}`, `Break{hard}`, `List{start}`, `Task{checked}`, `Code{text}`,
//! `Fence{text}` (the language), `Table{align: ["default"|"left"|"center"|"right"]}`, `Anchor{id}`,
//! `Ref{raw, title, wiki, image, width, dest}`, `Footnote{id, number}`, `FootRef{id, number, count}`,
//! `Properties{entries: [[key, value], …]}`, `Callout{callout, title, open}`, `Math{display, text}` (the TeX).
//!
//! Errors are `{"error":{"kind","message"}}` with `kind` one of `not_found` (an unknown file, a stale handle),
//! `need_text`, `invalid` (bad arguments, an unknown method, an unreadable or changed note), `unsupported` (editing
//! against a source that cannot tell whether a file is read-only) and `panic`.
//!
//! Panics: every export runs under `catch_unwind`, which answers `panic` where the target unwinds (the native
//! tests). `wasm32-unknown-unknown` aborts on a panic instead, so on the real module a panic is a trap (a
//! `WebAssembly.RuntimeError` in Node): the host maps it to `panic`, and the handle it ran on is gone (`not_found`
//! afterwards) while every other handle keeps working, because an instance leaves the table while the core runs.
//!
//! Hidden methods for tests only, not for hosts: `__panic` panics inside the instance (the native tests see
//! `catch_unwind` answer it, the Node smoke test sees the trap and its isolation) and `__mem` swaps the instance to
//! an in-memory writable source (exercises the edit methods).
use reader_core::{
    Catalog, Entry, EntryKind, GraphQuery, Kind as NodeKind, MemSource, NEED_TEXT, Scope,
    SnapshotSource, Source, Workspace, media,
};
use serde_json::{Value, json};
use std::{
    io,
    panic::{AssertUnwindSafe, catch_unwind},
    ptr, slice,
    sync::{Arc, Mutex},
};

const ABI: u32 = 1;
// D7: the bytes of text a host may supply for one library.
const BUDGET: u64 = 64 * 1024 * 1024;
const CORE: &[u8] = concat!(env!("CARGO_PKG_VERSION"), "\0").as_bytes();

struct Instance {
    ws: Workspace,
    source: Arc<SnapshotSource>,
}
static SPACES: Mutex<Vec<Option<Instance>>> = Mutex::new(Vec::new());

#[derive(Clone, Copy)]
enum FaultKind {
    NotFound,
    NeedText,
    Invalid,
    Unsupported,
    Panic,
}
struct Fault {
    kind: FaultKind,
    message: String,
}
impl FaultKind {
    fn name(self) -> &'static str {
        match self {
            Self::NotFound => "not_found",
            Self::NeedText => "need_text",
            Self::Invalid => "invalid",
            Self::Unsupported => "unsupported",
            Self::Panic => "panic",
        }
    }
}
impl Fault {
    fn new(kind: FaultKind, message: impl Into<String>) -> Self {
        Self {
            kind,
            message: message.into(),
        }
    }
}
impl From<io::Error> for Fault {
    fn from(e: io::Error) -> Self {
        let kind = match e.kind() {
            io::ErrorKind::NotFound => FaultKind::NotFound,
            NEED_TEXT => FaultKind::NeedText,
            io::ErrorKind::Unsupported => FaultKind::Unsupported,
            _ => FaultKind::Invalid,
        };
        Self::new(kind, e.to_string())
    }
}
type Answer = Result<Value, Fault>;

/// # Safety
/// No pointers involved.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn mdx_abi_version() -> u32 {
    ABI
}

/// # Safety
/// The pointer stays valid for the program's lifetime; read up to the NUL.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn mdx_core_version() -> *const u8 {
    CORE.as_ptr()
}

/// # Safety
/// The host writes at most `len` bytes and frees the buffer with `mdx_free(ptr, len)`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn mdx_alloc(len: usize) -> *mut u8 {
    Box::into_raw(vec![0u8; len].into_boxed_slice()) as *mut u8
}

/// # Safety
/// `ptr` and `len` must be an `mdx_alloc` buffer or an answer with its original length, freed once.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn mdx_free(ptr: *mut u8, len: usize) {
    if ptr.is_null() || len == 0 {
        return;
    }
    drop(unsafe { Box::from_raw(ptr::slice_from_raw_parts_mut(ptr, len)) });
}

/// # Safety
/// No pointers involved; a panic or a poisoned table answers 0.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn mdx_open() -> u32 {
    catch_unwind(|| {
        let source = Arc::new(SnapshotSource::new(BUDGET as usize));
        let ws = Workspace::with_source("", source.clone() as Arc<dyn Source>)?.with_editing(true);
        let mut spaces = SPACES.lock().unwrap();
        spaces.push(Some(Instance { ws, source }));
        Ok::<_, Fault>(spaces.len() as u32)
    })
    .ok()
    .and_then(Result::ok)
    .unwrap_or(0)
}

/// # Safety
/// No pointers involved.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn mdx_drop(handle: u32) {
    let _ = catch_unwind(|| {
        let mut spaces = SPACES.lock().unwrap();
        if let Some(slot) = handle
            .checked_sub(1)
            .and_then(|i| spaces.get_mut(i as usize))
        {
            *slot = None
        }
    });
}

/// # Safety
/// `json_ptr` and `json_len` name the host's bytes; `out_len` is null or writable.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn mdx_load(
    handle: u32,
    json_ptr: *const u8,
    json_len: usize,
    out_len: *mut u32,
) -> *mut u8 {
    unsafe { mdx_call(handle, b"load".as_ptr(), 4, json_ptr, json_len, out_len) }
}

/// # Safety
/// The input pointers name the host's bytes; `out_len` is null or writable; the answer is freed with `mdx_free`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn mdx_call(
    handle: u32,
    method_ptr: *const u8,
    method_len: usize,
    args_ptr: *const u8,
    args_len: usize,
    out_len: *mut u32,
) -> *mut u8 {
    // The instance leaves the table while the core runs: a panic caught by `catch_unwind` puts it back, and a
    // trap (wasm32 has no unwinding) loses that handle alone, never the table.
    let answer = catch_unwind(|| {
        let method = unsafe { read(method_ptr, method_len) };
        let args = unsafe { read(args_ptr, args_len) };
        let method = match std::str::from_utf8(&method) {
            Ok(method) => method,
            Err(_) => return Err(Fault::new(FaultKind::Invalid, "method is not UTF-8")),
        };
        let mut spaces = SPACES.lock().unwrap();
        let Some(slot) = handle
            .checked_sub(1)
            .and_then(|i| spaces.get_mut(i as usize))
        else {
            return Err(Fault::new(
                FaultKind::NotFound,
                format!("unknown handle {handle}"),
            ));
        };
        let Some(mut instance) = slot.take() else {
            return Err(Fault::new(
                FaultKind::NotFound,
                format!("dropped handle {handle}"),
            ));
        };
        drop(spaces);
        let answer = catch_unwind(AssertUnwindSafe(|| call(&mut instance, method, &args)))
            .unwrap_or_else(|panic| Err(Fault::new(FaultKind::Panic, panic_message(panic))));
        SPACES.lock().unwrap()[handle as usize - 1] = Some(instance);
        answer
    });
    let answer =
        answer.unwrap_or_else(|panic| Err(Fault::new(FaultKind::Panic, panic_message(panic))));
    write(answer, out_len)
}

/// # Safety
/// `ptr` and `len` name the host's bytes.
unsafe fn read(ptr: *const u8, len: usize) -> Vec<u8> {
    if ptr.is_null() || len == 0 {
        return vec![];
    }
    unsafe { slice::from_raw_parts(ptr, len) }.to_vec()
}

fn write(answer: Answer, out_len: *mut u32) -> *mut u8 {
    let value = match answer {
        Ok(value) => value,
        Err(fault) => json!({ "error": { "kind": fault.kind.name(), "message": fault.message } }),
    };
    let mut bytes = serde_json::to_vec(&value).unwrap_or_else(|_| {
        b"{\"error\":{\"kind\":\"panic\",\"message\":\"not serializable\"}}".to_vec()
    });
    bytes.push(0);
    let len = bytes.len();
    let ptr = Box::into_raw(bytes.into_boxed_slice()) as *mut u8;
    if !out_len.is_null() {
        unsafe { *out_len = len as u32 }
    }
    ptr
}

fn panic_message(panic: Box<dyn std::any::Any + Send>) -> String {
    match panic.downcast::<String>() {
        Ok(s) => *s,
        Err(panic) => panic
            .downcast::<&str>()
            .map(|s| s.to_string())
            .unwrap_or_else(|_| "panic".into()),
    }
}

fn text<'a>(args: &'a Value, key: &str) -> Result<&'a str, Fault> {
    args.get(key)
        .and_then(Value::as_str)
        .ok_or_else(|| Fault::new(FaultKind::Invalid, format!("{key} must be a string")))
}
fn string(v: &Value, key: &str) -> Result<String, Fault> {
    v.get(key)
        .and_then(Value::as_str)
        .map(str::to_owned)
        .ok_or_else(|| Fault::new(FaultKind::Invalid, format!("{key} must be a string")))
}
fn array<'a>(v: &'a Value, key: &str) -> Result<&'a Vec<Value>, Fault> {
    v.get(key)
        .and_then(Value::as_array)
        .ok_or_else(|| Fault::new(FaultKind::Invalid, format!("{key} must be an array")))
}
fn number(v: &Value, key: &str) -> Option<u64> {
    v.get(key).and_then(Value::as_u64)
}
fn strings(v: &Value, key: &str) -> Result<Vec<String>, Fault> {
    array(v, key)?
        .iter()
        .map(|item| {
            item.as_str()
                .map(str::to_owned)
                .ok_or_else(|| Fault::new(FaultKind::Invalid, format!("{key} must hold strings")))
        })
        .collect()
}

fn call(inst: &mut Instance, method: &str, args: &[u8]) -> Answer {
    let args: Value = if args.is_empty() {
        json!({})
    } else {
        serde_json::from_slice(args)
            .map_err(|e| Fault::new(FaultKind::Invalid, format!("args: {e}")))?
    };
    match method {
        "version" => Ok(json!({ "core": env!("CARGO_PKG_VERSION"), "abi": ABI })),
        "load" => load(inst, &args),
        "texts" => texts(inst, &args),
        "document" => document(inst, &args, None),
        "catalog" => catalog(inst),
        "files" => files(inst, &args),
        "search" => search(inst, &args),
        "graph" => graph(inst, &args),
        "resolve" => resolve(inst, &args),
        "draft" => {
            let draft = inst.ws.draft(text(&args, "file")?)?;
            Ok(json!({ "text": draft.text, "tag": draft.tag, "crlf": draft.crlf }))
        }
        "preview" => document(inst, &args, Some(text(&args, "text")?)),
        "check_save" => check_save(inst, &args),
        "__panic" => panic!("the host asked for a panic"),
        "__mem" => {
            let memory = Arc::new(MemSource::new([] as [(&str, &str); 0]));
            let source = memory.snapshot();
            let folder = inst.ws.folder.clone();
            inst.ws = Workspace::with_source(&folder, memory.clone())?.with_editing(true);
            inst.source = source;
            Ok(json!({ "memory": true }))
        }
        other => Err(Fault::new(
            FaultKind::Invalid,
            format!("unknown method {other:?}"),
        )),
    }
}

fn load(inst: &mut Instance, args: &Value) -> Answer {
    let mut entries = vec![];
    for item in array(args, "entries")? {
        let kind = match text(item, "kind")? {
            "dir" => EntryKind::Dir,
            "file" => EntryKind::File,
            "symlink" => EntryKind::Symlink,
            "other" => EntryKind::Other,
            other => {
                return Err(Fault::new(
                    FaultKind::Invalid,
                    format!("unknown entry kind {other:?}"),
                ));
            }
        };
        entries.push((
            item.get("dir")
                .and_then(Value::as_str)
                .unwrap_or("")
                .to_owned(),
            Entry::new(
                string(item, "name")?,
                kind,
                number(item, "len").unwrap_or(0),
                number(item, "modified"),
            ),
        ));
    }
    if let Some(folder) = args.get("folder").and_then(Value::as_str) {
        inst.ws.folder = folder.to_owned();
    }
    inst.source.set_writable(
        args.get("writable")
            .and_then(Value::as_bool)
            .unwrap_or(false),
    );
    let budget = number(args, "budget").unwrap_or(BUDGET);
    inst.source.load(entries);
    let catalog = inst.ws.refresh()?;
    let need = inst.source.needed(budget as usize);
    let need_bytes: u64 = need
        .iter()
        .map(|file| inst.source.len(file).unwrap_or(0))
        .sum();
    Ok(json!({
        "revision": catalog.revision,
        "files": catalog.files,
        "media": attachments(&catalog),
        "initial": catalog.initial,
        "need": need,
        "needBytes": need_bytes,
        "partial": inst.source.partial(),
    }))
}

fn texts(inst: &mut Instance, args: &Value) -> Answer {
    let mut files = vec![];
    if let Some(list) = args.get("files") {
        for item in list
            .as_array()
            .ok_or_else(|| Fault::new(FaultKind::Invalid, "files must be an array"))?
        {
            files.push((string(item, "file")?, string(item, "text")?));
        }
    }
    let failed = match args.get("failed") {
        Some(_) => strings(args, "failed")?,
        None => vec![],
    };
    inst.source.put_texts(files);
    inst.source.fail(failed);
    let catalog = inst.ws.refresh()?;
    Ok(json!({
        "revision": catalog.revision,
        "indexed": inst.source.held(),
        "partial": inst.source.partial(),
    }))
}

fn document(inst: &mut Instance, args: &Value, draft: Option<&str>) -> Answer {
    let file = text(args, "file")?;
    let catalog = inst.ws.catalog();
    let doc = match draft {
        Some(text) => inst.ws.preview(file, text)?,
        None => inst.ws.document(&catalog, file)?,
    };
    let definitions: Vec<[usize; 2]> = doc
        .root
        .children
        .iter()
        .filter(|n| matches!(n.kind, NodeKind::Footnote(..)))
        .map(|n| [n.span.start, n.span.end])
        .collect();
    Ok(json!({
        "revision": doc.revision,
        "file": doc.file,
        "source": doc.source.as_ref(),
        "outline": doc.outline,
        "tree": serde_json::to_value(&doc.root).map_err(|e| Fault::new(FaultKind::Invalid, e.to_string()))?,
        "definitions": definitions,
        "length": doc.root.span.end,
    }))
}

fn catalog(inst: &mut Instance) -> Answer {
    let c = inst.ws.catalog();
    Ok(json!({
        "revision": c.revision,
        "files": c.files,
        "media": attachments(&c),
        "initial": c.initial,
        "partial": inst.source.partial(),
        "missing": inst.source.needed(usize::MAX),
    }))
}

// Each attachment with its type, in catalog order.
fn attachments(catalog: &Catalog) -> Vec<Value> {
    catalog
        .media
        .iter()
        .map(|file| json!({ "file": file, "mime": media(file) }))
        .collect()
}

fn files(inst: &mut Instance, args: &Value) -> Answer {
    let q = args.get("q").and_then(Value::as_str).unwrap_or("");
    let c = inst.ws.catalog();
    let results: Vec<_> = Catalog::find(&c, q)
        .into_iter()
        .map(|file| json!({ "file": file }))
        .collect();
    Ok(json!({ "results": results, "truncated": false }))
}

fn search(inst: &mut Instance, args: &Value) -> Answer {
    let q = args.get("q").and_then(Value::as_str).unwrap_or("");
    let backlinks = args.get("backlinks").and_then(Value::as_str);
    let found = inst.ws.search(q, backlinks)?;
    let mut value =
        serde_json::to_value(&found).map_err(|e| Fault::new(FaultKind::Invalid, e.to_string()))?;
    value["partial"] = json!(inst.source.partial());
    value["missing"] = json!(inst.source.needed(usize::MAX));
    Ok(value)
}

fn graph(inst: &mut Instance, args: &Value) -> Answer {
    let catalog = inst.ws.catalog();
    let file = match args.get("file").and_then(Value::as_str) {
        Some(file) => file.to_owned(),
        None => catalog
            .initial
            .clone()
            .ok_or_else(|| Fault::new(FaultKind::NotFound, "no file and no initial file"))?,
    };
    let query = GraphQuery {
        file,
        scope: match args.get("scope").and_then(Value::as_str) {
            Some("in") => Scope::Incoming,
            Some("out") => Scope::Outgoing,
            Some("folder") => Scope::Folder,
            _ => Scope::Both,
        },
        filter: args
            .get("q")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_owned(),
        expanded: match args.get("expand") {
            Some(_) => strings(args, "expand")?,
            None => vec![],
        },
    };
    let view = inst.ws.graph(&query, || false)?;
    serde_json::to_value(&view).map_err(|e| Fault::new(FaultKind::Invalid, e.to_string()))
}

fn resolve(inst: &mut Instance, args: &Value) -> Answer {
    let catalog = inst.ws.catalog();
    let dest = catalog.resolve(
        text(args, "file")?,
        text(args, "raw")?,
        args.get("wiki").and_then(Value::as_bool).unwrap_or(false),
        args.get("image").and_then(Value::as_bool).unwrap_or(false),
    );
    serde_json::to_value(&dest).map_err(|e| Fault::new(FaultKind::Invalid, e.to_string()))
}

// A refusal is an answer, not an error: the host shows the reason. A file the core does not know, a text the
// host has not supplied or a source that cannot edit at all is an error the host acts on.
fn check_save(inst: &mut Instance, args: &Value) -> Answer {
    let (file, tag, text) = (text(args, "file")?, text(args, "tag")?, text(args, "text")?);
    match inst.ws.check_save(file, tag, text) {
        Ok(()) => Ok(json!({ "ok": true })),
        Err(e)
            if matches!(
                e.kind(),
                io::ErrorKind::NotFound | io::ErrorKind::Unsupported | NEED_TEXT
            ) =>
        {
            Err(e.into())
        }
        Err(e) => Ok(json!({ "ok": false, "reason": e.to_string() })),
    }
}
