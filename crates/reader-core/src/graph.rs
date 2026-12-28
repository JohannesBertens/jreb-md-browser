//! A revision-scoped link index and a bounded, deterministic view of it.
use crate::{Catalog, Workspace};
use serde::Serialize;
use std::{
    collections::{BTreeMap, HashMap, HashSet},
    io,
};

const IN: u8 = 1;
const OUT: u8 = 2;
const LOCAL: usize = 16;
const LIMIT: usize = 32;

#[derive(Clone, Copy, Default, PartialEq)]
pub enum Scope {
    #[default]
    Both,
    Incoming,
    Outgoing,
    Folder,
}

#[derive(Clone, Default, PartialEq)]
pub struct GraphQuery {
    pub file: String,
    pub scope: Scope,
    pub filter: String,
    pub expanded: Vec<String>,
}

#[derive(Serialize, Clone)]
pub struct GraphNode {
    pub file: String,
    pub display: String,
    pub degree: usize,
    pub expandable: bool,
    pub relation: &'static str,
    pub x: f64,
    pub y: f64,
}
#[derive(Serialize, Clone)]
pub struct Graph {
    pub nodes: Vec<GraphNode>,
    // Each edge points from the document containing the link to its target.
    pub edges: Vec<(usize, usize)>,
    pub visible_edges: usize,
    pub hidden: usize,
    pub skipped: usize,
}

pub(crate) struct Network {
    links: Vec<BTreeMap<usize, u8>>,
    valid: Vec<bool>,
    last: Option<(GraphQuery, Graph)>,
}
impl Network {
    pub(crate) fn new<'a>(
        catalog: &Catalog,
        entries: impl Iterator<Item = (&'a str, impl Iterator<Item = String>)>,
    ) -> Self {
        let ids: HashMap<_, _> = catalog
            .files
            .iter()
            .enumerate()
            .map(|(i, f)| (f.as_str(), i))
            .collect();
        let mut links = vec![BTreeMap::new(); ids.len()];
        let mut valid = vec![false; ids.len()];
        for (file, targets) in entries {
            let from = ids[file];
            valid[from] = true;
            for target in targets {
                if let Some(&to) = ids.get(target.as_str())
                    && from != to
                {
                    *links[from].entry(to).or_default() |= OUT;
                    *links[to].entry(from).or_default() |= IN;
                }
            }
        }
        for row in &mut links {
            row.retain(|&id, _| valid[id]);
        }
        Self {
            links,
            valid,
            last: None,
        }
    }
    fn view(&self, files: &[String], workspace: &str, root: usize, query: &GraphQuery) -> Graph {
        let filter = query.filter.trim().to_lowercase();
        let matches = |i: usize| {
            i != root
                && self.valid[i]
                && (filter.is_empty() || files[i].to_lowercase().contains(&filter))
        };
        let mask = match query.scope {
            Scope::Incoming => IN,
            Scope::Outgoing => OUT,
            _ => IN | OUT,
        };
        let folder = query.scope == Scope::Folder;
        let mut candidates: Vec<usize> = if folder {
            (0..files.len()).filter(|&i| matches(i)).collect()
        } else {
            self.links[root]
                .iter()
                .filter_map(|(&i, &dir)| (dir & mask != 0 && matches(i)).then_some(i))
                .collect()
        };
        // Rank hubs first, keeping catalog order on ties. Search before truncation.
        candidates.sort_by_key(|&i| std::cmp::Reverse(self.links[i].len()));
        let mut seen: HashSet<_> = candidates.iter().copied().collect();
        let mut ids = vec![root];
        ids.extend(
            candidates
                .into_iter()
                .take(if folder { LIMIT } else { LOCAL }),
        );
        if !folder {
            for file in query.expanded.iter().take(LIMIT) {
                let Some(&id) = ids.iter().find(|&&i| &files[i] == file) else {
                    continue;
                };
                for (&i, &dir) in &self.links[id] {
                    if dir & mask != 0 && matches(i) && seen.insert(i) && ids.len() <= LIMIT {
                        ids.push(i)
                    }
                }
            }
        }
        let mut nodes = vec![];
        let mut edges = vec![];
        for (i, &id) in ids.iter().enumerate() {
            for (j, &other) in ids.iter().enumerate() {
                if self.links[id].get(&other).is_some_and(|d| d & OUT != 0) {
                    edges.push((i, j));
                }
            }
            let relation = if i == 0 {
                "current"
            } else {
                match self.links[root].get(&id) {
                    Some(&IN) => "incoming",
                    Some(&OUT) => "outgoing",
                    Some(_) => "both",
                    None => "other",
                }
            };
            let file = &files[id];
            // Keep the full path as the link target. Lists show the parent path,
            // while the plotted label uses its last component.
            let display = if crate::basename(file).eq_ignore_ascii_case("README.md") {
                file.rsplit_once('/')
                    .map_or(workspace, |(parent, _)| parent)
            } else {
                file
            };
            nodes.push(GraphNode {
                file: file.clone(),
                display: display.to_owned(),
                degree: self.links[id].len(),
                expandable: !folder
                    && ids.len() <= LIMIT
                    && self.links[id]
                        .iter()
                        .any(|(&i, &dir)| dir & mask != 0 && !seen.contains(&i) && matches(i)),
                relation,
                x: 0.,
                y: 0.,
            });
        }
        layout(&mut nodes, &edges);
        let visible_edges = simplify(&mut edges, nodes.len());
        Graph {
            visible_edges,
            hidden: seen.len() + 1 - ids.len(),
            skipped: self.valid.iter().filter(|v| !**v).count(),
            nodes,
            edges,
        }
    }
}

impl Workspace {
    pub fn graph(&self, query: &GraphQuery, cancel: impl Fn() -> bool) -> io::Result<Graph> {
        let catalog = self.refresh()?;
        let root = catalog
            .files
            .iter()
            .position(|f| f == &query.file)
            .ok_or(io::ErrorKind::NotFound)?;
        let mut index = self.indexed(&catalog, cancel)?;
        if index.network.is_none() {
            index.network = Some(index.connections(&catalog));
        }
        let network = index.network.as_mut().unwrap();
        if let Some((last, view)) = &network.last
            && last == query
        {
            return Ok(view.clone());
        }
        if !network.valid[root] {
            return Err(io::ErrorKind::InvalidData.into());
        }
        let view = network.view(&catalog.files, &self.folder, root, query);
        network.last = Some((query.clone(), view.clone()));
        Ok(view)
    }
}

// In dense views show a spanning forest first. Prefer links to the open
// document. Both renderers reveal the remaining edges on focus.
fn simplify(edges: &mut [(usize, usize)], count: usize) -> usize {
    if edges.len() <= 24 {
        return edges.len();
    }
    edges.sort_by_key(|&(a, b)| a.min(b));
    let mut group: Vec<_> = (0..count).collect();
    let mut visible = 0;
    for i in 0..edges.len() {
        let (a, b) = edges[i];
        let (from, to) = (group[a], group[b]);
        if from != to {
            for id in &mut group {
                if *id == from {
                    *id = to
                }
            }
            edges.swap(visible, i);
            visible += 1;
        }
    }
    visible
}

// Pin the open note. Seed a sunflower spiral, then spread close pairs and
// shorten links. The small view cap bounds the cost of pairwise repulsion.
fn layout(nodes: &mut [GraphNode], edges: &[(usize, usize)]) {
    let count = nodes.len();
    let spacing = (1.55 / (count as f64).sqrt()).min(0.65);
    for (i, n) in nodes.iter_mut().enumerate().skip(1) {
        let angle = (i - 1) as f64 * 2.399963;
        let r = (i as f64 / count as f64).sqrt();
        n.x = angle.cos() * r;
        n.y = angle.sin() * r;
    }
    let mut delta = vec![(0., 0.); count];
    for step in 0..80 {
        delta.fill((0., 0.));
        for (i, a) in nodes.iter().enumerate() {
            for (j, b) in nodes[..i].iter().enumerate() {
                let (x, y) = (a.x - b.x, a.y - b.y);
                let d = x.hypot(y).max(0.001);
                let push = 0.008 / (d * d) + (spacing - d).max(0.) * 0.4 / d;
                delta[i].0 += push * x;
                delta[i].1 += push * y;
                delta[j].0 -= push * x;
                delta[j].1 -= push * y;
            }
        }
        for &(i, j) in edges {
            let (x, y) = (nodes[i].x - nodes[j].x, nodes[i].y - nodes[j].y);
            let distance = x.hypot(y).max(0.001);
            let pull = (distance - spacing).max(0.) * 0.06 / distance;
            delta[i].0 -= pull * x;
            delta[i].1 -= pull * y;
            delta[j].0 += pull * x;
            delta[j].1 += pull * y;
        }
        for (n, (dx, dy)) in nodes.iter_mut().zip(&delta).skip(1) {
            // Dense neighborhoods can pull in the same direction. Bound the total step.
            let (dx, dy) = (dx - n.x * 0.035, dy - n.y * 0.035);
            let scale = (1. - step as f64 / 80.) * 0.1 / dx.hypot(dy).max(0.1);
            n.x += dx * scale;
            n.y += dy * scale;
        }
    }
    let radius = nodes.iter().map(|n| n.x.hypot(n.y)).fold(0.50, f64::max);
    for n in nodes {
        n.x /= radius;
        n.y /= radius;
    }
}

#[cfg(all(test, feature = "native"))]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn directions_expansion_refresh_and_exclusions() {
        let dir = tempfile::tempdir().unwrap();
        let write = |name: &str, text: &str| fs::write(dir.path().join(name), text).unwrap();
        write(
            "README.md",
            "[[B]] [B](B.md#top) [[C]] [self](#title) [[lost]] ![img](i.png) [remote](https://example.com)",
        );
        write("A.md", "[[README]]");
        write("B.md", "[[README]] [[Deep]]");
        write("C.md", "plain");
        write("Deep.md", "[[C]]");
        write("Other.md", "unlinked");
        write(".private.md", "[[README]]");
        write("i.png", "");
        let ws = Workspace::open(dir.path()).unwrap();
        let mut q = GraphQuery {
            file: "README.md".into(),
            ..Default::default()
        };
        let view = |q: &GraphQuery| ws.graph(q, || false).unwrap();
        let g = view(&q);
        assert_eq!(g.nodes.len(), 4);
        assert_eq!(g.nodes[0].display, ws.folder);
        assert_eq!(g.nodes[0].file, "README.md");
        assert_eq!(g.edges.len(), 4);
        let relation = |file: &str| g.nodes.iter().find(|n| n.file == file).unwrap().relation;
        assert_eq!(relation("A.md"), "incoming");
        assert_eq!(relation("B.md"), "both");
        assert_eq!(relation("C.md"), "outgoing");
        q.scope = Scope::Outgoing;
        assert_eq!(view(&q).nodes.len(), 3);
        q.scope = Scope::Incoming;
        assert_eq!(view(&q).nodes.len(), 3);
        q.scope = Scope::Both;
        q.expanded.push("B.md".into());
        assert_eq!(view(&q).nodes.len(), 5);
        write("B.md", "[[README]]");
        assert_eq!(view(&q).nodes.len(), 4);
        q.scope = Scope::Folder;
        assert_eq!(view(&q).nodes.len(), 6);
        q.file = ".private.md".into();
        assert!(ws.graph(&q, || false).is_err());
    }

    #[test]
    fn fully_linked_notes_have_finite_distinct_positions() {
        let mut nodes: Vec<_> = (0..=LIMIT)
            .map(|i| GraphNode {
                file: format!("{i}.md"),
                display: format!("{i}.md"),
                degree: LIMIT,
                expandable: false,
                relation: "both",
                x: 0.,
                y: 0.,
            })
            .collect();
        let edges: Vec<_> = (0..=LIMIT)
            .flat_map(|i| (0..=LIMIT).filter(move |&j| j != i).map(move |j| (i, j)))
            .collect();
        layout(&mut nodes, &edges);
        for (i, n) in nodes.iter().enumerate() {
            assert!(n.x.hypot(n.y) <= 1.0001);
            for other in &nodes[..i] {
                assert!((n.x - other.x).hypot(n.y - other.y) > 0.08);
            }
        }
    }

    #[test]
    fn dense_views_keep_each_component_connected() {
        let mut edges = Vec::new();
        for i in 0..8 {
            for j in 0..8 {
                if i != j {
                    edges.push((i, j));
                }
            }
        }
        edges.push((8, 9));
        let n = simplify(&mut edges, 10);
        assert_eq!(n, 8);
        assert!(edges[..n].contains(&(8, 9)));
        assert_eq!(
            edges[..n]
                .iter()
                .filter(|&&(a, b)| a == 0 || b == 0)
                .count(),
            7
        );
        assert_eq!(edges.len(), 57);
    }

    #[test]
    fn bounded_and_deterministic_with_search_before_truncation() {
        let dir = tempfile::tempdir().unwrap();
        fs::write(dir.path().join("README.md"), "").unwrap();
        for n in 0..60 {
            fs::write(dir.path().join(format!("note-{n}.md")), "[[README]]").unwrap();
        }
        let ws = Workspace::open(dir.path()).unwrap();
        let mut q = GraphQuery {
            file: "README.md".into(),
            ..Default::default()
        };
        let graph = ws.graph(&q, || false).unwrap();
        assert_eq!(graph.hidden, 60 - LOCAL);
        assert_eq!(graph.nodes.len(), LOCAL + 1);
        assert_eq!(
            serde_json::to_string(&graph).unwrap(),
            serde_json::to_string(&ws.graph(&q, || false).unwrap()).unwrap()
        );
        q.filter = "NOTE-59".into();
        let filtered = ws.graph(&q, || false).unwrap();
        assert_eq!(filtered.nodes[1].file, "note-59.md");
        assert_eq!(filtered.hidden, 0);
    }
}
