use crate::layout::{Page, accent, clean};
use crossterm::event::{KeyCode as K, KeyEvent, KeyModifiers as M};
use ratatui::{Frame, layout::Rect, text::Line, widgets::Paragraph};
use ratatui_textarea::{CursorMove, TextArea};
use reader_core::{Draft, Workspace};
use std::{
    io,
    time::{Duration, Instant},
};

pub struct Editor {
    file: String,
    draft: Draft,
    area: TextArea<'static>,
    confirm: bool,
    message: String,
    preview: Option<(Page, usize)>,
    width: usize,
    full: bool,
    due: Option<Instant>,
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
            width: 0,
            full: false,
            due: None,
        })
    }
    fn text(&self) -> String {
        self.area.lines().join("\n")
    }
    pub fn paste(&mut self, text: &str) {
        if self.confirm || self.full {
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
        self.changed();
    }
    fn changed(&mut self) {
        self.due = Some(Instant::now() + Duration::from_millis(130));
    }
    pub fn ready(&self) -> bool {
        self.width > 0 && self.due.is_some_and(|due| Instant::now() >= due)
    }
    fn render(&mut self, ws: &Workspace) {
        self.due = None;
        self.preview = ws.preview(&self.file, &self.text()).ok().map(|doc| {
            (
                Page::render(
                    &doc,
                    self.width,
                    &Default::default(),
                    &Default::default(),
                    true,
                ),
                0,
            )
        });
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
        } else if self.full {
            if matches!(key.code, K::Esc | K::F(2)) {
                self.full = false;
                return false;
            }
            let Some((page, top)) = &mut self.preview else {
                return false;
            };
            match key.code {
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
            self.full = true;
        } else {
            let changed = match key.code {
                K::Char('z') if ctrl => self.area.undo(),
                K::Char('y') if ctrl => self.area.redo(),
                K::Char(c) if c.is_control() => false,
                _ => self.area.input(key),
            };
            if changed {
                self.changed();
            }
        }
        false
    }
    pub fn draw(&mut self, ws: &Workspace, f: &mut Frame) {
        let Rect {
            width: w,
            height: h,
            ..
        } = f.area();
        let split = !self.full && w >= 96;
        let x = if split { w / 2 + 1 } else { 0 };
        let width = if split || self.full { w - x } else { 0 } as usize;
        let resize = self.width != width;
        self.width = width;
        if width > 0 && (resize || self.ready()) {
            self.render(ws);
        }
        let dirty = self
            .area
            .lines()
            .iter()
            .map(String::as_str)
            .ne(self.draft.text.split('\n'));
        let mode = if self.full { "Preview" } else { "Editing" };
        f.render_widget(
            Line::styled(
                format!(
                    " {mode} {}{}",
                    clean(&self.file),
                    if dirty { " *" } else { "" }
                ),
                accent(),
            ),
            Rect::new(0, 0, if split { x - 1 } else { w }, 1),
        );
        if !self.full {
            f.render_widget(
                &self.area,
                Rect::new(0, 1, if split { x - 1 } else { w }, h - 2),
            );
        }
        if split {
            f.render_widget(
                Line::styled(" Preview", accent()),
                Rect::new(x, 0, w - x, 1),
            );
            f.render_widget(
                ratatui::widgets::Block::new().borders(ratatui::widgets::Borders::LEFT),
                Rect::new(x - 1, 0, 1, h - 1),
            );
        }
        if width > 0 {
            let body = Rect::new(x, 1, w - x, h - 2);
            if let Some((page, top)) = &mut self.preview {
                if split || resize {
                    let offset = self
                        .area
                        .lines()
                        .iter()
                        .take(self.area.cursor().0)
                        .map(|s| s.len() + 1)
                        .sum();
                    *top = page
                        .source_row(offset)
                        .saturating_sub(body.height as usize / 2);
                }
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
                f.render_widget("Preview unavailable", body);
            }
        }
        let hint = if self.confirm {
            "Discard changes? y to discard · any other key to stay"
        } else if !self.message.is_empty() {
            &self.message
        } else if self.full {
            " F2 source   ↑↓ scroll   Ctrl+S save"
        } else {
            " Ctrl+S save   Esc cancel   F2 preview   Ctrl+Z undo   Ctrl+Y redo   Ctrl+G copy"
        };
        f.render_widget(Line::styled(hint, accent()), Rect::new(0, h - 1, w, 1));
    }
}
