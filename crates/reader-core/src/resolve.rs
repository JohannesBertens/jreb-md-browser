use crate::Catalog;
use percent_encoding::{NON_ALPHANUMERIC, percent_decode_str, utf8_percent_encode};
use std::collections::HashMap;
use unicode_categories::UnicodeCategories;
use unicode_normalization::UnicodeNormalization;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Destination {
    Local { file: String, fragment: String },
    Asset(String),
    External(String),
    Choices(Vec<String>, String),
    Missing,
}
pub fn encode(s: &str) -> String {
    const PATH: &percent_encoding::AsciiSet = &NON_ALPHANUMERIC
        .remove(b'-')
        .remove(b'.')
        .remove(b'_')
        .remove(b'~')
        .remove(b'/');
    utf8_percent_encode(s, PATH).to_string()
}
pub fn decode(s: &str) -> Option<String> {
    percent_decode_str(s)
        .decode_utf8()
        .ok()
        .map(|x| x.into_owned())
}
pub fn slug(s: &str) -> String {
    s.trim()
        .to_lowercase()
        .chars()
        .filter(|c| c.is_alphanumeric() || c.is_mark() || matches!(c, '-' | '_' | ' '))
        .map(|c| if c == ' ' { '-' } else { c })
        .collect()
}
pub fn is_note(path: &str) -> bool {
    matches!(extension(path).as_str(), "md" | "markdown" | "mdown")
}
fn extension(path: &str) -> String {
    path.rsplit_once('.')
        .map(|(_, x)| x.to_ascii_lowercase())
        .unwrap_or_default()
}
pub fn media(path: &str) -> Option<&'static str> {
    Some(match extension(path).as_str() {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "avif" => "image/avif",
        "svg" => "image/svg+xml",
        "bmp" => "image/bmp",
        "ico" => "image/x-icon",
        _ => return None,
    })
}
pub(crate) fn valid(part: &str) -> bool {
    !part.is_empty()
        && !part.starts_with('.')
        && !part.contains(['\\', '\0'])
        && part != "node_modules"
        && (!cfg!(windows) || !part.contains(':'))
}
pub fn basename(path: &str) -> &str {
    path.rsplit('/').next().unwrap_or(path)
}
fn stem(path: &str) -> &str {
    if is_note(path) {
        path.rsplit_once('.').unwrap().0
    } else {
        path
    }
}
fn fold(s: &str) -> String {
    s.nfc().collect::<String>().to_lowercase()
}
#[derive(Default, Debug)]
pub(crate) struct Names(HashMap<String, Vec<String>>);
impl Names {
    pub fn add(&mut self, path: &str) {
        let mut keys = vec![path, stem(path), basename(path), stem(basename(path))];
        keys.sort();
        keys.dedup();
        for key in keys {
            self.0.entry(fold(key)).or_default().push(path.into())
        }
    }
}
fn normalize(base: &str, name: &str) -> Option<String> {
    let mut path: Vec<_> = base.split('/').filter(|s| !s.is_empty()).collect();
    for part in name.split('/') {
        match part {
            "" | "." => (),
            ".." => {
                path.pop()?;
            }
            _ if valid(part) => path.push(part),
            _ => return None,
        }
    }
    Some(path.join("/"))
}
impl Catalog {
    pub fn find(&self, query: &str) -> Vec<String> {
        let q = fold(query);
        let mut buckets: [Vec<String>; 3] = Default::default();
        for file in &self.files {
            let name = fold(basename(file));
            let rank = if name == q || stem(&name) == q {
                0
            } else if name.starts_with(&q) {
                1
            } else if fold(file).contains(&q) {
                2
            } else {
                continue;
            };
            buckets[rank].push(file.clone());
        }
        buckets.into_iter().flatten().collect()
    }
    pub fn resolve(&self, from: &str, raw: &str, wiki: bool, image: bool) -> Destination {
        use Destination::*;
        if !wiki {
            let lower = raw.to_ascii_lowercase();
            if lower.starts_with("https://")
                || lower.starts_with("http://")
                || (!image && lower.starts_with("mailto:"))
                || lower.starts_with("//")
            {
                return External(raw.into());
            }
        }
        let split = raw
            .match_indices('#')
            .find(|(i, _)| !wiki || !raw[..*i].ends_with('\\'))
            .map(|(i, _)| i);
        let (name, heading) = split.map_or((raw, ""), |i| (&raw[..i], &raw[i + 1..]));
        let name = if wiki {
            name.trim().replace("\\#", "#").replace("\\|", "|")
        } else {
            name.split('?').next().unwrap_or("").into()
        };
        let Some(name) = decode(&name) else {
            return Missing;
        };
        let fragment = if wiki {
            slug(heading)
        } else {
            decode(heading).unwrap_or_default()
        };
        if name.is_empty() {
            return if image {
                Missing
            } else {
                Local {
                    file: from.into(),
                    fragment,
                }
            };
        }
        let base = if name.starts_with('/') {
            ""
        } else {
            from.rsplit_once('/').map_or("", |x| x.0)
        };
        let Some(rel) = normalize(base, &name) else {
            return Missing;
        };
        let destination = |path: String| {
            if is_note(&path) {
                Local {
                    file: path,
                    fragment: fragment.clone(),
                }
            } else {
                Asset(path)
            }
        };
        if !wiki {
            return if self.contains(&rel) && (!image || media(&rel).is_some()) {
                destination(rel)
            } else {
                Missing
            };
        }
        let mut fallback = None;
        let mut targets = vec![(rel, false)];
        if !name.starts_with('/') {
            if let Some(root) = normalize("", &name) {
                targets.push((root, false))
            }
            if !name.contains('/') {
                targets.push((name, true))
            }
        }
        for (target, short) in targets {
            let key = fold(&target);
            let Some(paths) = self.names.0.get(&key) else {
                continue;
            };
            let mut exact = vec![];
            let mut matches = vec![];
            for path in paths {
                if image == is_note(path) {
                    continue;
                }
                let candidate = if short { basename(path) } else { path };
                if candidate == target || stem(candidate) == target {
                    exact.push(path.clone())
                }
                if fold(candidate) == key || fold(stem(candidate)) == key {
                    matches.push(path.clone())
                }
            }
            if !exact.is_empty() {
                fallback = Some(exact);
                break;
            }
            if fallback.is_none() && !matches.is_empty() {
                fallback = Some(matches)
            }
        }
        match fallback {
            Some(mut paths) if paths.len() == 1 => destination(paths.pop().unwrap()),
            Some(paths) => Choices(paths, fragment),
            None => Missing,
        }
    }
}
