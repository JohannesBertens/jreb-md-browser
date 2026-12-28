//! The document as the HTML the web reader shows: every reference resolved against the catalog, a search hit
//! marked, and the TeX of a formula as text.
use crate::{Align, Destination, Document, Kind::*, Node, Reference, encode};
use std::{fmt::Write, ops::Range};
type Hit = Option<Range<usize>>;

fn marked(s: &str, n: &Node, hit: &Hit) -> String {
    let Some(range) = hit else { return escape(s) };
    if n.span.end <= range.start || range.end <= n.span.start {
        return escape(s);
    }
    let (a, b) = if s.len() == n.span.len() {
        (
            s.floor_char_boundary(range.start.saturating_sub(n.span.start)),
            s.ceil_char_boundary(range.end.min(n.span.end) - n.span.start),
        )
    } else {
        (0, s.len())
    };
    format!(
        "{}<mark>{}</mark>{}",
        escape(&s[..a]),
        escape(&s[a..b]),
        escape(&s[b..])
    )
}

fn escape(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}
fn link(r: &Reference, body: String, alt: String) -> String {
    let title = if r.title.is_empty() {
        String::new()
    } else {
        format!(" title=\"{}\"", escape(&r.title))
    };
    let frag = |s: &str| {
        if s.is_empty() {
            String::new()
        } else {
            format!("#{}", encode(s))
        }
    };
    let url = match &r.dest {
        Destination::Local { file, fragment } => {
            if r.raw.starts_with('#') && !r.wiki {
                frag(fragment)
            } else {
                format!("/{}{}", encode(file), frag(fragment))
            }
        }
        Destination::Asset(file) => format!("/{}", encode(file)),
        Destination::External(href) => escape(href),
        Destination::Choices(paths, fragment) => {
            let choices = paths
                .iter()
                .map(|p| {
                    format!(
                        "<a href=\"/{}{}\">{}</a>",
                        encode(p),
                        frag(fragment),
                        escape(p)
                    )
                })
                .collect::<Vec<_>>()
                .join(" · ");
            return format!(
                "<span class=\"choices\">{body} <small>Choose a path: {choices}</small></span>"
            );
        }
        Destination::Missing => {
            return format!(
                "<span class=\"missing\">{body} <small>(Missing: {})</small></span>",
                escape(&r.raw)
            );
        }
    };
    if r.image {
        let width = r
            .width
            .map(|n| format!(" width=\"{n}\""))
            .unwrap_or_default();
        format!("<img src=\"{url}\" alt=\"{}\"{width}{title}>", escape(&alt))
    } else {
        format!("<a href=\"{url}\"{title}>{body}</a>")
    }
}
fn table(n: &Node, align: &[Align], hit: &Hit) -> String {
    let mut s = String::from("<table>");
    let mut body = false;
    for row in &n.children {
        let head = matches!(row.kind, Head);
        if head {
            s.push_str("<thead>")
        } else if !body {
            body = true;
            s.push_str("<tbody>")
        }
        let tag = if head { "th" } else { "td" };
        write!(s, "<tr data-source=\"{}\">", row.span.start).unwrap();
        for (i, c) in row.children.iter().enumerate() {
            let a = match align.get(i) {
                Some(Align::Left) => " align=\"left\"",
                Some(Align::Right) => " align=\"right\"",
                Some(Align::Center) => " align=\"center\"",
                _ => "",
            };
            write!(s, "<{tag}{a}>{}</{tag}>", html(c, hit)).unwrap();
        }
        s.push_str("</tr>");
        if head {
            s.push_str("</thead>")
        }
    }
    if body {
        s.push_str("</tbody>")
    }
    s.push_str("</table>");
    s
}
fn html(n: &Node, hit: &Hit) -> String {
    let children = || n.children.iter().map(|c| html(c, hit)).collect::<String>();
    let source = n.span.start;
    let wrap = |tag: &str| format!("<{tag}>{}</{tag}>", children());
    let block = |tag: &str| format!("<{tag} data-source=\"{source}\">{}</{tag}>", children());
    match &n.kind {
        Root | Head | Row | Cell => children(),
        Paragraph => block("p"),
        Heading(level, id) => format!(
            "<h{level} data-source=\"{source}\" id=\"{}\">{}</h{level}>",
            escape(id),
            children()
        ),
        Text(s) => marked(s, n, hit),
        Break(true) => "<br>".into(),
        Break(false) => "\n".into(),
        Rule => "<hr>".into(),
        Quote => wrap("blockquote"),
        List(None) => wrap("ul"),
        List(Some(i)) => format!("<ol start=\"{i}\">{}</ol>", children()),
        Item => block("li"),
        Task(checked) => format!(
            "<input type=\"checkbox\" disabled{}> ",
            if *checked { " checked" } else { "" }
        ),
        Bold => wrap("strong"),
        Italic => wrap("em"),
        Strike => wrap("del"),
        Code(s) => format!("<code>{}</code>", marked(s, n, hit)),
        Fence(lang) => format!(
            "<pre data-source=\"{source}\"><code class=\"language-{}\">{}</code></pre>",
            if lang.is_empty() {
                "no-highlight".into()
            } else {
                escape(lang)
            },
            children()
        ),
        // Until the readers draw formulas, the TeX stands there as the source wrote it.
        Math(..) => marked(&n.text(), n, hit),
        Table(a) => table(n, a, hit),
        Definition => wrap("dl"),
        Term => block("dt"),
        Description => wrap("dd"),
        Anchor(id) => format!("<a name=\"{}\"></a>", escape(id)),
        Ref(r) => {
            let body = link(
                r,
                children(),
                if r.image { n.text() } else { String::new() },
            );
            if hit.as_ref().is_some_and(|h| {
                r.image && n.span.contains(&h.start)
                    || h.start == n.span.start && !body.contains("<mark>")
            }) {
                format!("<mark>{body}</mark>")
            } else {
                body
            }
        }
        Footnote(id, _) => format!(
            "<li id=\"footnote-{}\">{} <a href=\"#footnote-ref-{}\" aria-label=\"Back to reference\">↩</a></li>",
            escape(id),
            children(),
            encode(id)
        ),
        FootRef(id, number, count) => {
            let suffix = if *count > 1 {
                format!("-{count}")
            } else {
                String::new()
            };
            format!(
                "<sup><a id=\"footnote-ref-{}{suffix}\" href=\"#footnote-{}\">{number}</a></sup>",
                escape(id),
                encode(id)
            )
        }
        Properties(p) => {
            let fields = p
                .iter()
                .map(|(key, value)| format!("<dt>{}</dt><dd>{}</dd>", escape(key), escape(value)))
                .collect::<String>();
            let title = if hit.as_ref().is_some_and(|h| n.span.contains(&h.start)) {
                "<mark>Properties</mark>"
            } else {
                "Properties"
            };
            format!(
                "<details data-source=\"{source}\" class=\"properties\"><summary>{title}</summary><dl>{fields}</dl></details>"
            )
        }
        Callout { kind, title, open } => {
            let title = if hit.as_ref().is_some_and(|h| h.start == n.span.start) {
                format!("<mark>{}</mark>", escape(title))
            } else {
                escape(title)
            };
            if let Some(open) = open {
                format!(
                    "<details data-source=\"{source}\" class=\"callout {kind}\"{}><summary>{}</summary>{}</details>",
                    if *open { " open" } else { "" },
                    title,
                    children()
                )
            } else {
                format!(
                    "<aside data-source=\"{source}\" class=\"callout {kind}\"><strong>{}</strong>{}</aside>",
                    title,
                    children()
                )
            }
        }
    }
}
pub fn render(doc: &Document, hit: Hit) -> String {
    let mut out = String::new();
    let mut notes = vec![];
    for n in &doc.root.children {
        if let Footnote(_, number) = &n.kind {
            notes.push((number.unwrap_or(usize::MAX), html(n, &hit)))
        } else {
            out.push_str(&html(n, &hit))
        }
    }
    if !notes.is_empty() {
        notes.sort_by_key(|(number, _)| *number);
        let notes: String = notes.into_iter().map(|(_, body)| body).collect();
        write!(out,"<section class=\"footnotes\"><h2 id=\"footnote-label\">Footnotes</h2><ol>{notes}</ol></section>").unwrap()
    }
    out
}
#[cfg(all(test, feature = "native"))]
mod tests {
    use super::*;
    use crate::Workspace;
    use std::fs;

    #[test]
    fn links_and_front_matter() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        for folder in ["a", "b"] {
            fs::create_dir(root.join(folder)).unwrap()
        }
        for file in [
            "a/Note.md",
            "Note.md",
            "b/Note.md",
            "a/Café #1.md",
            "b/lone.md",
            "a/x.png",
        ] {
            fs::write(root.join(file), "").unwrap()
        }
        let ws = Workspace::open(root).unwrap();
        let parse = |s: &str| {
            fs::write(root.join("a/Home.md"), s).unwrap();
            render(&ws.read("a/Home.md").unwrap(), None)
        };
        let html = parse(
            r"[[Note]] [[/Note]] [[lone]] [[b/Note]] [[Café \#1#Go here|Title]] [[Café %231]] ![[x.png|93]] <user@example.com>",
        );
        for expected in [
            r#"href="/a/Note.md""#,
            r#"href="/Note.md""#,
            r#"href="/b/lone.md""#,
            r#"href="/b/Note.md""#,
            r##"Caf%C3%A9%20%231.md#go-here">Title"##,
            r#"Caf%C3%A9%20%231.md""#,
            r#"width="93""#,
            r#"href="mailto:user@example.com""#,
        ] {
            assert!(html.contains(expected), "{expected} in {html}")
        }
        assert!(!parse("\\[[Note]] and `[[Note]]`\n\n```\n[[Note]]\n```").contains("<a "));
        for name in ["../../Note", ".hidden", "node_modules/Note", "link"] {
            assert!(parse(&format!("[[{name}]]")).contains("missing"))
        }
        for source in [
            "---\nnot: [valid\n---",
            "---\njust prose\n---",
            &format!("---\nkey: {}\n---", "x".repeat(17000)),
            "Intro\n\n---\nkey: here\n---",
        ] {
            assert!(!parse(source).contains("properties"))
        }
        assert!(parse("---\nkey: [bad\n---").contains("bad"));
        assert_eq!(parse("---\n\n***\n\n___").matches("<hr>").count(), 3);
        assert!(parse("> [!something] Hi").contains("<blockquote>"));
        let html = parse("First[^b] then[^a] again[^b].\n\n[^a]: alpha\n\n[^b]: beta");
        assert!(html.find("beta").unwrap() < html.find("alpha").unwrap());
        assert!(html.contains("footnote-ref-b-2"));
        let html = parse("Inline $a+b$ and:\n\n$$\n\\int_0^1 x\\,dx\n$$\n\n`$c$` and \\$d");
        assert!(
            html.contains("<p data-source=\"0\">Inline $a+b$ and:</p>"),
            "{html}"
        );
        assert!(
            html.contains("<p data-source=\"19\">$$\n\\int_0^1 x\\,dx\n$$</p>"),
            "{html}"
        );
        assert!(html.contains("<code>$c$</code>"), "{html}");
        assert!(html.contains("$d"), "{html}");
    }
}
