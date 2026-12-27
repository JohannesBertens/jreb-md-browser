use crate::layout::{Page, accent, clean};
use crossterm::event::{KeyCode as K, KeyEvent, KeyModifiers as M};
use ratatui::{Frame, layout::Rect, text::Line, widgets::Paragraph};
use ratatui_textarea::{CursorMove, TextArea};
use reader_core::{Draft, Workspace};
use std::io;

pub struct Editor {
    file: String,
    draft: Draft,
    area: TextArea<'static>,
    confirm: bool,
    message: String,
    preview: Option<(Page, usize)>,
    width: usize,
}

impl Editor {
    pub fn open(ws: &Workspace, file: &str, offset: usize) -> io::Result<Self> {
        let draft = ws.draft(file)?;
        let mut area = TextArea::new(draft.text.split('\n').map(String::from).collect());
        let line = draft
            .text
            .bytes()
            .take(offset)
            .filter(|b| *b == b'\n')
            .count();
        area.move_cursor(CursorMove::Jump(line as u16, 0));
        area.set_line_number_style(accent());
        area.set_cursor_line_style(Default::default());
        Ok(Self {
            file: file.into(),
            draft,
            area,
            confirm: false,
            message: String::new(),
            preview: None,
            width: 80,
        })
    }
    fn text(&self) -> String {
        self.area.lines().join("\n")
    }
    pub fn paste(&mut self, text: &str) {
        if self.confirm || self.preview.is_some() {
            return;
        }
        if text.len() + self.text().len() > reader_core::EDIT_LIMIT
            || text
                .chars()
                .any(|c| c.is_control() && !matches!(c, '\n' | '\r' | '\t'))
        {
            self.message = "Paste rejected — size or control characters".into();
            return;
        }
        self.message.clear();
        self.area
            .insert_str(text.replace("\r\n", "\n").replace('\r', "\n"));
    }
    fn render(&mut self, ws: &Workspace, top: usize) {
        match ws.preview(&self.file, &self.text()) {
            Ok(doc) => {
                self.preview = Some((
                    Page::render(
                        &doc,
                        self.width,
                        &Default::default(),
                        &Default::default(),
                        true,
                    ),
                    top,
                ))
            }
            Err(_) => self.message = "Cannot preview this draft".into(),
        }
    }
    // Return true only after an explicit save or confirmed discard.
    pub fn key(&mut self, ws: &Workspace, key: KeyEvent) -> bool {
        self.message.clear();
        let ctrl = key.modifiers.contains(M::CONTROL);
        if self.confirm {
            self.confirm = false;
            return key.code == K::Char('y');
        }
        if ctrl && key.code == K::Char('s') {
            match ws.save(&self.file, &self.draft.tag, &self.text()) {
                Ok(()) => return true,
                Err(e) if e.kind() == io::ErrorKind::AlreadyExists => {
                    self.message = "Conflict — disk changed. Draft kept. Ctrl+G to copy".into()
                }
                Err(_) => {
                    self.message = "Save failed — check size and permissions. Ctrl+G to copy".into()
                }
            }
        } else if ctrl && key.code == K::Char('g') {
            let cmd = crossterm::clipboard::CopyToClipboard::to_clipboard_from(self.text());
            self.message = if crossterm::execute!(io::stdout(), cmd).is_ok() {
                "Sent draft to terminal clipboard"
            } else {
                "Clipboard unavailable"
            }
            .into();
        } else if let Some((page, top)) = &mut self.preview {
            match key.code {
                K::Esc | K::F(2) => self.preview = None,
                K::Up | K::PageUp => {
                    *top = top.saturating_sub(if key.code == K::Up { 1 } else { 10 })
                }
                K::Down | K::PageDown => {
                    *top = (*top + if key.code == K::Down { 1 } else { 10 })
                        .min(page.rows.len().saturating_sub(1))
                }
                _ => (),
            }
        } else if key.code == K::Esc || ctrl && key.code == K::Char('c') {
            if self.text() == self.draft.text {
                return true;
            }
            self.confirm = true;
        } else if key.code == K::F(2) {
            self.render(ws, 0);
        } else if ctrl && key.code == K::Char('z') {
            self.area.undo();
        } else if ctrl && key.code == K::Char('y') {
            self.area.redo();
        } else if !matches!(key.code,K::Char(c) if c.is_control()) {
            self.area.input(key);
        }
        false
    }
    pub fn draw(&mut self, ws: &Workspace, f: &mut Frame) {
        let Rect {
            width: w,
            height: h,
            ..
        } = f.area();
        if self.width != w as usize {
            self.width = w as usize;
            if let Some((_, top)) = self.preview.take() {
                self.render(ws, top);
            }
        }
        let dirty = self
            .area
            .lines()
            .iter()
            .map(String::as_str)
            .ne(self.draft.text.split('\n'));
        let mode = if self.preview.is_some() {
            "Preview"
        } else {
            "Editing"
        };
        f.render_widget(
            Line::styled(
                format!(
                    " {mode} {}{}",
                    clean(&self.file),
                    if dirty { " *" } else { "" }
                ),
                accent(),
            ),
            Rect::new(0, 0, w, 1),
        );
        let body = Rect::new(0, 1, w, h - 2);
        if let Some((page, top)) = &mut self.preview {
            *top = (*top).min(page.rows.len().saturating_sub(body.height as usize));
            let lines = page
                .rows
                .iter()
                .skip(*top)
                .take(body.height as usize)
                .map(|row| row.line(None))
                .collect::<Vec<_>>();
            f.render_widget(Paragraph::new(lines), body);
        } else {
            f.render_widget(&self.area, body);
        }
        let hint = if self.confirm {
            "Discard changes? y to discard · any other key to stay"
        } else if !self.message.is_empty() {
            &self.message
        } else if self.preview.is_some() {
            " F2 source   ↑↓ scroll   Ctrl+S save"
        } else {
            " Ctrl+S save   Esc cancel   F2 preview   Ctrl+Z undo   Ctrl+Y redo   Ctrl+G copy"
        };
        f.render_widget(Line::styled(hint, accent()), Rect::new(0, h - 1, w, 1));
    }
}
