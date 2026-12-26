use std::fmt::Write;
use unicode_width::UnicodeWidthStr;

pub fn draw(input: &str) -> Option<String> {
    let source = input.trim();
    if source.len() > 32_768 || source.lines().count() > 500 {
        return None;
    }
    let first = source
        .lines()
        .find(|line| !line.trim().starts_with("%%") && !line.trim().is_empty())?
        .trim();
    let kind = first.split_whitespace().next()?;
    let render = |s: &str| {
        mermaid_text::render_with_width(s, Some(54))
            .ok()
            .filter(|s| !s.trim().is_empty())
    };
    match kind {
        "sequenceDiagram" => {
            let drawing = render(source)?;
            if drawing.lines().any(|s| s.width() > 52) {
                sequence(source).or(Some(drawing))
            } else {
                Some(drawing)
            }
        }
        "kanban" => board(source),
        "radar-beta" | "radar" => radar(source),
        "xychart" | "xychart-beta" => chart(source),
        s if s.starts_with("C4") => context(source),
        "gitGraph:" => render(&source.replacen("gitGraph:", "gitGraph", 1)),
        "architecture-beta" | "architecture" => render(
            &source
                .lines()
                .map(|line| {
                    if let Some((a, b)) = line.split_once(" <-- ") {
                        format!(
                            "{} --> {}",
                            b.trim().rsplit(':').next().unwrap(),
                            a.trim().split(':').next().unwrap()
                        )
                    } else {
                        line.into()
                    }
                })
                .collect::<Vec<_>>()
                .join("\n"),
        ),
        "classDiagram" => render(source).or_else(|| render(&expand_classes(source))),
        "pie" => render(source).or_else(|| {
            let (header, rest) = source.split_once('\n')?;
            render(&format!("{header} {}", rest.trim_start()))
        }),
        "gantt" => schedule(source),
        _ => render(source),
    }
}

fn schedule(src: &str) -> Option<String> {
    use time::{Date, format_description::well_known::Iso8601};
    let numeric = src
        .lines()
        .any(|l| l.split_whitespace().eq(["dateFormat", "X"]));
    let date = |s: &str| {
        if numeric {
            s.parse::<f64>().ok().filter(|v| v.is_finite())
        } else {
            Date::parse(s, &Iso8601::DATE)
                .ok()
                .map(|d| d.to_julian_day() as f64)
        }
    };
    let mut tasks = Vec::new();
    let mut ends = std::collections::HashMap::new();
    let mut section = "";
    let mut title = "";
    let mut previous = None;
    for line in src.lines().map(str::trim).filter(|l| !l.starts_with("%%")) {
        if let Some(t) = line.strip_prefix("title ") {
            title = t;
            continue;
        }
        if let Some(s) = line.strip_prefix("section ") {
            section = s;
            continue;
        }
        let Some((label, fields)) = line.split_once(':') else {
            continue;
        };
        let mut fields = fields
            .split(',')
            .map(str::trim)
            .filter(|s| !matches!(*s, "active" | "done" | "crit" | "milestone"))
            .collect::<Vec<_>>();
        let end = fields.pop()?;
        let start = match fields.last() {
            Some(value) if value.starts_with("after ") => fields
                .pop()?
                .split_whitespace()
                .skip(1)
                .map(|key| ends.get(key).copied())
                .collect::<Option<Vec<f64>>>()?
                .into_iter()
                .reduce(f64::max)?,
            Some(value) if date(value).is_some() => date(fields.pop()?)?,
            _ => previous?,
        };
        let stop = if let Some(d) = date(end) {
            d
        } else {
            let i = end.find(|c: char| c.is_alphabetic())?;
            let units = match &end[i..] {
                "w" => 7.,
                "d" => 1.,
                "h" | "hr" => 1. / 24.,
                "m" => 1. / 1440.,
                "s" => 1. / 86400.,
                _ => return None,
            };
            start + end[..i].parse::<f64>().ok()? * units
        };
        if !stop.is_finite() || stop < start {
            return None;
        }
        if let Some(id) = fields.pop() {
            ends.insert(id, stop);
        }
        previous = Some(stop);
        tasks.push((section, label.trim(), start, stop));
    }
    let from = tasks.iter().map(|t| t.2).reduce(f64::min)?;
    let to = tasks.iter().map(|t| t.3).reduce(f64::max)?;
    let mut out = title.to_owned();
    if !numeric {
        write!(
            out,
            "\n{}  →  {}",
            Date::from_julian_day(from as i32).ok()?,
            Date::from_julian_day(to.ceil() as i32).ok()?
        )
        .ok()?;
    }
    let mut group = "";
    for (section, label, a, b) in tasks {
        if section != group {
            group = section;
            write!(out, "\n{group}").ok()?;
        }
        let start = scale(a - from, to - from, 28);
        let len = scale(b - from, to - from, 28).saturating_sub(start).max(1);
        let duration = if numeric {
            format!("{}", b - a)
        } else if (b - a).fract() == 0. {
            format!("{}d", b - a)
        } else {
            format!("{:.0}h", (b - a) * 24.)
        };
        write!(
            out,
            "\n{label:18} │{}{} {duration}",
            " ".repeat(start),
            "█".repeat(len)
        )
        .ok()?;
    }
    Some(out.trim().into())
}

fn sequence(src: &str) -> Option<String> {
    let d = mermaid_text::parser::sequence::parse(src).ok()?;
    if d.participants.is_empty() || d.messages.is_empty() {
        return None;
    }
    let width = d
        .participants
        .iter()
        .map(|p| p.label.width() + 4)
        .max()?
        .max(16);
    let mut out = String::new();
    for p in &d.participants {
        let side = (width - p.label.width()) / 2;
        write!(
            out,
            "{}{}{}",
            " ".repeat(side),
            p.label,
            " ".repeat(width - side - p.label.width())
        )
        .ok()?;
    }
    out.push('\n');
    let column = |id: &str| d.participant_index(id).map(|n| n * width + width / 2);
    let lifelines = || {
        let mut s = vec![' '; d.participants.len() * width];
        for i in 0..d.participants.len() {
            s[i * width + width / 2] = '┆';
        }
        s
    };
    writeln!(out, "{}", lifelines().iter().collect::<String>()).ok()?;
    for (i, msg) in d.messages.iter().enumerate() {
        for block in &d.blocks {
            for branch in &block.branches {
                if branch.start_message == i {
                    writeln!(out, "╭─ {:?}  {}", block.kind, branch.label).ok()?;
                }
            }
        }
        let (a, b) = (column(&msg.from)?, column(&msg.to)?);
        let mut row = lifelines();
        let lo = a.min(b);
        let hi = a.max(b);
        let start = (lo + hi).saturating_sub(msg.text.width()) / 2;
        writeln!(out, "{}{}", " ".repeat(start), msg.text).ok()?;
        if a == b {
            row[a] = '↺'
        } else {
            row[lo + 1..hi].fill(if msg.style.is_dashed() { '┄' } else { '─' });
            row[a] = if a < b { '├' } else { '┤' };
            row[b] = if !msg.style.has_arrow() {
                '┤'
            } else if a < b {
                '▸'
            } else {
                '◂'
            };
        }
        writeln!(out, "{}", row.iter().collect::<String>()).ok()?;
        for note in d.notes.iter().filter(|n| n.after_message == i + 1) {
            writeln!(out, "  ◇ {}", note.text).ok()?
        }
        for _ in d.blocks.iter().filter(|b| b.end_message == i) {
            writeln!(out, "╰────────────────────").ok()?
        }
    }
    Some(out)
}
fn scale(value: f64, max: f64, width: usize) -> usize {
    ((value / max).clamp(0., 1.) * width as f64).round() as usize
}
fn values(line: &str, left: char, right: char) -> Option<Vec<f64>> {
    line.split_once(left)?
        .1
        .split_once(right)?
        .0
        .split(',')
        .map(|s| s.trim().parse::<f64>().ok().filter(|v| v.is_finite()))
        .collect()
}
fn label(s: &str) -> &str {
    s.split_once('[')
        .and_then(|(_, v)| v.split_once(']'))
        .map_or(s, |(v, _)| v)
        .trim_matches('"')
}
fn chart(source: &str) -> Option<String> {
    let mut out = String::new();
    let mut labels = Vec::new();
    for line in source.lines().map(str::trim) {
        if let Some(t) = line.strip_prefix("title ") {
            writeln!(out, "{}", t.trim_matches('"')).ok()?
        }
        if line.starts_with("x-axis") && line.contains('[') {
            labels = label(line).split(',').map(str::trim).collect()
        }
        if line.starts_with("bar") || line.starts_with("line") {
            let series = values(line, '[', ']')?;
            let max = series.iter().map(|x| x.abs()).fold(0., f64::max);
            if line.starts_with("line") {
                out.push_str("Trend  ");
                for v in &series {
                    out.push(['▁', '▂', '▃', '▄', '▅', '▆', '▇', '█'][scale(*v, max, 7)])
                }
                out.push('\n')
            }
            for (i, v) in series.iter().enumerate() {
                let name = labels.get(i).copied().unwrap_or("");
                writeln!(
                    out,
                    "{name:12} │{} {v}",
                    "█".repeat(scale(v.abs(), max, 26))
                )
                .ok()?
            }
        }
    }
    if out.contains('│') {
        Some(out)
    } else {
        mermaid_text::render(source).ok()
    }
}

fn board(src: &str) -> Option<String> {
    let mut out = String::new();
    let mut base = None;
    for line in src.lines().skip(1).filter(|l| !l.trim().is_empty()) {
        let depth = line.len() - line.trim_start().len();
        let (text, metadata) = line.trim().split_once("@{").unwrap_or((line.trim(), ""));
        let text = text.trim();
        let title = label(text);
        if depth <= *base.get_or_insert(depth) {
            writeln!(
                out,
                "╭─ {title} {}",
                "─".repeat(34usize.saturating_sub(title.width()))
            )
            .ok()?
        } else {
            write!(out, "│  □ {title}").ok()?;
            for field in metadata.trim_end_matches('}').split(',') {
                if let Some((key, value)) = field.split_once(':') {
                    let value = value.trim().trim_matches(['\'', '"']);
                    let prefix = match key.trim() {
                        "assigned" => "@",
                        "ticket" => "#",
                        _ => "",
                    };
                    write!(out, "  · {prefix}{value}").ok()?;
                }
            }
            out.push('\n')
        }
    }
    (!out.is_empty()).then_some(out)
}

fn context(src: &str) -> Option<String> {
    let mut graph = String::from("flowchart TD\n");
    let mut has_nodes = false;
    let mut title = "";
    for line in src.lines().map(str::trim) {
        if let Some(t) = line.strip_prefix("title ") {
            title = t
        }
        let Some((kind, fields)) = line.split_once('(') else {
            continue;
        };
        let mut args = fields
            .trim_end_matches([')', ' ', '{'])
            .split(',')
            .map(|s| s.trim().trim_matches('"'));
        let a = args.next()?;
        let b = args.next()?;
        if kind.starts_with("Rel") || kind.starts_with("BiRel") {
            let arrow = if kind.starts_with("BiRel") {
                "<-->"
            } else {
                "-->"
            };
            writeln!(graph, "{a} {arrow}|{}| {b}", args.next().unwrap_or("")).ok()?;
        } else if ["Person", "System", "Component", "Container"]
            .iter()
            .any(|s| kind.starts_with(s))
            && !kind.contains("Boundary")
        {
            has_nodes = true;
            writeln!(graph, "{a}[{b}]").ok()?;
        }
    }
    if !has_nodes {
        return None;
    }
    let drawing = mermaid_text::render(&graph).ok()?;
    Some(format!("{title}\n{drawing}"))
}

// Each series gets a small polar plot and an exact value legend.
fn radar(src: &str) -> Option<String> {
    let mut axes = vec![];
    let mut series = vec![];
    let mut out = String::new();
    let mut max = 0.;
    for line in src.lines().map(str::trim) {
        if let Some(t) = line.strip_prefix("title ") {
            writeln!(out, "{t}").ok()?
        }
        if let Some(a) = line.strip_prefix("axis ") {
            axes.extend(a.split(',').map(|s| label(s.trim())))
        }
        if let Some(c) = line.strip_prefix("curve ") {
            let vals = values(c, '{', '}')?;
            max = vals.iter().copied().fold(max, f64::max);
            series.push((label(c.split_once('{')?.0), vals));
        }
    }
    if axes.len() < 3 || series.is_empty() || max <= 0. {
        return None;
    }
    for (name, vals) in series {
        if vals.len() != axes.len() {
            return None;
        }
        let mut grid = [[' '; 29]; 15];
        let point = |i: usize, r: f64| {
            let angle = std::f64::consts::TAU * i as f64 / axes.len() as f64;
            (14. + 13. * r * angle.sin(), 7. - 6.5 * r * angle.cos())
        };
        for i in 0..axes.len() {
            for j in 0..=13 {
                let (x, y) = point(i, j as f64 / 13.);
                grid[y.round() as usize][x.round() as usize] = '·';
            }
        }
        for i in 0..axes.len() {
            let (x, y) = point(i, (vals[i] / max).clamp(0., 1.));
            let (u, v) = point(i + 1, (vals[(i + 1) % vals.len()] / max).clamp(0., 1.));
            for j in 0..=40 {
                let t = j as f64 / 40.;
                grid[(y + (v - y) * t).round() as usize][(x + (u - x) * t).round() as usize] = '•';
            }
        }
        writeln!(out, "{name}").ok()?;
        for (i, row) in grid.iter().enumerate() {
            write!(out, "{}", row.iter().collect::<String>()).ok()?;
            if i >= 1 && i <= axes.len() {
                write!(out, "  {}  {}", axes[i - 1], vals[i - 1]).ok()?
            }
            out.push('\n');
        }
    }
    Some(out)
}

// Mermaid also permits members and stereotypes outside the declaration.
fn expand_classes(source: &str) -> String {
    let mut groups = std::collections::BTreeMap::<&str, Vec<String>>::new();
    let mut graph = String::new();
    let mut inside = false;
    for line in source.lines().map(str::trim) {
        if !inside {
            if let Some((tag, name)) = line.strip_prefix("<<").and_then(|s| s.split_once(">> ")) {
                groups.entry(name).or_default().push(format!("<<{tag}>>"));
                continue;
            }
            if let Some((name, body)) = line.split_once(':')
                && !name.trim().contains(char::is_whitespace)
            {
                groups
                    .entry(name.trim())
                    .or_default()
                    .push(body.trim().to_owned());
                continue;
            }
        }
        if line.ends_with('{') {
            inside = true
        }
        if line == "}" {
            inside = false
        }
        writeln!(graph, "{line}").unwrap();
    }
    for (name, fields) in groups {
        writeln!(graph, "class {name} {{\n{}\n}}", fields.join("\n")).unwrap();
    }
    graph
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn terminal_charts() {
        for (src, label) in [
            ("flowchart LR\nA[Start] --> B[Stop]", "▸"),
            ("sequenceDiagram\nAlice->>Bob: Hello", "Hello"),
            ("pie\n title Results\n \"Yes\" : 2\n \"No\" : 1", "66.7%"),
            ("classDiagram\n<<Interface>> Animal\nAnimal : eat()", "eat"),
            ("gantt\n Write :a1, 2024-01-01,2024-01-03", "2d"),
            ("gitGraph:\n commit", "c0"),
            (
                "architecture-beta\n service a(server)[API]\n service b(database)[DB]\n a:L <-- R:b",
                "API",
            ),
            (
                "C4Context\nPerson(a, \"Reader\")\nSystem(b, \"Server\")\nRel(a,b,\"reads\")",
                "Reader",
            ),
            ("kanban\n  todo[To do]\n    A[Write tests]", "□ Write tests"),
            ("xychart-beta\n x-axis \"Month\" [Jan,Feb]\n bar [1,2]", "█"),
            ("radar-beta\n axis A, B, C\n curve Test{1,2,3}", "•"),
        ] {
            assert!(draw(src).is_some_and(|s| s.contains(label)), "{src}");
        }
        assert!(draw("broken diagram").is_none());
    }
}
