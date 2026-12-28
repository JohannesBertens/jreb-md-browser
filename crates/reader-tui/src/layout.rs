use crate::media::Media;
use ratatui::{
    style::{Color, Modifier, Style, Stylize},
    text::{Line, Span},
};
use reader_core::{Align, Destination, Document, Kind::*, Node};
use std::collections::{HashMap, HashSet};
use unicode_segmentation::UnicodeSegmentation;
use unicode_width::UnicodeWidthStr;

pub fn clean(value: &str) -> String {
    value
        .chars()
        .map(|c| {
            if c.is_control() || matches!(c,'\u{202a}'..='\u{202e}'|'\u{2066}'..='\u{2069}') {
                ' '
            } else {
                c
            }
        })
        .collect()
}
pub fn accent() -> Style {
    if std::env::var_os("NO_COLOR").is_some() {
        Style::default().bold()
    } else {
        Style::default().fg(Color::Rgb(217, 163, 86))
    }
}
#[derive(Clone)]
pub enum Action {
    Go(Destination),
    Toggle(usize),
}
pub struct Row {
    pub source: usize,
    parts: Vec<(Span<'static>, Option<usize>)>,
    width: usize,
    pub code: bool,
}
impl Row {
    pub fn action_at(&self, mut column: usize) -> Option<usize> {
        for (span, action) in &self.parts {
            let width = span.width();
            if column < width {
                return *action;
            }
            column -= width;
        }
        None
    }

    pub fn line(&self, selected: Option<usize>) -> Line<'static> {
        Line::from(
            self.parts
                .iter()
                .map(|(s, i)| {
                    if i.is_some() && *i == selected {
                        s.clone().reversed()
                    } else {
                        s.clone()
                    }
                })
                .collect::<Vec<_>>(),
        )
    }
}
#[derive(Default)]
pub struct Page {
    pub pictures: Vec<crate::graphics::Picture>,
    picture_bytes: usize,
    pub rows: Vec<Row>,
    pub actions: Vec<(usize, Action)>,
    pub anchors: HashMap<String, usize>,
}
impl Page {
    pub fn raw(doc: &Document) -> Self {
        let mut page = Self::default();
        let mut source = 0;
        for line in doc.source.split_inclusive('\n') {
            let text = clean(&line.trim_end_matches(['\r', '\n']).replace('\t', "    "));
            page.rows.push(Row {
                source,
                width: text.width(),
                parts: vec![(Span::raw(text), None)],
                code: true,
            });
            source += line.len();
        }
        for heading in &doc.outline {
            page.anchors.insert(
                heading.id.clone(),
                page.rows
                    .partition_point(|r| r.source <= heading.offset)
                    .saturating_sub(1),
            );
        }
        page
    }

    pub fn render(
        doc: &Document,
        width: usize,
        toggled: &HashSet<usize>,
        media: &Media,
        source_mode: bool,
    ) -> Self {
        let mut b = Builder {
            page: Page::default(),
            width: width.max(4),
            indent: 0,
            toggled,
            media,
            source_mode,
            active: None,
        };
        b.node(&doc.root, Style::default());
        // An action may start on a fresh line after wrapping its first word.
        for (row_index, row) in b.page.rows.iter().enumerate().rev() {
            for (_, id) in &row.parts {
                if let Some(id) = id {
                    b.page.actions[*id].0 = row_index
                }
            }
        }
        b.page
    }
    pub fn pan_limit(&self, top: usize, height: usize, width: usize) -> u16 {
        self.rows
            .iter()
            .skip(top)
            .take(height)
            .filter(|row| row.code)
            .map(|row| row.width.saturating_sub(width))
            .max()
            .unwrap_or_default()
            .min(u16::MAX as usize) as u16
    }
    pub fn source_row(&self, source: usize) -> usize {
        if self.rows.is_empty() || source == 0 {
            return 0;
        }
        let row = self
            .rows
            .iter()
            .rposition(|r| r.source <= source && !r.parts.is_empty())
            .unwrap_or_default();
        let anchor = self.rows[row].source;
        (0..row)
            .rev()
            .take_while(|&i| self.rows[i].source == anchor)
            .last()
            .unwrap_or(row)
    }
}
struct Builder<'a> {
    page: Page,
    width: usize,
    indent: usize,
    toggled: &'a HashSet<usize>,
    media: &'a Media,
    source_mode: bool,
    active: Option<usize>,
}
impl Builder<'_> {
    fn row(&mut self, source: usize) {
        self.page.rows.push(Row {
            source,
            parts: vec![],
            width: 0,
            code: false,
        })
    }
    fn boundary(&mut self, pos: usize) {
        if self.page.rows.last().is_none_or(|r| r.width > 0) {
            self.row(pos)
        }
    }
    fn block(&mut self, pos: usize) {
        self.boundary(pos);
        if self.page.rows.len() > 1 && self.page.rows[self.page.rows.len() - 2].width > 0 {
            self.row(pos)
        }
    }
    fn anchor(&mut self, id: &str) {
        self.page
            .anchors
            .insert(id.to_owned(), self.page.rows.len().saturating_sub(1));
    }
    fn push(&mut self, text: &str, style: Style, pos: usize) {
        if text.is_empty() {
            return;
        }
        if self.page.rows.is_empty() {
            self.row(pos)
        }
        let row = self.page.rows.last_mut().unwrap();
        if row.width == 0 {
            row.source = pos;
            if self.indent > 0 {
                row.parts.push((Span::raw(" ".repeat(self.indent)), None));
                row.width = self.indent
            }
        }
        row.parts
            .push((Span::styled(text.to_owned(), style), self.active));
        row.width += text.width()
    }
    // Highlight common tokens without evaluating a user-supplied grammar.
    fn code_line(&mut self, lang: &str, line: &str, style: Style, offset: usize) {
        self.push("│ ", accent(), offset);
        let line = clean(&line.replace('\t', "    "));
        if lang.is_empty() || line.len() > 4096 || std::env::var_os("NO_COLOR").is_some() {
            self.push(&line, style, offset);
            return;
        }
        let mut start = 0;
        for (i, word) in line.split_word_bound_indices() {
            let paint = match word {
                "let" | "var" | "const" | "fn" | "def" | "function" | "pub" | "use" | "import"
                | "from" | "return" | "class" | "struct" | "if" | "else" | "while" | "for"
                | "in" | "match" | "async" | "await" | "flowchart" | "sequenceDiagram"
                | "graph" | "end" => accent().bold(),
                "true" | "false" | "null" | "None" => style.fg(Color::LightCyan),
                s if s.as_bytes()[0].is_ascii_digit() => style.fg(Color::LightGreen),
                _ => continue,
            };
            self.push(&line[start..i], style, offset);
            self.push(word, paint, offset);
            start = i + word.len()
        }
        self.push(&line[start..], style, offset)
    }
    fn words(&mut self, text: &str, style: Style, pos: usize) {
        let text = clean(text);
        // Keep punctuation attached to its word unless the whole word exceeds a line.
        let mut chars = text.char_indices().peekable();
        while let Some((start, ch)) = chars.next() {
            while chars
                .peek()
                .is_some_and(|(_, next)| next.is_whitespace() == ch.is_whitespace())
            {
                chars.next();
            }
            let end = chars.peek().map_or(text.len(), |(i, _)| *i);
            let word = &text[start..end];
            let mut width = self.page.rows.last().map_or(0, |r| r.width);
            if width + word.width() > self.width && width > self.indent {
                // A period or comma may be a separate node after a styled word.
                let carry = if matches!(
                    ch,
                    '.' | ',' | '!' | '?' | ';' | ':' | ')' | ']' | '。' | '，'
                ) && let Some(row) = self.page.rows.last_mut()
                    && let Some((span, _)) = row.parts.last()
                    && !span.content.contains(char::is_whitespace)
                    && span.width() + word.width() + self.indent <= self.width
                    && row
                        .parts
                        .iter()
                        .rev()
                        .nth(1)
                        .is_some_and(|(s, _)| s.content.ends_with(char::is_whitespace))
                {
                    row.width -= span.width();
                    row.parts.pop()
                } else {
                    None
                };
                if let Some((span, action)) = carry {
                    let source = pos.saturating_sub(span.content.len());
                    self.row(source);
                    let active = self.active;
                    self.active = action;
                    self.push(&span.content, span.style, source);
                    self.active = active;
                    width = self.page.rows.last().unwrap().width;
                } else {
                    self.row(pos + start);
                    width = 0
                }
            }
            if width == 0 && word.trim().is_empty() {
                continue;
            }
            if word.width() + self.indent <= self.width {
                self.push(word, style, pos + start)
            } else {
                let mut from = 0;
                let mut used = width.max(self.indent);
                for (i, g) in word.grapheme_indices(true) {
                    let cells = g.width();
                    if used + cells > self.width && i > from {
                        self.push(&word[from..i], style, pos + start + from);
                        self.row(pos + start + i);
                        from = i;
                        used = self.indent;
                    }
                    used += cells;
                }
                self.push(&word[from..], style, pos + start + from);
            }
        }
    }
    fn action(&mut self, action: Action) {
        self.active = Some(self.page.actions.len());
        self.page
            .actions
            .push((self.page.rows.len().saturating_sub(1), action))
    }
    fn local(&mut self, id: String, label: String, pos: usize) {
        self.action(Action::Go(Destination::Local {
            file: String::new(),
            fragment: id,
        }));
        self.words(&label, accent().underlined(), pos);
        self.active = None
    }
    fn picture(&mut self, image: &image::RgbaImage, requested: Option<u32>, p: usize) {
        let available = self.width - self.indent;
        if let Some(picker) = &self.media.picker {
            let Some(mut picture) = crate::graphics::Picture::new(
                picker,
                image,
                requested,
                available,
                &mut self.page.picture_bytes,
            ) else {
                return;
            };
            self.block(p);
            picture.row = self.page.rows.len() - 1;
            picture.column = self.indent as u16;
            for _ in 0..picture.height() {
                self.push(" ", Style::default(), p);
                self.row(p);
            }
            self.page.pictures.push(picture);
            return;
        }
        let max_width = available.min(60) as u32;
        let width = requested.map_or(max_width, |v| v.div_ceil(8).clamp(1, max_width));
        let (w, h) = image.dimensions();
        let scale = (width as f64 / w as f64).min(36. / h as f64);
        let width = (w as f64 * scale).round().max(1.) as u32;
        let height = (h as f64 * scale).round().max(1.) as u32;
        let pixels =
            image::imageops::resize(image, width, height, image::imageops::FilterType::Triangle);
        let mono = std::env::var_os("NO_COLOR").is_some();
        let color = |[r, g, b, a]: [u8; 4]| {
            if a < 64 {
                Color::Reset
            } else {
                Color::Rgb(r, g, b)
            }
        };
        self.block(p);
        for y in (0..height).step_by(2) {
            for x in 0..width {
                let top = pixels.get_pixel(x, y).0;
                let bottom = pixels.get_pixel(x, (y + 1).min(height - 1)).0;
                if mono {
                    let [r, g, b, a] = top;
                    let shade = if a < 64 {
                        " "
                    } else {
                        ["█", "▓", "▒", "░", "·"][(r as usize + g as usize + b as usize) * 5 / 768]
                    };
                    self.push(shade, Style::default(), p)
                } else {
                    let (glyph, style) = match (color(top), color(bottom)) {
                        (Color::Reset, Color::Reset) => (" ", Style::default()),
                        (Color::Reset, b) => ("▄", Style::default().fg(b)),
                        (a, b) => ("▀", Style::default().fg(a).bg(b)),
                    };
                    self.push(glyph, style, p);
                }
            }
            self.row(p)
        }
    }
    fn drawing(&mut self, text: &str, p: usize) {
        self.block(p);
        for line in text.trim_end().lines() {
            let line = clean(line.trim_end());
            let mut start = 0;
            let mut ink = false;
            for (i, c) in line.char_indices() {
                let stroke = matches!(
                    c,
                    '─'..='▿' | '◂' | '←' | '→' | '↑' | '↓' | '•' | '◆' | '●' | '◀'
                );
                if ink != stroke {
                    self.push(
                        &line[start..i],
                        if ink { accent() } else { Style::default() },
                        p,
                    );
                    start = i;
                    ink = stroke;
                }
            }
            self.push(
                &line[start..],
                if ink { accent() } else { Style::default() },
                p,
            );
            self.page.rows.last_mut().unwrap().code = true;
            self.row(p)
        }
    }
    fn table(&mut self, n: &Node, align: &[Align]) {
        self.block(n.span.start);
        let rows: Vec<_> = n
            .children
            .iter()
            .filter(|r| matches!(r.kind, Head | Row))
            .collect();
        let labels: Vec<_> = rows
            .first()
            .map(|r| r.children.iter().map(Node::text).collect())
            .unwrap_or_default();
        let mut widths = vec![0; labels.len()];
        for row in &rows {
            for (w, cell) in widths.iter_mut().zip(&row.children) {
                *w = (*w).max(cell.text().width())
            }
        }
        let has_block = |row: &Node| {
            row.children
                .iter()
                .any(|c| c.children.iter().any(|n| matches!(n.kind, Fence(_))))
        };
        let complex = rows.iter().any(|row| has_block(row));
        let stacked =
            complex || widths.iter().sum::<usize>() + 3 * widths.len() + self.indent > self.width;
        for (i, row) in rows.iter().enumerate() {
            let head = matches!(row.kind, Head) || (complex && i == 0 && !has_block(row));
            if stacked && head {
                continue;
            }
            self.boundary(row.span.start);
            for (i, cell) in row.children.iter().enumerate() {
                if stacked {
                    self.boundary(cell.span.start);
                    if !complex && let Some(label) = labels.get(i) {
                        self.words(&format!("{label}: "), accent(), cell.span.start)
                    }
                } else if i != 0 {
                    self.push(" │ ", accent(), cell.span.start)
                }
                let pad = widths
                    .get(i)
                    .copied()
                    .unwrap_or_default()
                    .saturating_sub(cell.text().width());
                let left = match align.get(i) {
                    Some(Align::Center) => pad / 2,
                    Some(Align::Right) => pad,
                    _ => 0,
                };
                if !stacked {
                    self.push(&" ".repeat(left), Style::default(), cell.span.start)
                }
                self.children(
                    cell,
                    if head {
                        accent().bold()
                    } else {
                        Style::default()
                    },
                );
                if !stacked {
                    self.push(&" ".repeat(pad - left), Style::default(), cell.span.end)
                }
            }
            if head && !stacked {
                self.row(row.span.end);
                self.push(
                    &widths
                        .iter()
                        .map(|w| "─".repeat(*w))
                        .collect::<Vec<_>>()
                        .join("─┼─"),
                    accent(),
                    row.span.end,
                );
            }
            if stacked {
                self.block(row.span.end)
            }
        }
        self.boundary(n.span.end)
    }
    fn children(&mut self, n: &Node, s: Style) {
        for child in &n.children {
            self.node(child, s)
        }
    }
    fn node(&mut self, n: &Node, style: Style) {
        let p = n.span.start;
        match &n.kind {
            Root | Description | Head | Row | Cell | Item => self.children(n, style),
            Text(text) => self.words(text, style, p),
            // No formula drawing: the TeX as the source wrote it.
            Math(..) => {
                let text = n.text();
                self.words(&text, style, p)
            }
            Break(false) => self.words(" ", style, p),
            Break(true) => self.row(p),
            Heading(level, id) => {
                self.block(p);
                self.anchor(id);
                let heading = match level {
                    1 => accent().bold(),
                    2 => style.bold(),
                    3 => accent().bold(),
                    4 => style.bold().italic(),
                    5 => accent().italic(),
                    _ => style.italic().underlined(),
                };
                let first = self.page.rows.len() - 1;
                self.children(n, heading);
                self.page.rows[first].source = p;
                self.boundary(n.span.end);
                if *level <= 2 {
                    let length = n.text().width().min(self.width - self.indent);
                    self.push(
                        &if *level == 1 {
                            "═".repeat(length)
                        } else {
                            "─".repeat(length)
                        },
                        accent(),
                        n.span.end,
                    );
                    self.row(n.span.end)
                }
            }
            Paragraph | Term => {
                if self.indent == 0 {
                    self.block(p)
                } else {
                    self.boundary(p)
                }
                self.children(
                    n,
                    if matches!(n.kind, Term) {
                        style.bold()
                    } else {
                        style
                    },
                );
                self.boundary(n.span.end)
            }
            Definition | Quote => {
                self.block(p);
                let old = self.indent;
                self.indent = (old + 2).min(self.width / 2);
                let first = self.page.rows.len().saturating_sub(1);
                self.children(n, style.italic());
                if matches!(n.kind, Quote) && self.indent == old + 2 {
                    for row in &mut self.page.rows[first..] {
                        if let Some((span, _)) = row.parts.first_mut() {
                            *span = Span::styled(format!("{}│ ", " ".repeat(old)), accent());
                        }
                    }
                }
                self.indent = old;
                self.boundary(n.span.end)
            }
            Bold => self.children(n, style.bold()),
            Italic => self.children(n, style.italic()),
            Strike => self.children(n, style.add_modifier(Modifier::CROSSED_OUT)),
            Code(text) => self.words(
                text,
                if std::env::var_os("NO_COLOR").is_some() {
                    style.reversed()
                } else {
                    style.fg(Color::Rgb(124, 205, 190))
                },
                p,
            ),
            Rule => {
                self.block(p);
                self.push(&"─".repeat(self.width - self.indent), accent(), p);
                self.boundary(n.span.end)
            }
            Task(done) => self.push(if *done { "☑ " } else { "☐ " }, accent(), p),
            List(start) => {
                if self.indent == 0 {
                    self.block(p)
                }
                for (i, item) in n.children.iter().enumerate() {
                    self.boundary(item.span.start);
                    let marker =
                        start.map_or_else(|| "• ".into(), |x| format!("{}. ", x + i as u64));
                    if !item
                        .children
                        .first()
                        .is_some_and(|c| matches!(c.kind, Task(_)))
                    {
                        self.push(&marker, accent(), item.span.start);
                    }
                    let old = self.indent;
                    self.indent = (old + marker.width()).min(self.width / 2);
                    for (j, c) in item.children.iter().enumerate() {
                        if j == 0 && matches!(c.kind, Paragraph) {
                            self.children(c, style)
                        } else {
                            self.node(c, style)
                        }
                    }
                    self.indent = old;
                }
                self.boundary(n.span.end);
            }
            Fence(lang) => {
                if self.media.examples.contains(&p) {
                    return;
                }
                if !self.source_mode
                    && let Some(drawing) = self.media.diagrams.get(&p)
                {
                    self.drawing(drawing, p);
                    return;
                }
                self.block(p);
                if lang.eq_ignore_ascii_case("mermaid") && !self.source_mode {
                    self.words("Diagram unavailable · showing source", accent(), p);
                    self.row(p)
                } else if !lang.is_empty() && lang != "no-highlight" {
                    self.words(lang, accent().bold(), p);
                    self.row(p)
                }
                let mut offset = p;
                for line in n.text().lines() {
                    self.boundary(offset);
                    self.code_line(lang, line, style, offset);
                    self.page.rows.last_mut().unwrap().code = true;
                    offset += line.len() + 1;
                    self.row(offset)
                }
            }
            Table(a) => self.table(n, a),
            Properties(values) => {
                self.block(p);
                self.action(Action::Toggle(p));
                let show = self.toggled.contains(&p);
                self.words(
                    if show {
                        "▾ Properties"
                    } else {
                        "▸ Properties"
                    },
                    accent(),
                    p,
                );
                self.active = None;
                if show {
                    for (k, v) in values {
                        self.row(p);
                        self.words(&format!("{k}: {v}"), style, p)
                    }
                }
                self.boundary(n.span.end)
            }
            Callout { title, open, .. } => {
                self.block(p);
                let show = open.is_none_or(|value| value ^ self.toggled.contains(&p));
                if open.is_some() {
                    self.action(Action::Toggle(p));
                    self.push(if show { "▾ " } else { "▸ " }, accent(), p)
                }
                self.words(title, accent().bold(), p);
                self.active = None;
                if show {
                    let old = self.indent;
                    self.indent = (old + 2).min(self.width / 2);
                    self.children(n, style);
                    self.indent = old
                }
                self.boundary(n.span.end)
            }
            Anchor(id) => {
                self.boundary(p);
                self.anchor(id)
            }
            Footnote(id, number) => {
                self.block(p);
                self.anchor(&format!("footnote-{id}"));
                if let Some(number) = number {
                    self.local(format!("footnote-ref-{id}"), format!("[{number}] ↩"), p);
                } else {
                    self.words(&format!("[{id}] "), accent(), p)
                }
                self.children(n, style)
            }
            FootRef(id, number, _) => {
                self.anchor(&format!("footnote-ref-{id}"));
                self.local(format!("footnote-{id}"), format!("[{number}]"), p)
            }
            Ref(r) => {
                let previous = self.active;
                if matches!(r.dest, Destination::Missing) {
                    self.children(n, style);
                    self.words(&format!(" [missing: {}]", r.raw), accent(), p);
                    return;
                }
                if !r.image || matches!(r.dest, Destination::Choices(..)) {
                    self.action(Action::Go(r.dest.clone()))
                }
                if r.image
                    && let Destination::Asset(file) = &r.dest
                    && let Some(pixels) = self.media.pictures.get(file)
                {
                    self.picture(pixels, r.width, p);
                    let alt = n.text();
                    self.words(if alt.is_empty() { file } else { &alt }, style.italic(), p);
                    self.boundary(n.span.end)
                } else if r.image {
                    self.words(
                        &if n.text().is_empty() || n.text() == r.raw {
                            format!("[Image: {}]", r.raw)
                        } else {
                            format!("[Image: {} · {}]", n.text(), r.raw)
                        },
                        style.italic(),
                        p,
                    )
                } else {
                    self.children(n, style.patch(accent()).underlined())
                }
                if matches!(r.dest, Destination::Choices(..)) {
                    self.words(" [choose]", accent(), p)
                }
                self.active = previous
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use ratatui::{
        buffer::Buffer,
        layout::Rect,
        widgets::{Paragraph, Widget},
    };
    use reader_core::Workspace;
    #[test]
    fn wide_and_stacked_tables() {
        let doc = Workspace::open("../../fixtures")
            .unwrap()
            .read("README.md")
            .unwrap();
        for (width, expected) in [(14, "Action: Find"), (72, "o   │   Outline")] {
            let page = Page::render(&doc, width, &HashSet::new(), &Media::default(), false);
            let mut buf = Buffer::empty(Rect::new(0, 0, width as u16, page.rows.len() as u16));
            Paragraph::new(page.rows.iter().map(|r| r.line(None)).collect::<Vec<_>>())
                .render(buf.area, &mut buf);
            let rows = buf
                .content
                .chunks_exact(width)
                .map(|row| {
                    row.iter()
                        .map(|c| c.symbol())
                        .collect::<String>()
                        .trim_end()
                        .to_owned()
                })
                .collect::<Vec<_>>();
            assert!(rows.iter().any(|r| r == expected), "{rows:?}");
        }
    }
    #[test]
    fn long_token_uses_one_span_per_row() {
        let mut doc = Workspace::open("../../fixtures")
            .unwrap()
            .read("README.md")
            .unwrap();
        let token = "東京".repeat(2500);
        doc.root = Node::new(Text(token.clone()), 0..token.len());
        let page = Page::render(&doc, 80, &HashSet::new(), &Media::default(), false);
        assert_eq!(page.rows.len(), 125);
        assert!(
            page.rows
                .iter()
                .all(|r| r.parts.len() == 1 && r.width == 80)
        );
        assert_eq!(
            page.rows
                .iter()
                .map(|r| r.line(None).to_string())
                .collect::<String>(),
            token
        );
    }
    #[test]
    fn punctuation_stays_with_word() {
        let mut doc = Workspace::open("../../fixtures")
            .unwrap()
            .read("README.md")
            .unwrap();
        doc.root = Node::new(Root, 0..24);
        let mut bold = Node::new(Bold, 4..19);
        bold.children
            .push(Node::new(Text("md-explorer".into()), 6..17));
        doc.root.children = vec![
            Node::new(Text("See ".into()), 0..4),
            bold,
            Node::new(Text(". Next".into()), 19..25),
        ];
        let page = Page::render(&doc, 15, &HashSet::new(), &Media::default(), false);
        assert_eq!(page.rows[1].line(None).to_string().trim(), "md-explorer.");
    }
    #[test]
    fn link_across_styles_and_graphemes() {
        let mut doc = Workspace::open("../../fixtures")
            .unwrap()
            .read("README.md")
            .unwrap();
        let link = &mut doc.root.children[1].children[1];
        assert!(matches!(link.kind, Ref(_)));
        let mut bold = Node::new(Bold, 0..10);
        bold.children
            .push(Node::new(Text("e\u{301}東京👩‍💻".repeat(4)), 0..10));
        link.children.push(bold);
        for width in [9, 40, 90] {
            let page = Page::render(&doc, width, &HashSet::new(), &Media::default(), false);
            let mut selected = String::new();
            for row in &page.rows {
                let mut column = 0;
                for (span, plain) in row.line(Some(0)).spans.iter().zip(row.line(None).spans) {
                    let linked = span.style != plain.style;
                    if linked {
                        assert!(span.style.add_modifier.contains(Modifier::REVERSED));
                        selected.push_str(&span.content);
                    }
                    for _ in 0..span.width() {
                        assert_eq!(row.action_at(column) == Some(0), linked);
                        column += 1;
                    }
                }
                assert_eq!(row.action_at(column), None);
            }
            assert!(selected.ends_with(&"e\u{301}東京👩‍💻".repeat(4)));
            assert!(page.rows.iter().all(|r| r.line(None).width() <= width));
        }
    }
}
