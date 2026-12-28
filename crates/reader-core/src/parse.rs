use crate::{Align, Heading, Kind, Node, Reference, slug};
use html5gum::{Token, Tokenizer};
use pulldown_cmark::{Alignment, CodeBlockKind, Event, LinkType, Options, Parser, Tag};
use std::{collections::HashMap, io, ops::Range};
use yaml_rust2::{
    Yaml, YamlLoader,
    scanner::{Scanner, TokenType},
};

fn property(v: &Yaml) -> String {
    match v {
        Yaml::String(s) | Yaml::Real(s) => s.clone(),
        Yaml::Boolean(b) => b.to_string(),
        Yaml::Integer(x) => x.to_string(),
        Yaml::Array(a) => a.iter().map(property).collect::<Vec<_>>().join(", "),
        Yaml::Hash(m) => m
            .iter()
            .map(|(k, v)| format!("{}: {}", property(k), property(v)))
            .collect::<Vec<_>>()
            .join(", "),
        _ => String::new(),
    }
}
fn properties(raw: &str) -> Option<Kind> {
    let mut depth = 0usize;
    for token in Scanner::new(raw.chars()) {
        use TokenType::*;
        match token.1 {
            Anchor(_) | Alias(_) | Tag(..) | TagDirective(..) => return None,
            BlockMappingStart | BlockSequenceStart | FlowSequenceStart | FlowMappingStart => {
                depth += 1;
                if depth > 40 {
                    return None;
                }
            }
            BlockEnd | FlowSequenceEnd | FlowMappingEnd => depth = depth.saturating_sub(1),
            _ => (),
        }
    }
    let docs = YamlLoader::load_from_str(raw).ok()?;
    if docs.len() != 1 {
        return None;
    }
    let map = docs[0].as_hash()?;
    Some(Kind::Properties(
        map.iter()
            .map(|(key, value)| (property(key), property(value)))
            .collect(),
    ))
}
fn front(source: &str) -> Option<(Node, usize)> {
    let mut lines = source.split_inclusive('\n');
    let first = lines.next()?;
    if first.trim_start_matches('\u{feff}').trim_end() != "---" {
        return None;
    }
    let mut bytes = first.len();
    let mut units = first.encode_utf16().count();
    for line in lines {
        units += line.encode_utf16().count();
        if units > 16384 {
            return None;
        }
        if line.trim_end() == "---" {
            let end = bytes + line.len();
            let raw = &source[first.len()..bytes];
            let kind = properties(raw)
                .or_else(|| raw.contains(':').then(|| Kind::Fence(String::new())))?;
            let mut node = Node::new(kind, 0..end);
            if matches!(node.kind, Kind::Fence(_)) {
                node.children
                    .push(Node::new(Kind::Text(source[..end].into()), 0..end))
            }
            return Some((node, end));
        }
        bytes += line.len()
    }
    None
}

fn start(tag: Tag) -> Kind {
    use Kind::*;
    match tag {
        Tag::Heading { level, .. } => Heading(level as u8, String::new()),
        Tag::Paragraph => Paragraph,
        Tag::BlockQuote(_) => Quote,
        Tag::List(n) => List(n),
        Tag::Item => Item,
        Tag::CodeBlock(k) => Fence(match k {
            CodeBlockKind::Fenced(s) => s.split_whitespace().next().unwrap_or("").into(),
            _ => String::new(),
        }),
        Tag::Emphasis => Italic,
        Tag::Strong => Bold,
        Tag::Strikethrough => Strike,
        Tag::Table(cols) => Table(
            cols.into_iter()
                .map(|a| match a {
                    Alignment::Left => Align::Left,
                    Alignment::Center => Align::Center,
                    Alignment::Right => Align::Right,
                    _ => Align::Default,
                })
                .collect(),
        ),
        Tag::TableHead => Head,
        Tag::TableRow => Row,
        Tag::TableCell => Cell,
        Tag::FootnoteDefinition(s) => Footnote(s.to_string(), None),
        Tag::Link {
            link_type,
            dest_url,
            title,
            ..
        } => Ref(Reference::new(
            if link_type == LinkType::Email {
                format!("mailto:{dest_url}")
            } else {
                dest_url.into_string()
            },
            title.into_string(),
            matches!(link_type, LinkType::WikiLink { .. }),
            false,
        )),
        Tag::Image {
            link_type,
            dest_url,
            title,
            ..
        } => Ref(Reference::new(
            dest_url.into_string(),
            title.into_string(),
            matches!(link_type, LinkType::WikiLink { .. }),
            true,
        )),
        _ => Root,
    }
}
fn callout(n: &mut Node) {
    let Some(p) = n.children.first_mut() else {
        return;
    };
    if !matches!(p.kind, Kind::Paragraph) {
        return;
    }
    let split = p
        .children
        .iter()
        .position(|v| matches!(v.kind, Kind::Break(_)))
        .unwrap_or(p.children.len());
    let line: String = p.children[..split].iter().map(Node::text).collect();
    let Some((kind, rest)) = line.strip_prefix("[!").and_then(|s| s.split_once(']')) else {
        return;
    };
    let kind = kind.to_ascii_lowercase();
    let label = match kind.as_str() {
        "note" => "Note",
        "tip" => "Tip",
        "warning" => "Warning",
        _ => return,
    };
    let (open, title) = match rest.chars().next() {
        Some('+') => (Some(true), &rest[1..]),
        Some('-') => (Some(false), &rest[1..]),
        _ => (None, rest),
    };
    let title = if title.trim().is_empty() {
        label.into()
    } else {
        format!("{label} — {}", title.trim())
    };
    n.kind = Kind::Callout { kind, title, open };
    p.children.drain(..(split + 1).min(p.children.len()));
    if p.children.is_empty() {
        n.children.remove(0);
    }
}

// Only these typed elements can cross the HTML boundary. Never forward raw tags.
struct Builder {
    stack: Vec<Node>,
    html: Vec<(String, usize)>,
    hidden: Option<String>,
    ids: HashMap<String, usize>,
    outline: Vec<Heading>,
    notes: HashMap<String, (usize, usize)>,
}
impl Builder {
    fn add(&mut self, n: Node) {
        self.stack.last_mut().unwrap().children.push(n)
    }
    fn close(&mut self) {
        let mut n = self.stack.pop().unwrap();
        match &n.kind {
            Kind::Quote => callout(&mut n),
            Kind::Code(_) if !n.children.is_empty() => {
                let value = n.children.iter().map(Node::text).collect();
                n.kind = Kind::Code(value);
                n.children.clear();
            }
            Kind::Heading(level, _) => {
                let level = *level;
                let text = n.text();
                let base = slug(&text);
                let mut id = base.clone();
                // Resume counting at the previous suffix, skipping explicit names like setup-1.
                let mut suffix = self.ids.get(&base).copied().unwrap_or_default();
                while self.ids.contains_key(&id) {
                    suffix += 1;
                    id = format!("{base}-{suffix}");
                }
                self.ids.insert(base, suffix);
                self.ids.entry(id.clone()).or_default();
                self.outline.push(Heading {
                    id: id.clone(),
                    level,
                    text,
                    offset: n.span.start,
                });
                n.kind = Kind::Heading(level, id);
            }
            Kind::Ref(link) if link.wiki => {
                let label = n.text();
                let raw = link.raw.replace("\\#", "#").replace("\\|", "|");
                if link.image {
                    if let Kind::Ref(l) = &mut n.kind {
                        l.width = label.parse::<u32>().ok().filter(|x| *x > 0 && *x < 100000)
                    }
                    n.children = vec![Node::new(Kind::Text(raw), n.span.clone())];
                } else if label == link.raw && raw != label {
                    n.children = vec![Node::new(Kind::Text(raw), n.span.clone())]
                }
            }
            _ => (),
        }
        self.add(n)
    }
    fn html(&mut self, text: &str, span: Range<usize>) {
        use Kind::*;
        for token in Tokenizer::new(text).flatten() {
            match token {
                Token::StartTag(t) if self.hidden.is_none() => {
                    let tag = String::from_utf8_lossy(&t.name).into_owned();
                    let attr = |name: &str| {
                        t.attributes
                            .iter()
                            .find(|(k, _)| &k[..] == name.as_bytes())
                            .map(|(_, v)| String::from_utf8_lossy(v).into_owned())
                            .unwrap_or_default()
                    };
                    let kind = match tag.as_str() {
                        "script" | "style" | "template" => {
                            self.hidden = Some(tag);
                            continue;
                        }
                        "pre" => Fence("no-highlight".into()),
                        "code" if !self.stack.iter().any(|n| matches!(n.kind, Fence(_))) => {
                            Code(String::new())
                        }
                        "br" => Break(true),
                        "hr" => Rule,
                        "dl" => Definition,
                        "dd" => Description,
                        "dt" => Term,
                        "em" | "i" => Italic,
                        "b" | "strong" => Bold,
                        "s" | "del" => Strike,
                        "table" => Table(vec![]),
                        "tr" => Row,
                        "td" | "th" => Cell,
                        "p" => Paragraph,
                        "ul" => List(None),
                        "ol" => List(Some(1)),
                        "li" => Item,
                        "a" if !attr("href").is_empty() => {
                            Ref(Reference::new(attr("href"), attr("title"), false, false))
                        }
                        "a" => Anchor(if attr("id").is_empty() {
                            attr("name")
                        } else {
                            attr("id")
                        }),
                        "img" => {
                            let mut r = Reference::new(attr("src"), attr("title"), false, true);
                            r.width = attr("width").parse().ok();
                            let mut img = Node::new(Ref(r), span.clone());
                            img.children
                                .push(Node::new(Text(attr("alt")), span.clone()));
                            self.add(img);
                            continue;
                        }
                        _ => continue,
                    };
                    let leaf = matches!(kind, Rule | Break(_) | Anchor(_)) || t.self_closing;
                    let n = Node::new(kind, span.clone());
                    if leaf {
                        self.add(n)
                    } else if self.stack.len() < 100 {
                        self.stack.push(n);
                        self.html.push((tag, self.stack.len()))
                    }
                }
                Token::EndTag(t) => {
                    let tag = String::from_utf8_lossy(&t.name);
                    if let Some(hidden) = &self.hidden {
                        if hidden == &tag {
                            self.hidden = None
                        }
                    } else if self
                        .html
                        .last()
                        .is_some_and(|(name, depth)| *depth == self.stack.len() && *name == tag)
                    {
                        self.html.pop();
                        self.close();
                    }
                }
                Token::String(s) if self.hidden.is_none() => self.add(Node::new(
                    Text(String::from_utf8_lossy(&s).into_owned()),
                    span.clone(),
                )),
                _ => (),
            }
        }
    }
}

pub(crate) fn parse(source: &str) -> io::Result<(Node, Vec<Heading>)> {
    let mut b = Builder {
        stack: vec![Node::new(Kind::Root, 0..source.len())],
        html: vec![],
        hidden: None,
        outline: vec![],
        ids: HashMap::new(),
        notes: HashMap::new(),
    };
    let offset = if let Some((node, end)) = front(source) {
        b.add(node);
        end
    } else {
        0
    };
    let opts = Options::ENABLE_TABLES
        | Options::ENABLE_FOOTNOTES
        | Options::ENABLE_STRIKETHROUGH
        | Options::ENABLE_TASKLISTS
        | Options::ENABLE_WIKILINKS
        | Options::ENABLE_MATH;
    for (event, range) in Parser::new_ext(&source[offset..], opts).into_offset_iter() {
        let span = range.start + offset..range.end + offset;
        if b.stack.len() > 128 {
            return Err(io::Error::other("Document nesting limit exceeded"));
        }
        let kind = match event {
            Event::Html(s) | Event::InlineHtml(s) => {
                b.html(&s, span);
                continue;
            }
            Event::Start(Tag::HtmlBlock) | Event::End(pulldown_cmark::TagEnd::HtmlBlock) => {
                continue;
            }
            Event::Start(tag) => {
                b.stack.push(Node::new(start(tag), span));
                continue;
            }
            Event::End(_) => {
                while b.html.last().is_some_and(|(_, d)| *d == b.stack.len()) {
                    b.html.pop();
                    b.close()
                }
                if b.stack.len() > 1 {
                    b.close()
                }
                continue;
            }
            _ if b.hidden.is_some() => continue,
            Event::Text(s)
                if (s.contains("://") || s.contains('@'))
                    && !b.stack.iter().any(|n| {
                        matches!(n.kind, Kind::Ref(_) | Kind::Fence(_) | Kind::Code(_))
                    }) =>
            {
                let mut at = 0;
                for link in linkify::LinkFinder::new().links(&s) {
                    let start = link.start();
                    if start > at {
                        b.add(Node::new(
                            Kind::Text(s[at..start].into()),
                            span.start + at..span.start + start,
                        ))
                    }
                    let url = if link.kind() == &linkify::LinkKind::Email {
                        format!("mailto:{}", link.as_str())
                    } else {
                        link.as_str().into()
                    };
                    let r = span.start + start..span.start + link.end();
                    let mut n = Node::new(
                        Kind::Ref(Reference::new(url, String::new(), false, false)),
                        r.clone(),
                    );
                    n.children
                        .push(Node::new(Kind::Text(link.as_str().into()), r));
                    b.add(n);
                    at = link.end()
                }
                if at < s.len() {
                    b.add(Node::new(
                        Kind::Text(s[at..].into()),
                        span.start + at..span.end,
                    ))
                }
                continue;
            }
            Event::Text(s) => Kind::Text(s.into_string()),
            Event::Code(s) => Kind::Code(s.into_string()),
            Event::InlineMath(s) => Kind::Math(false, s.into_string()),
            Event::DisplayMath(s) => Kind::Math(true, s.into_string()),
            Event::SoftBreak => Kind::Break(false),
            Event::HardBreak => Kind::Break(true),
            Event::Rule => Kind::Rule,
            Event::TaskListMarker(checked) => Kind::Task(checked),
            Event::FootnoteReference(label) => {
                let next = b.notes.len() + 1;
                let (number, count) = b.notes.entry(label.to_string()).or_insert((next, 0));
                *count += 1;
                Kind::FootRef(label.into_string(), *number, *count)
            }
        };
        b.add(Node::new(kind, span))
    }
    while b.stack.len() > 1 {
        b.close()
    }
    let mut root = b.stack.pop().unwrap();
    for child in &mut root.children {
        if let Kind::Footnote(id, number) = &mut child.kind {
            *number = b.notes.get(id).map(|entry| entry.0);
        }
    }
    Ok((root, b.outline))
}
