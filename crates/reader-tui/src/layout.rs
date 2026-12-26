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
    pub rows: Vec<Row>,
    pub actions: Vec<(usize, Action)>,
    pub anchors: HashMap<String, usize>,
}
impl Page {
    pub fn render(doc: &Document, width: usize, toggled: &HashSet<usize>) -> Self {
        let mut b = Builder {
            page: Page::default(),
            width: width.max(4),
            indent: 0,
            toggled,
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
    pub fn source_row(&self, source: usize) -> usize {
        self.rows
            .iter()
            .rposition(|r| r.source <= source && !r.parts.is_empty())
            .unwrap_or_default()
    }
}
struct Builder<'a> {
    page: Page,
    width: usize,
    indent: usize,
    toggled: &'a HashSet<usize>,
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
                for (i, g) in word.grapheme_indices(true) {
                    if self
                        .page
                        .rows
                        .last()
                        .is_some_and(|r| r.width + g.width() > self.width)
                    {
                        self.row(pos + start + i)
                    }
                    self.push(g, style, pos + start + i)
                }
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
    fn table(&mut self, n: &Node, align: &[Align]) {
        self.block(n.span.start);
        let labels: Vec<_> = n
            .children
            .first()
            .map(|r| r.children.iter().map(Node::text).collect())
            .unwrap_or_default();
        let mut widths = vec![0; labels.len()];
        for row in &n.children {
            for (w, cell) in widths.iter_mut().zip(&row.children) {
                *w = (*w).max(cell.text().width())
            }
        }
        let stacked = widths.iter().sum::<usize>() + 3 * widths.len() + self.indent > self.width;
        for row in &n.children {
            let head = matches!(row.kind, Head);
            if stacked && head {
                continue;
            }
            self.boundary(row.span.start);
            for (i, cell) in row.children.iter().enumerate() {
                if stacked {
                    self.boundary(cell.span.start);
                    if let Some(label) = labels.get(i) {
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
            Break(false) => self.words(" ", style, p),
            Break(true) => self.row(p),
            Heading(level, id) => {
                self.block(p);
                self.anchor(id);
                self.push(&format!("{} ", "#".repeat(*level as usize)), accent(), p);
                self.children(n, style.bold());
                self.boundary(n.span.end)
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
                self.children(n, style.italic());
                self.indent = old;
                self.boundary(n.span.end)
            }
            Bold => self.children(n, style.bold()),
            Italic => self.children(n, style.italic()),
            Strike => self.children(n, style.add_modifier(Modifier::CROSSED_OUT)),
            Code(text) => self.words(&format!("`{text}`"), accent(), p),
            Rule => {
                self.block(p);
                self.push(&"─".repeat(self.width - self.indent), accent(), p);
                self.boundary(n.span.end)
            }
            Task(done) => self.push(if *done { "[x] " } else { "[ ] " }, accent(), p),
            List(start) => {
                if self.indent == 0 {
                    self.block(p)
                }
                for (i, item) in n.children.iter().enumerate() {
                    self.boundary(item.span.start);
                    let marker =
                        start.map_or_else(|| "• ".into(), |x| format!("{}. ", x + i as u64));
                    self.push(&marker, accent(), item.span.start);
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
                self.block(p);
                if !lang.is_empty() {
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
            Footnote(id) => {
                self.block(p);
                self.anchor(&format!("footnote-{id}"));
                self.local(format!("footnote-ref-{id}"), format!("[{id}] ↩"), p);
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
                if r.image {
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
        for (width, expected) in [(14, "Action: Find"), (72, "o   │ Outline")] {
            let page = Page::render(&doc, width, &HashSet::new());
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
        let page = Page::render(&doc, 15, &HashSet::new());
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
            let page = Page::render(&doc, width, &HashSet::new());
            let selected = page
                .rows
                .iter()
                .flat_map(|r| r.line(Some(0)).spans)
                .filter(|s| s.style.add_modifier.contains(Modifier::REVERSED))
                .map(|s| s.content.into_owned())
                .collect::<String>();
            assert!(selected.ends_with(&"e\u{301}東京👩‍💻".repeat(4)));
            assert!(page.rows.iter().all(|r| r.line(None).width() <= width));
        }
    }
}
