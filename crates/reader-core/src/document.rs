use crate::{Catalog, Destination};
use serde::Serialize;
use std::ops::Range;

#[derive(Clone, Debug)]
pub struct Node {
    pub kind: Kind,
    pub span: Range<usize>,
    pub children: Vec<Node>,
}

#[derive(Clone, Debug)]
pub enum Kind {
    Root,
    Paragraph,
    Heading(u8, String),
    Text(String),
    Break(bool),
    Rule,
    Quote,
    List(Option<u64>),
    Item,
    Task(bool),
    Bold,
    Italic,
    Strike,
    Code(String),
    Fence(String),
    Table(Vec<Align>),
    Head,
    Row,
    Cell,
    Definition,
    Term,
    Description,
    Anchor(String),
    Ref(Reference),
    Footnote(String, Option<usize>),
    FootRef(String, usize, usize),
    Properties(Vec<(String, String)>),
    Callout {
        kind: String,
        title: String,
        open: Option<bool>,
    },
    /// A formula: `display` math stands alone; the text is the TeX between its delimiters.
    Math(bool, String),
}
#[derive(Clone, Copy, Debug)]
pub enum Align {
    Default,
    Left,
    Center,
    Right,
}
#[derive(Clone, Debug, Serialize)]
pub struct Reference {
    pub raw: String,
    pub title: String,
    pub wiki: bool,
    pub image: bool,
    pub width: Option<u32>,
    pub dest: Destination,
}
impl Reference {
    pub fn new(raw: String, title: String, wiki: bool, image: bool) -> Self {
        Self {
            raw,
            title,
            wiki,
            image,
            width: None,
            dest: Destination::Missing,
        }
    }
}
#[derive(Clone, Debug, Serialize)]
pub struct Heading {
    pub id: String,
    pub text: String,
    pub level: u8,
    pub offset: usize,
}
#[derive(Clone, Debug)]
pub struct Document {
    pub source: std::sync::Arc<str>,
    pub file: String,
    pub revision: u64,
    pub root: Node,
    pub outline: Vec<Heading>,
}
impl Node {
    pub fn new(kind: Kind, span: Range<usize>) -> Self {
        Self {
            kind,
            span,
            children: vec![],
        }
    }
    pub fn text(&self) -> String {
        match &self.kind {
            Kind::Text(s) | Kind::Code(s) => s.clone(),
            // Readers that draw no formula show the TeX as the source wrote it.
            Kind::Math(display, tex) if *display => format!("$${tex}$$"),
            Kind::Math(_, tex) => format!("${tex}$"),
            Kind::Break(_) => " ".into(),
            _ => self.children.iter().map(Node::text).collect(),
        }
    }
    pub fn visit(&self, f: &mut impl FnMut(&Node)) {
        f(self);
        for child in &self.children {
            child.visit(f)
        }
    }
    pub(crate) fn resolve(&mut self, catalog: &Catalog, file: &str) {
        if let Kind::Ref(link) = &mut self.kind {
            link.dest = catalog.resolve(file, &link.raw, link.wiki, link.image);
        }
        for child in &mut self.children {
            child.resolve(catalog, file)
        }
    }
}

/// A source byte offset lets readers share a location across different layouts.
#[derive(Clone, Debug, Serialize)]
pub struct ReadingPosition {
    pub file: String,
    pub fragment: String,
    pub offset: Option<usize>,
}
