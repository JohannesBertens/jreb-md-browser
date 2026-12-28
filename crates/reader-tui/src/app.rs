use crate::{
    Browser,
    layout::{Action, Page, accent, clean},
    selection::Selection,
    worker::{Answer, Job, Worker},
};
use crossterm::event::{
    KeyCode as K, KeyEvent, KeyModifiers as M, MouseButton, MouseEvent, MouseEventKind,
};
use ratatui::{
    Frame,
    layout::Rect,
    style::Stylize,
    text::Line,
    widgets::{Block, Borders, Paragraph},
};
use reader_core::{Catalog, Destination, Document, Kind, Node, Workspace, basename};
use std::{collections::HashSet, sync::Arc};
use unicode_segmentation::UnicodeSegmentation;

#[derive(Clone, Default)]
struct Position {
    file: String,
    fragment: String,
    source: usize,
    hit: Option<usize>,
    focus: Option<usize>,
    toggles: HashSet<usize>,
    revision: u64,
}
impl Position {
    fn at(file: String, fragment: String) -> Self {
        Self {
            file,
            fragment,
            ..Default::default()
        }
    }
}
#[derive(Clone)]
struct Entry {
    label: String,
    go: Position,
    folder: bool,
}
#[derive(PartialEq, Clone, Copy)]
enum Mode {
    Read,
    Tree,
    Files,
    Contents,
    Outline,
    Backlinks,
    Choose,
}
impl Mode {
    fn prompt(self) -> bool {
        matches!(self, Self::Files | Self::Contents)
    }
    fn name(self) -> &'static str {
        match self {
            Self::Files => "Find files",
            Self::Contents => "Search contents",
            Self::Outline => "On this page",
            Self::Backlinks => "Backlinks",
            Self::Choose => "Choose a path",
            Self::Read => "Reading",
            _ => "Files",
        }
    }
}
// A section jump and a search hit both need their collapsed ancestors open.
fn reveal(n: &Node, pos: &mut Position) -> bool {
    if let Some(offset) = pos.hit {
        if !n.span.contains(&offset) {
            return false;
        }
    } else if matches!(&n.kind, Kind::Heading(_,name) | Kind::Anchor(name) if name==&pos.fragment) {
        return true;
    }
    let child_found = n.children.iter().any(|child| reveal(child, pos));
    if !child_found && pos.hit.is_none() {
        return false;
    }
    if matches!(
        n.kind,
        Kind::Properties(_)
            | Kind::Callout {
                open: Some(false),
                ..
            }
    ) {
        pos.toggles.insert(n.span.start);
    }
    true
}

#[derive(Clone, Copy)]
enum Target {
    Button(K),
    Entry(usize),
    Reader,
}

pub struct App<'a> {
    ws: Arc<Workspace>,
    saves: u64,
    pub editor: Option<crate::edit::Editor>,
    targets: Vec<(Rect, Target)>,
    selection: Option<Selection>,
    folder: String,
    catalog: Arc<Catalog>,
    worker: Worker,
    doc: Option<Document>,
    media: crate::media::Media,
    pub graphics: crate::graphics::Graphics,
    graph: Option<crate::graph::Panel>,
    raw: bool,
    source_mode: bool,
    position: Position,
    pending: Option<Position>,
    from_browser: bool,
    history: Vec<Position>,
    mode: Mode,
    previous: Mode,
    tree: Vec<Entry>,
    expanded: HashSet<String>,
    tree_index: usize,
    matches: Vec<Entry>,
    selected: usize,
    query: String,
    page: Page,
    width: usize,
    height: usize,
    top: usize,
    left: u16,
    status: String,
    browser: Option<&'a mut dyn Browser>,
    help: bool,
}
impl<'a> App<'a> {
    pub fn new(ws: Arc<Workspace>, browser: Option<&'a mut dyn Browser>) -> Self {
        let mut a = Self {
            ws: ws.clone(),
            saves: ws.saves(),
            editor: None,
            targets: Vec::new(),
            selection: None,
            folder: ws.folder.clone(),
            catalog: ws.catalog(),
            worker: Worker::start(ws, crate::graphics::detect()),
            graphics: Default::default(),
            doc: None,
            media: Default::default(),
            graph: None,
            raw: false,
            source_mode: false,
            position: Position::default(),
            pending: None,
            from_browser: false,
            history: vec![],
            mode: Mode::Read,
            previous: Mode::Read,
            tree: vec![],
            expanded: HashSet::new(),
            tree_index: 0,
            matches: vec![],
            selected: 0,
            query: String::new(),
            page: Page::default(),
            width: 0,
            height: 1,
            top: 0,
            left: 0,
            status: String::new(),
            browser,
            help: false,
        };
        a.build_tree();
        a.load(Position::default(), false);
        a
    }
    fn build_tree(&mut self) {
        self.tree.clear();
        let mut seen = HashSet::new();
        for file in &self.catalog.files {
            let mut depth = 0;
            let mut visible = true;
            for (i, _) in file.match_indices('/') {
                let path = &file[..i];
                let expanded = self.expanded.contains(path);
                if seen.insert(path) {
                    self.tree.push(Entry {
                        label: format!(
                            "{}{} {}",
                            "  ".repeat(depth),
                            if expanded { "▾" } else { "▸" },
                            basename(path)
                        ),
                        folder: true,
                        go: Position::at(path.into(), String::new()),
                    });
                }
                if !expanded {
                    visible = false;
                    break;
                }
                depth += 1
            }
            if visible {
                self.tree.push(Entry {
                    label: format!("{}  {}", "  ".repeat(depth), basename(file)),
                    folder: false,
                    go: Position::at(file.clone(), String::new()),
                })
            }
        }
        self.tree_index = self.tree_index.min(self.tree.len().saturating_sub(1));
    }
    fn source(&self) -> usize {
        self.page.rows.get(self.top).map_or(0, |row| row.source)
    }
    fn share_scroll(&mut self) {
        let Some(doc) = &self.doc else { return };
        let end = self.page.rows.len().saturating_sub(self.height);
        let offset = if self.top == 0 {
            0
        } else if end > 0 && self.top >= end {
            doc.root.span.end
        } else {
            self.source()
        };
        if let Some(browser) = &mut self.browser {
            browser.scroll(&doc.file, offset);
        }
    }

    fn follow_scroll(&mut self, offset: usize) {
        let end = self.page.rows.len().saturating_sub(self.height);
        self.top = if self
            .doc
            .as_ref()
            .is_some_and(|doc| offset >= doc.root.span.end)
        {
            end
        } else {
            self.page.source_row(offset).min(end)
        };
        self.position.focus = None;
    }
    fn current(&self) -> Position {
        let mut pos = self.position.clone();
        pos.source = self.source();
        pos.fragment.clear();
        pos
    }
    fn load(&mut self, mut pos: Position, remember: bool) {
        if remember && self.doc.is_some() {
            self.history.push(self.current())
        }
        if pos.file.is_empty() && !pos.fragment.is_empty() {
            pos.file = self.position.file.clone()
        }
        self.graph = None;
        self.preview(false);
        self.status = "Opening…".into();
        self.worker.submit(Job::Read(pos.file.clone()));
        self.pending = Some(pos);
        self.mode = Mode::Read;
        self.left = 0
    }
    fn layout(&mut self, source: usize) {
        if let Some(doc) = &self.doc {
            self.page = if self.raw {
                Page::raw(doc)
            } else {
                Page::render(
                    doc,
                    self.width,
                    &self.position.toggles,
                    &self.media,
                    self.source_mode,
                )
            };
            self.top = self.page.source_row(source);
            self.left = 0;
        }
    }
    fn refresh_note(&mut self) {
        let mut p = self.current();
        if self.ws.editing() {
            p.revision = 0;
            p.toggles.clear();
            p.hit = None;
            p.focus = None;
        }
        self.worker.submit(Job::Refresh(p.file.clone()));
        self.pending = Some(p);
        self.status = "Refreshing…".into();
        self.mode = Mode::Read;
        self.left = 0;
    }
    pub fn update(&mut self) -> bool {
        if let Some(editor) = &self.editor {
            return editor.ready();
        }
        if self.saves != self.ws.saves()
            && self.pending.is_none()
            && self.graph.is_none()
            && matches!(self.mode, Mode::Read | Mode::Tree)
        {
            self.saves = self.ws.saves();
            self.refresh_note();
        }
        let mut dirty = false;
        if let Some(browser) = &mut self.browser
            && let Some(page) = browser.changed()
        {
            if let Some(offset) = page.offset
                && self.pending.is_none()
                && self.position.file == page.file
            {
                self.follow_scroll(offset);
            } else if let Some(offset) = page.offset
                && let Some(pending) = &mut self.pending
                && pending.file == page.file
            {
                pending.source = offset;
                pending.fragment.clear();
            } else {
                self.help = false;
                self.selection = None;
                let mut pos = Position::at(page.file, page.fragment);
                if let Some(offset) = page.offset {
                    pos.source = offset;
                    pos.fragment.clear();
                }
                self.load(pos, self.pending.is_none());
                self.from_browser = true;
            }
            dirty = true;
        }
        while let Ok(reply) = self.worker.replies.try_recv() {
            if !self.worker.current(reply.generation)
                || reply.catalog.revision < self.catalog.revision
            {
                continue;
            }
            dirty = true;
            self.status.clear();
            let changed = reply.catalog.revision != self.catalog.revision;
            self.catalog = reply.catalog;
            if changed && !matches!(reply.result, Ok(Answer::Page(Some(_)))) {
                self.build_tree();
            }
            match reply.result {
                Err(e) => {
                    self.pending = None;
                    self.from_browser = false;
                    self.status = format!("Cannot open or search: {e} · r to refresh")
                }
                Ok(Answer::Page(doc)) => {
                    let mut pos = self.pending.take().unwrap_or_default();
                    let Some(doc) = doc else {
                        self.doc = None;
                        self.media = Default::default();
                        self.position = Position::default();
                        self.page = Page::default();
                        self.status = "No Markdown files found. Press r to refresh.".into();
                        continue;
                    };
                    let (doc, media) = *doc;
                    self.media = media;
                    if doc.revision != self.catalog.revision {
                        self.load(pos, false);
                        continue;
                    }
                    if pos.revision != 0 && pos.revision != doc.revision {
                        pos.hit = None;
                        pos.source = 0;
                        pos.focus = None;
                        pos.toggles.clear();
                        self.status = "Folder changed · returned to document start".into()
                    }
                    pos.revision = doc.revision;
                    pos.file = doc.file.clone();
                    for (i, _) in pos.file.match_indices('/') {
                        self.expanded.insert(pos.file[..i].into());
                    }
                    self.build_tree();
                    self.tree_index = self
                        .tree
                        .iter()
                        .position(|e| e.go.file == pos.file)
                        .unwrap_or_default();
                    if pos.hit.is_some() || !pos.fragment.is_empty() {
                        reveal(&doc.root, &mut pos);
                        if let Some(offset) = pos.hit.take() {
                            pos.source = offset
                        }
                    }
                    if !self.from_browser
                        && let Some(browser) = &mut self.browser
                    {
                        browser.navigate(&pos.file, &pos.fragment);
                    }
                    let remote = self.from_browser;
                    self.from_browser = false;
                    self.position = pos;
                    self.doc = Some(doc);
                    self.layout(self.position.source);
                    if !remote && self.position.fragment.is_empty() {
                        self.share_scroll();
                    }
                    if self.position.source > 0 && remote {
                        self.follow_scroll(self.position.source)
                    } else if !self.position.fragment.is_empty() {
                        if let Some(row) = self.page.anchors.get(&self.position.fragment) {
                            self.top = *row
                        } else {
                            self.status = format!("Section not found: {}", self.position.fragment)
                        }
                    }
                }
                Ok(Answer::Graph(result)) => {
                    if let Some(panel) = self.graph.as_mut() {
                        panel.receive(result)
                    }
                }
                Ok(Answer::Matches(results)) => {
                    if results.revision != self.catalog.revision {
                        continue;
                    }
                    self.matches = results
                        .results
                        .into_iter()
                        .map(|hit| Entry {
                            label: format!("{}  ·  {}", hit.file, hit.excerpt),
                            folder: false,
                            go: Position {
                                file: hit.file,
                                hit: Some(hit.start),
                                revision: hit.revision,
                                ..Default::default()
                            },
                        })
                        .collect();
                    if results.truncated {
                        self.status = "First 200 matches".into()
                    }
                    if let Some(first) = results.skipped.first() {
                        if results.truncated {
                            self.status.push_str(" · ")
                        }
                        self.status.push_str(&format!(
                            "Skipped {} unreadable · {first}",
                            results.skipped.len()
                        ));
                    }
                }
            }
        }
        dirty
    }
    fn overlay(&mut self, mode: Mode) {
        if matches!(self.mode, Mode::Read | Mode::Tree) {
            self.previous = self.mode
        }
        self.mode = mode;
        self.selected = 0;
        self.query.clear();
        self.matches.clear();
        self.status.clear();
        match mode {
            Mode::Outline => {
                if let Some(doc) = &self.doc {
                    self.matches = doc
                        .outline
                        .iter()
                        .map(|h| Entry {
                            label: format!(
                                "{}{}",
                                "  ".repeat(h.level.saturating_sub(1) as usize),
                                h.text
                            ),
                            folder: false,
                            go: Position::at(doc.file.clone(), h.id.clone()),
                        })
                        .collect()
                }
            }
            Mode::Backlinks => {
                self.status = "Finding backlinks…".into();
                self.worker
                    .submit(Job::Backlinks(self.position.file.clone()))
            }
            Mode::Files | Mode::Contents => self.search(),
            _ => (),
        }
    }
    fn search(&mut self) {
        self.worker.cancel();
        self.matches.clear();
        self.selected = 0;
        self.status.clear();
        if self.mode == Mode::Contents {
            if !self.query.trim().is_empty() {
                self.status = "Searching…".into();
                self.worker.submit(Job::Search(self.query.clone()))
            }
        } else {
            self.matches = self
                .catalog
                .find(&self.query)
                .into_iter()
                .map(|file| Entry {
                    label: file.clone(),
                    go: Position::at(file, String::new()),
                    folder: false,
                })
                .collect()
        }
    }
    fn activate(&mut self) {
        let Some(i) = self.position.focus else {
            self.move_link(true);
            return;
        };
        let Some((_, action)) = self.page.actions.get(i).cloned() else {
            return;
        };
        match action {
            Action::Toggle(pos) => {
                if !self.position.toggles.remove(&pos) {
                    self.position.toggles.insert(pos);
                }
                let top = self.top;
                self.layout(0);
                self.top = top.min(self.page.rows.len().saturating_sub(1));
            }
            Action::Go(destination) => match destination {
                Destination::Local { file, fragment } => {
                    self.load(Position::at(file, fragment), true)
                }
                Destination::Choices(paths, fragment) => {
                    self.overlay(Mode::Choose);
                    self.matches = paths
                        .into_iter()
                        .map(|file| Entry {
                            label: file.clone(),
                            folder: false,
                            go: Position::at(file, fragment.clone()),
                        })
                        .collect()
                }
                Destination::External(url)
                    if url.split_once(':').is_some_and(|(scheme, _)| {
                        matches!(
                            scheme.to_ascii_lowercase().as_str(),
                            "http" | "https" | "mailto"
                        )
                    }) =>
                {
                    if !url.chars().any(char::is_control) && open::that_detached(&url).is_ok() {
                        self.status = "Opened external URL".into()
                    } else {
                        self.status = "Cannot open URL".into()
                    }
                }
                Destination::Asset(path) => self.load(Position::at(path, String::new()), true),
                _ => self.status = "Unsupported destination".into(),
            },
        }
    }
    fn move_link(&mut self, forward: bool) {
        let actions = &self.page.actions;
        if actions.is_empty() {
            self.status = "No links or disclosures".into();
            return;
        }
        let i = match self.position.focus {
            Some(i) if forward => (i + 1) % actions.len(),
            Some(i) => (i + actions.len() - 1) % actions.len(),
            None if forward => actions
                .iter()
                .position(|(r, _)| *r >= self.top)
                .unwrap_or(0),
            None => actions
                .iter()
                .rposition(|(r, _)| *r < self.top + self.height)
                .unwrap_or(actions.len() - 1),
        };
        self.position.focus = Some(i);
        let (row, action) = &actions[i];
        if *row < self.top || *row >= self.top + self.height {
            self.top = row.saturating_sub(2)
        }
        self.status = match action {
            Action::Go(Destination::External(url)) => format!("Enter opens {url}"),
            Action::Go(Destination::Local { file, fragment }) => format!(
                "Enter → {file}{}",
                if fragment.is_empty() {
                    String::new()
                } else {
                    format!("#{fragment}")
                }
            ),
            Action::Toggle(_) => "Enter toggles section".into(),
            _ => "Enter to follow".into(),
        };
    }
    pub fn preview(&mut self, show: bool) -> bool {
        if self.raw == show
            || (show
                && (self.help
                    || self.graph.is_some()
                    || !reader_core::is_note(&self.position.file)
                    || self.mode != Mode::Read))
        {
            return false;
        }
        if show
            && self
                .doc
                .as_ref()
                .is_some_and(|doc| doc.source.lines().nth(250_000).is_some())
        {
            self.status = "Raw preview limited to 250,000 lines".into();
            return true;
        }
        self.raw = show;
        self.selection = None;
        self.layout(self.source());
        true
    }
    pub fn key(&mut self, key: KeyEvent) -> bool {
        if let Some(editor) = &mut self.editor {
            if editor.key(&self.ws, key) {
                self.editor = None;
                self.saves = self.ws.saves();
                self.refresh_note();
            }
            return true;
        }
        let ctrl = key.modifiers.contains(M::CONTROL);
        let code = key.code;
        let interrupt = ctrl && code == K::Char('c');
        if let Some(selection) = self.selection.take()
            && !selection.text.is_empty()
            && (interrupt || code == K::Char('y'))
        {
            let command = crossterm::clipboard::CopyToClipboard::to_clipboard_from(selection.text);
            self.status = match crossterm::execute!(std::io::stdout(), command) {
                Ok(()) => "Sent to terminal clipboard".into(),
                Err(error) => format!("Copy failed — {error}"),
            };
            return true;
        }
        if interrupt {
            return false;
        }
        if let Some(panel) = &mut self.graph {
            match panel.key(code, &self.worker) {
                crate::graph::Action::Close => {
                    self.worker.cancel();
                    self.graph = None;
                }
                crate::graph::Action::Open(file) => {
                    self.load(Position::at(file, String::new()), true)
                }
                crate::graph::Action::Stay => (),
            }
            return true;
        }
        if code == K::Esc && self.raw {
            self.preview(false);
            return true;
        }
        if self.help {
            self.help = false;
            return true;
        }
        if self.mode.prompt() {
            match code {
                K::Char(c) if !ctrl => {
                    self.query.push(c);
                    self.search();
                    return true;
                }
                K::Backspace => {
                    if let Some((i, _)) = self.query.grapheme_indices(true).next_back() {
                        self.query.truncate(i);
                        self.search()
                    }
                    return true;
                }
                _ => (),
            }
        }
        if code == K::Char('q') {
            return false;
        }
        if self.pending.is_some() {
            return true;
        }
        self.status.clear();
        if ((ctrl && code == K::Char('p'))
            || (code == K::Char('w') && matches!(self.mode, Mode::Read | Mode::Tree)))
            && let Some(browser) = &mut self.browser
        {
            let source = self.page.rows.get(self.top).map_or(0, |row| row.source);
            let section = self
                .doc
                .as_ref()
                .and_then(|d| d.outline.iter().rfind(|h| h.offset <= source))
                .map_or("", |h| &h.id);
            self.status = browser
                .open(&self.position.file, section)
                .unwrap_or_else(|e| e.to_string());
            if self.top > 0 {
                self.share_scroll();
            }
            return true;
        }
        if ctrl && code == K::Char('f') {
            self.overlay(Mode::Contents);
            return true;
        }
        if !matches!(self.mode, Mode::Read | Mode::Tree) {
            match code {
                K::Esc => {
                    self.worker.cancel();
                    self.mode = self.previous
                }
                K::Up => self.selected = self.selected.saturating_sub(1),
                K::Down => {
                    self.selected = (self.selected + 1).min(self.matches.len().saturating_sub(1))
                }
                K::Enter => {
                    if let Some(e) = self.matches.get(self.selected) {
                        self.load(e.go.clone(), true)
                    }
                }
                _ => (),
            }
            return true;
        }
        let old_top = self.top;
        match code {
            K::Char('g') if reader_core::is_note(&self.position.file) => {
                self.preview(false);
                self.graph = Some(crate::graph::Panel::new(
                    self.position.file.clone(),
                    &self.worker,
                ));
            }
            K::Char('?') => self.help = true,
            K::Tab | K::BackTab => {
                self.mode = if self.mode == Mode::Read {
                    Mode::Tree
                } else {
                    Mode::Read
                }
            }
            K::Char('/') => self.overlay(Mode::Files),
            K::Char('b') => self.overlay(Mode::Backlinks),
            K::Char('o') => self.overlay(Mode::Outline),
            K::Char('r') => self.refresh_note(),
            K::Char('e') if self.mode == Mode::Read && self.doc.is_some() => {
                if self.ws.editing() {
                    self.preview(false);
                    match crate::edit::Editor::open(&self.ws, &self.position.file, self.source()) {
                        Ok(editor) => self.editor = Some(editor),
                        Err(_) => {
                            self.status =
                                "Read only — check size, permissions and line endings".into()
                        }
                    }
                } else {
                    self.status = "Start with --edit to edit notes".into();
                }
            }
            K::Char('m') if !self.raw && !self.media.diagrams.is_empty() => {
                let anchor = self.source();
                self.source_mode = !self.source_mode;
                self.left = 0;
                self.layout(anchor);
                self.status = if self.source_mode {
                    "Mermaid source · m to render"
                } else {
                    "Visual diagrams · m for source"
                }
                .into();
            }
            K::Backspace => {
                if let Some(pos) = self.history.pop() {
                    self.load(pos, false)
                }
            }
            _ if self.mode == Mode::Tree => match code {
                K::Up => self.tree_index = self.tree_index.saturating_sub(1),
                K::Down => {
                    self.tree_index = (self.tree_index + 1).min(self.tree.len().saturating_sub(1))
                }
                K::Enter => {
                    if let Some(entry) = self.tree.get(self.tree_index).cloned() {
                        if entry.folder {
                            if !self.expanded.remove(&entry.go.file) {
                                self.expanded.insert(entry.go.file);
                            }
                            self.build_tree()
                        } else {
                            self.load(entry.go, true)
                        }
                    }
                }
                K::Esc => self.mode = Mode::Read,
                _ => (),
            },
            K::Char(']') => self.move_link(true),
            K::Char('[') => self.move_link(false),
            K::Enter => self.activate(),
            K::Left => self.left = self.left.saturating_sub(5),
            K::Right => {
                self.left = self.left.saturating_add(5).min(self.page.pan_limit(
                    self.top,
                    self.height,
                    self.width,
                ))
            }
            _ => {
                self.position.focus = None;
                let last = self.page.rows.len().saturating_sub(1);
                self.top = match code {
                    K::Home => 0,
                    K::End => last.saturating_sub(self.height - 1),
                    K::Up => self.top.saturating_sub(1),
                    K::Down => (self.top + 1).min(last),
                    K::PageDown | K::Char(' ') => (self.top + self.height).min(last),
                    K::PageUp => self.top.saturating_sub(self.height),
                    _ => self.top,
                }
            }
        }
        if self.top != old_top && self.pending.is_none() {
            self.share_scroll();
        }
        true
    }
    pub fn mouse(&mut self, event: MouseEvent) -> bool {
        if self.editor.is_some() {
            return false;
        }
        if let Some(panel) = &mut self.graph {
            if let Some(k) = panel.mouse(event) {
                self.key(k.into());
                return true;
            }
            return false;
        }
        let (x, y) = (event.column, event.row);
        let click = match event.kind {
            MouseEventKind::Drag(MouseButton::Left) => {
                let Some(selection) = self.selection.as_mut() else {
                    return false;
                };
                selection.extend(x, y);
                return true;
            }
            MouseEventKind::Up(MouseButton::Left) => {
                let Some(selection) = self.selection.as_mut() else {
                    return false;
                };
                if selection.extend(x, y) {
                    return true;
                }
                self.selection = None;
                true
            }
            MouseEventKind::Down(MouseButton::Left) => true,
            MouseEventKind::ScrollUp | MouseEventKind::ScrollDown => false,
            _ => return false,
        };
        if self.help {
            self.help = !click;
            return click;
        }
        let Some(&(rect, target)) = self
            .targets
            .iter()
            .find(|(area, _)| area.contains((x, y).into()))
        else {
            return false;
        };
        if self.pending.is_some() {
            return false;
        }
        let key = match target {
            Target::Button(key) if click => key,
            Target::Button(_) => return false,
            Target::Entry(index) => {
                if matches!(self.mode, Mode::Read | Mode::Tree) {
                    self.mode = Mode::Tree;
                    if click {
                        self.tree_index = index;
                    }
                } else if click {
                    self.selected = index;
                }
                K::Enter
            }
            Target::Reader => {
                self.mode = Mode::Read;
                if click && matches!(event.kind, MouseEventKind::Down(_)) {
                    self.selection = Some(Selection::new(rect, x, y));
                    self.position.focus = None;
                    self.status.clear();
                    return true;
                }
                if click {
                    self.position.focus = self
                        .page
                        .rows
                        .get(self.top + usize::from(y - rect.y))
                        .and_then(|row| {
                            row.action_at(
                                usize::from(x - rect.x)
                                    + if row.code { usize::from(self.left) } else { 0 },
                            )
                        });
                    if self.position.focus.is_none() {
                        self.status.clear();
                        return true;
                    }
                }
                K::Enter
            }
        };
        if click {
            self.key(key.into());
        } else {
            let direction = if event.kind == MouseEventKind::ScrollUp {
                K::Up
            } else {
                K::Down
            };
            for _ in 0..3 {
                self.key(direction.into());
            }
        }
        true
    }

    pub fn draw(&mut self, frame: &mut Frame) {
        self.graphics.begin();
        self.targets.clear();
        let area = frame.area();
        let (w, h) = (area.width, area.height);
        if h < 5 || w < 12 {
            self.selection = None;
            frame.render_widget("Resize", area);
            return;
        }
        if let Some(editor) = &mut self.editor {
            editor.draw(&self.ws, frame);
            return;
        }
        if let Some(panel) = &mut self.graph {
            panel.draw(frame);
            return;
        }
        let wide = w >= 80;
        let overlay = !matches!(self.mode, Mode::Read | Mode::Tree);
        let side = if wide { (w / 4).clamp(22, 34) } else { 0 };
        let width = (w - side - 3) as usize;
        self.height = (h - 3) as usize;
        if crate::graphics::refresh_cell(&mut self.media.picker) || self.width != width {
            let anchor = self.source();
            self.width = width;
            self.layout(anchor);
        }
        let mut x = 0;
        let controls = if overlay {
            &[("[Close]", K::Esc)][..]
        } else {
            &[
                (
                    if self.mode == Mode::Tree {
                        "[Read]"
                    } else {
                        "[Files]"
                    },
                    K::Tab,
                ),
                ("[Back]", K::Backspace),
                ("[Find]", K::Char('/')),
                ("[Graph]", K::Char('g')),
            ][..]
        };
        for &(label, key) in controls {
            let width = label.len() as u16;
            if x + width > w {
                break;
            }
            let rect = Rect::new(x, 0, width, 1);
            frame.render_widget(Line::styled(label, accent()), rect);
            self.targets.push((rect, Target::Button(key)));
            x += width + 1;
        }
        let x = x.min(w);
        let title = if wide {
            format!(" {}  /  {}", self.folder, self.position.file)
        } else {
            self.position.file.clone()
        };
        frame.render_widget(
            Line::styled(clean(&title), accent().bold()),
            Rect::new(x, 0, w - x, 1),
        );
        if !overlay && (wide || self.mode == Mode::Tree) {
            let size = if wide { side } else { w };
            let rect = Rect::new(0, 1, size, h - 3);
            frame.render_widget(Block::default().borders(Borders::RIGHT), rect);
            draw_list(
                frame,
                &mut self.targets,
                &self.tree,
                self.tree_index,
                rect,
                self.mode == Mode::Tree,
            )
        }
        if !overlay && (wide || self.mode == Mode::Read) {
            let reader = Rect::new(side + 2, 1, w - side - 3, h - 3);
            if self.selection.as_ref().is_some_and(|s| s.area != reader) {
                self.selection = None;
            }
            self.targets.push((reader, Target::Reader));
            self.left = self
                .left
                .min(self.page.pan_limit(self.top, self.height, self.width));
            for (i, row) in self
                .page
                .rows
                .iter()
                .skip(self.top)
                .take(self.height)
                .enumerate()
            {
                let line = Paragraph::new(row.line(self.position.focus))
                    .scroll((0, if row.code { self.left } else { 0 }));
                frame.render_widget(
                    line,
                    Rect::new(reader.x, reader.y + i as u16, reader.width, 1),
                );
            }
            // Capture text before inline image encoders put terminal commands in cells.
            if let Some(selection) = &mut self.selection {
                selection.highlight(frame.buffer_mut());
            }
            if !self.help {
                for picture in &self.page.pictures {
                    self.graphics.draw(picture, self.top, reader, frame);
                }
            }
        }
        if overlay {
            let field = format!(
                " {}  {}{}",
                self.mode.name(),
                self.query,
                if self.mode.prompt() { "▏" } else { "" }
            );
            frame.render_widget(Line::styled(clean(&field), accent()), Rect::new(0, 1, w, 1));
            draw_list(
                frame,
                &mut self.targets,
                &self.matches,
                self.selected,
                Rect::new(1, 2, w - 1, h - 4),
                true,
            );
            if self.matches.is_empty() && self.status.is_empty() {
                frame.render_widget(
                    if self.mode == Mode::Contents && self.query.is_empty() {
                        " Type to search"
                    } else {
                        " No results"
                    },
                    Rect::new(0, 2, w, 1),
                )
            }
        }
        let status = if self.status.is_empty() {
            format!(
                " {}   {}/{}",
                self.mode.name(),
                self.top + 1,
                self.page.rows.len().max(1)
            )
        } else {
            format!(" {}", self.status)
        };
        frame.render_widget(Line::from(clean(&status)).dim(), Rect::new(0, h - 2, w, 1));
        let keys = if self.selection.as_ref().is_some_and(|s| !s.text.is_empty()) {
            self.targets
                .push((Rect::new(0, h - 1, 6, 1), Target::Button(K::Char('y'))));
            "[Copy]  Ctrl+C / y   Esc cancel"
        } else if self.ws.editing() && !overlay && !self.raw {
            " e edit  g graph  / files  F2 raw  ? help  q quit"
        } else if self.raw && !overlay {
            " Raw Markdown   Esc return   ← → pan"
        } else if !overlay && !self.media.diagrams.is_empty() {
            if self.source_mode {
                " m diagram   ←→ pan   ? help   q quit"
            } else {
                " m source   ←→ pan   ? help   q quit"
            }
        } else if overlay {
            " ↑↓ select   Enter open   Esc return"
        } else if w < 70 || (self.browser.is_some() && w < 83) {
            " Tab panes  / find  ? help  q quit"
        } else {
            " Tab panes  [] links  Enter open  / files  Ctrl+F text  F2 raw  ? help  q quit"
        };
        let mut footer = Line::styled(keys, accent());
        let preview = "  Ctrl+P web";
        if self.browser.is_some() && !overlay && footer.width() + preview.len() <= usize::from(w) {
            footer.push_span(preview);
        }
        frame.render_widget(footer, Rect::new(0, h - 1, w, 1));
        if self.help {
            frame.render_widget(ratatui::widgets::Clear, area);
            let mut help = vec![
                " md-explorer",
                " Drag        Select text, then Ctrl+C or y",
                " Tab         Files / reading",
                " ↑ ↓         Move or scroll",
                " ← →         Pan diagrams and code",
                " Enter       Follow or toggle",
                " [ ]         Previous / next link",
                " Backspace   Go back",
                " /           Find files",
                " Ctrl+F      Search contents",
                " o           Outline",
                " b backlinks    g link graph",
                " F2          Hold for raw Markdown",
                " m           Diagram / source",
                " r refresh   e edit (--edit)",
                " Esc         Dismiss",
                " q           Quit",
            ];
            if self.browser.is_some() {
                help.push(" Ctrl+P      Open in browser")
            }
            frame.render_widget(Paragraph::new(help.join("\n")), area)
        }
    }
}
fn draw_list(
    frame: &mut Frame,
    targets: &mut Vec<(Rect, Target)>,
    entries: &[Entry],
    selected: usize,
    area: Rect,
    focus: bool,
) {
    let start = selected
        .saturating_sub(area.height as usize / 2)
        .min(entries.len().saturating_sub(area.height as usize));
    for (i, entry) in entries
        .iter()
        .enumerate()
        .skip(start)
        .take(area.height as usize)
    {
        let row = Line::from(format!(
            "{}{}",
            if i == selected { "› " } else { "  " },
            clean(&entry.label)
        ));
        let row = if i != selected {
            row
        } else if focus {
            row.reversed()
        } else {
            row.bold()
        };
        let rect = Rect::new(area.x, area.y + (i - start) as u16, area.width - 1, 1);
        targets.push((rect, Target::Entry(i)));
        frame.render_widget(row, rect)
    }
}
