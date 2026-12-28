//! The document tree as the ABI's `tree`: a node is `{ kind, span: [start, end], children }` where `kind` is a
//! string for a childless marker and an object with its fields otherwise. Spans are bytes of the source.
use crate::{Align, Destination, Kind, Node, Reference};
use serde::{Serialize, Serializer, ser::SerializeMap};

impl Serialize for Node {
    fn serialize<S: Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        let mut map = s.serialize_map(Some(3))?;
        if let Kind::Heading(level, id) = &self.kind {
            #[derive(Serialize)]
            struct Heading<'a> {
                kind: &'static str,
                level: u8,
                id: &'a str,
                text: String,
            }
            map.serialize_entry(
                "kind",
                &Heading {
                    kind: "Heading",
                    level: *level,
                    id,
                    text: self.text(),
                },
            )?
        } else {
            map.serialize_entry("kind", &self.kind)?
        }
        map.serialize_entry("span", &(self.span.start, self.span.end))?;
        map.serialize_entry("children", &self.children)?;
        map.end()
    }
}

impl Serialize for Kind {
    fn serialize<S: Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        use Kind::*;
        match self {
            Root | Paragraph | Rule | Quote | Item | Bold | Italic | Strike | Head | Row | Cell
            | Definition | Term | Description => s.serialize_str(match self {
                Root => "Root",
                Paragraph => "Paragraph",
                Rule => "Rule",
                Quote => "Quote",
                Item => "Item",
                Bold => "Bold",
                Italic => "Italic",
                Strike => "Strike",
                Head => "Head",
                Row => "Row",
                Cell => "Cell",
                Definition => "Definition",
                Term => "Term",
                _ => "Description",
            }),
            Heading(level, id) => Fields::Heading { level: *level, id }.serialize(s),
            Text(text) => Fields::Text { text }.serialize(s),
            Break(hard) => Fields::Break { hard: *hard }.serialize(s),
            List(start) => Fields::List { start: *start }.serialize(s),
            Task(checked) => Fields::Task { checked: *checked }.serialize(s),
            Code(text) => Fields::Code { text }.serialize(s),
            Fence(text) => Fields::Fence { text }.serialize(s),
            Table(align) => Fields::Table { align }.serialize(s),
            Anchor(id) => Fields::Anchor { id }.serialize(s),
            Ref(link) => Fields::Ref(link).serialize(s),
            Footnote(id, number) => Fields::Footnote {
                id,
                number: *number,
            }
            .serialize(s),
            FootRef(id, number, count) => Fields::FootRef {
                id,
                number: *number,
                count: *count,
            }
            .serialize(s),
            Properties(entries) => Fields::Properties { entries }.serialize(s),
            Callout { kind, title, open } => Fields::Callout {
                kind,
                title,
                open: *open,
            }
            .serialize(s),
            Math(display, text) => Fields::Math {
                display: *display,
                text,
            }
            .serialize(s),
        }
    }
}

#[derive(Serialize)]
#[serde(tag = "kind", rename_all = "PascalCase")]
enum Fields<'a> {
    Heading {
        level: u8,
        id: &'a str,
    },
    Text {
        text: &'a str,
    },
    Break {
        hard: bool,
    },
    List {
        start: Option<u64>,
    },
    Task {
        checked: bool,
    },
    Code {
        text: &'a str,
    },
    Fence {
        text: &'a str,
    },
    Table {
        align: &'a [Align],
    },
    Anchor {
        id: &'a str,
    },
    Ref(&'a Reference),
    Footnote {
        id: &'a str,
        number: Option<usize>,
    },
    FootRef {
        id: &'a str,
        number: usize,
        count: usize,
    },
    Properties {
        entries: &'a [(String, String)],
    },
    Callout {
        #[serde(rename = "callout")]
        kind: &'a str,
        title: &'a str,
        open: Option<bool>,
    },
    Math {
        display: bool,
        text: &'a str,
    },
}

impl Serialize for Align {
    fn serialize<S: Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        s.serialize_str(match self {
            Align::Default => "default",
            Align::Left => "left",
            Align::Center => "center",
            Align::Right => "right",
        })
    }
}

impl Serialize for Destination {
    fn serialize<S: Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        use Destination::*;
        match self {
            Local { file, fragment } => Place::Local { file, fragment }.serialize(s),
            Asset(path) => Place::Asset { path }.serialize(s),
            External(url) => Place::External { url }.serialize(s),
            Choices(candidates, fragment) => Place::Choices {
                candidates,
                fragment,
            }
            .serialize(s),
            Missing => Place::Missing.serialize(s),
        }
    }
}

#[derive(Serialize)]
#[serde(tag = "kind", rename_all = "PascalCase")]
enum Place<'a> {
    Local {
        file: &'a str,
        fragment: &'a str,
    },
    Asset {
        path: &'a str,
    },
    External {
        url: &'a str,
    },
    Choices {
        candidates: &'a [String],
        fragment: &'a str,
    },
    Missing,
}
