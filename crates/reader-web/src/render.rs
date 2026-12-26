use reader_core::{Align, Destination, Document, Kind::*, Node, Reference, encode};
use std::fmt::Write;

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
fn table(n: &Node, align: &[Align]) -> String {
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
        s.push_str("<tr>");
        for (i, c) in row.children.iter().enumerate() {
            let a = match align.get(i) {
                Some(Align::Left) => " align=\"left\"",
                Some(Align::Right) => " align=\"right\"",
                Some(Align::Center) => " align=\"center\"",
                _ => "",
            };
            write!(s, "<{tag}{a}>{}</{tag}>", html(c)).unwrap();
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
fn html(n: &Node) -> String {
    let children = || n.children.iter().map(html).collect::<String>();
    let wrap = |tag: &str| format!("<{tag}>{}</{tag}>", children());
    match &n.kind {
        Root | Head | Row | Cell => children(),
        Paragraph => wrap("p"),
        Heading(level, id) => format!("<h{level} id=\"{}\">{}</h{level}>", escape(id), children()),
        Text(s) => escape(s),
        Break(true) => "<br>".into(),
        Break(false) => "\n".into(),
        Rule => "<hr>".into(),
        Quote => wrap("blockquote"),
        List(None) => wrap("ul"),
        List(Some(i)) => format!("<ol start=\"{i}\">{}</ol>", children()),
        Item => wrap("li"),
        Task(checked) => format!(
            "<input type=\"checkbox\" disabled{}> ",
            if *checked { " checked" } else { "" }
        ),
        Bold => wrap("strong"),
        Italic => wrap("em"),
        Strike => wrap("del"),
        Code(s) => format!("<code>{}</code>", escape(s)),
        Fence(lang) => format!(
            "<pre><code class=\"language-{}\">{}</code></pre>",
            if lang.is_empty() {
                "no-highlight".into()
            } else {
                escape(lang)
            },
            children()
        ),
        Table(a) => table(n, a),
        Definition => wrap("dl"),
        Term => wrap("dt"),
        Description => wrap("dd"),
        Anchor(id) => format!("<a name=\"{}\"></a>", escape(id)),
        Ref(r) => link(r, children(), n.text()),
        Footnote(id) => format!(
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
            format!(
                "<details class=\"properties\"><summary>Properties</summary><dl>{fields}</dl></details>"
            )
        }
        Callout { kind, title, open } => {
            if let Some(open) = open {
                format!(
                    "<details class=\"callout {kind}\"{}><summary>{}</summary>{}</details>",
                    if *open { " open" } else { "" },
                    escape(title),
                    children()
                )
            } else {
                format!(
                    "<aside class=\"callout {kind}\"><strong>{}</strong>{}</aside>",
                    escape(title),
                    children()
                )
            }
        }
    }
}
pub fn render(doc: &Document) -> String {
    let mut out = String::new();
    let mut notes = String::new();
    for n in &doc.root.children {
        if matches!(n.kind, Footnote(_)) {
            notes.push_str(&html(n))
        } else {
            out.push_str(&html(n))
        }
    }
    if !notes.is_empty() {
        write!(out,"<section class=\"footnotes\"><h2 id=\"footnote-label\">Footnotes</h2><ol>{notes}</ol></section>").unwrap()
    }
    out
}
