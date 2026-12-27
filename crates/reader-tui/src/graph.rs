use crate::{
    layout::{accent, clean},
    worker::{Job, Worker},
};
use crossterm::event::{KeyCode as K, MouseButton, MouseEvent, MouseEventKind};
use ratatui::{
    Frame,
    layout::Rect,
    style::{Color, Style},
    text::Line,
    widgets::canvas::{Canvas, Line as Edge},
};
use reader_core::{Graph, GraphQuery, Scope, basename};
use unicode_width::UnicodeWidthStr;

pub enum Action {
    Stay,
    Close,
    Open(String),
}

pub struct Panel {
    query: GraphQuery,
    data: Option<Graph>,
    selected: usize,
    editing: bool,
    zoom: f64,
    targets: Vec<(Rect, usize)>,
    message: String,
}

impl Panel {
    pub fn new(file: String, worker: &Worker) -> Self {
        let mut panel = Self {
            query: GraphQuery {
                file,
                ..Default::default()
            },
            data: None,
            selected: 1,
            editing: false,
            zoom: 1.,
            targets: vec![],
            message: String::new(),
        };
        panel.refresh(worker);
        panel
    }
    fn refresh(&mut self, worker: &Worker) {
        self.message = "Finding connections…".into();
        self.targets.clear();
        self.data = None;
        worker.submit(Job::Graph(self.query.clone()));
    }
    pub fn receive(&mut self, graph: std::io::Result<Graph>) {
        match graph {
            Ok(data) => {
                self.selected = self.selected.min(data.nodes.len() - 1).max(1);
                self.message = format!(
                    "{} notes · {} hidden · {} unreadable",
                    data.nodes.len() - 1,
                    data.hidden,
                    data.skipped
                );
                self.data = Some(data);
            }
            Err(_) => self.message = "Could not load connections. Esc to close.".into(),
        }
    }
    pub fn key(&mut self, key: K, worker: &Worker) -> Action {
        if self.editing && !matches!(key, K::PageUp | K::PageDown) {
            match key {
                K::Esc => {
                    self.query.filter.clear();
                    self.editing = false;
                }
                K::Enter => {
                    self.editing = false;
                    return Action::Stay;
                }
                K::Backspace => {
                    self.query.filter.pop();
                }
                K::Char(c) if !c.is_control() && self.query.filter.chars().count() < 256 => {
                    self.query.filter.push(c)
                }
                _ => return Action::Stay,
            }
            self.selected = 1;
            self.refresh(worker);
            return Action::Stay;
        }
        let count = self.data.as_ref().map_or(0, |g| g.nodes.len() - 1);
        let selected = self.data.as_ref().and_then(|g| g.nodes.get(self.selected));
        match key {
            K::Esc | K::Char('g' | 'q') => return Action::Close,
            K::Char('/') => self.editing = true,
            K::Char('d') => {
                self.query.scope = match self.query.scope {
                    Scope::Both => Scope::Incoming,
                    Scope::Incoming => Scope::Outgoing,
                    Scope::Outgoing => Scope::Folder,
                    Scope::Folder => Scope::Both,
                };
                self.selected = 1;
                self.zoom = 1.;
                self.query.expanded.clear();
                self.refresh(worker);
            }
            K::Char(' ') if self.query.scope != Scope::Folder => {
                if let Some(node) = selected {
                    if let Some(i) = self.query.expanded.iter().position(|f| f == &node.file) {
                        self.query.expanded.remove(i);
                    } else if node.expandable {
                        self.query.expanded.push(node.file.clone());
                    } else {
                        self.message = "No more neighbors in this view".into();
                        return Action::Stay;
                    }
                    self.refresh(worker);
                }
            }
            K::PageUp | K::Char('+' | '=') => self.zoom = (self.zoom * 1.25).min(4.),
            K::PageDown | K::Char('-') => self.zoom = (self.zoom / 1.25).max(0.5),
            K::Char('0') => self.zoom = 1.,
            K::Down | K::Right | K::Tab if count > 0 => self.selected = self.selected % count + 1,
            K::Up | K::Left | K::BackTab if count > 0 => {
                self.selected = if self.selected > 1 {
                    self.selected - 1
                } else {
                    count
                }
            }
            K::Enter => {
                if let Some(node) = selected {
                    return Action::Open(node.file.clone());
                }
            }
            _ => (),
        }
        Action::Stay
    }
    pub fn mouse(&mut self, event: MouseEvent) -> Option<K> {
        match event.kind {
            MouseEventKind::ScrollUp => Some(K::PageUp),
            MouseEventKind::ScrollDown => Some(K::PageDown),
            MouseEventKind::Down(MouseButton::Left) => {
                let &(_, id) = self
                    .targets
                    .iter()
                    .find(|(rect, _)| rect.contains((event.column, event.row).into()))?;
                self.editing = false;
                if id == 0 {
                    return Some(K::Esc);
                }
                self.selected = id;
                Some(K::Enter)
            }
            _ => None,
        }
    }
    pub fn draw(&mut self, frame: &mut Frame) {
        self.targets.clear();
        let area = frame.area();
        let (w, h) = (area.width, area.height);
        let row = |y| Rect::new(0, y, w, 1);
        let scope = match self.query.scope {
            Scope::Both => "Nearby",
            Scope::Incoming => "Incoming",
            Scope::Outgoing => "Outgoing",
            Scope::Folder => "Whole folder",
        };
        frame.render_widget(
            Line::styled(
                format!(
                    " [Close]  Link graph · {:.0}% · {scope} · {}",
                    self.zoom * 100.,
                    self.data
                        .as_ref()
                        .map_or_else(String::new, |g| clean(&g.nodes[0].display))
                ),
                accent().bold(),
            ),
            row(0),
        );
        self.targets.push((Rect::new(0, 0, 9, 1), 0));
        let info = if self.editing || !self.query.filter.is_empty() {
            format!(" Filter: {}  {}", clean(&self.query.filter), self.message)
        } else {
            format!(" {}", self.message)
        };
        frame.render_widget(info, row(1));
        let help = if self.editing {
            " Type to filter · Enter finish · Esc clear"
        } else if w < 78 {
            " ↑↓ Enter  / find  d scope  Space +  Esc"
        } else {
            " ↑↓ select  Enter open  / filter  d scope  Space expand  +/- zoom  0 fit  Esc"
        };
        frame.render_widget(Line::styled(help, accent()), row(h - 1));
        let Some(g) = &self.data else { return };
        if g.nodes.len() == 1 {
            frame.render_widget(" No matches. Try d or /.", row(2));
            return;
        }
        let n = &g.nodes[self.selected];
        frame.render_widget(
            Line::styled(
                format!(
                    " {} · {} · {} links",
                    clean(&n.display),
                    n.relation,
                    n.degree
                ),
                accent(),
            ),
            row(h - 2),
        );
        let list = if w >= 66 { (w / 3).min(42) } else { 0 };
        let chart = Rect::new(0, 2, w - list, h - 4);
        // Keep the selection stationary when zooming in. Zoom out around the root.
        let shift = (self.zoom - 1.).max(0.);
        let (cx, cy) = (n.x * shift, n.y * shift);
        let points: Vec<_> = g
            .nodes
            .iter()
            .map(|n| (n.x * self.zoom - cx, n.y * self.zoom - cy))
            .collect();
        let color = if std::env::var_os("NO_COLOR").is_some() {
            Color::Reset
        } else {
            Color::DarkGray
        };
        let canvas = Canvas::default()
            .x_bounds([-1.25, 1.25])
            .y_bounds([-1.25, 1.25])
            .paint(|ctx| {
                for (i, &(a, b)) in g.edges.iter().enumerate() {
                    let active = a == self.selected || b == self.selected;
                    if !active && i >= g.visible_edges {
                        continue;
                    }
                    ctx.draw(&Edge {
                        x1: points[a].0,
                        y1: -points[a].1,
                        x2: points[b].0,
                        y2: -points[b].1,
                        color: if active { Color::Reset } else { color },
                    });
                }
            });
        frame.render_widget(canvas, chart);
        // Current and selected labels win when space is tight. The list keeps every path available.
        let mut used = Vec::<Rect>::new();
        for i in [self.selected, 0]
            .into_iter()
            .chain((1..points.len()).filter(|&i| i != self.selected))
        {
            let (x, y) = points[i];
            if x.abs() > 1.25 || y.abs() > 1.25 {
                continue;
            }
            let x = ((x / 2.5 + 0.5) * f64::from(chart.width - 1)).round() as u16;
            let y = chart.y + ((y / 2.5 + 0.5) * f64::from(chart.height - 1)).round() as u16;
            let name = clean(basename(&g.nodes[i].display));
            let label = format!("{} {}", if i == 0 { "◎" } else { "●" }, name);
            let width = (label.width().min(22) as u16).min(chart.width);
            let mut rect = Rect::new(
                x.saturating_sub(width / 2).min(chart.width - width),
                y,
                width,
                1,
            );
            let crowded = used.iter().any(|r| r.intersects(rect));
            if crowded {
                rect = Rect::new(x, y, 1, 1);
                if used.iter().any(|r| r.intersects(rect)) {
                    continue;
                }
            }
            let style = if i == self.selected {
                accent().reversed()
            } else if i == 0 {
                accent().bold()
            } else {
                Style::default()
            };
            frame.render_widget(Line::styled(label, style), rect);
            self.targets.push((rect, i));
            used.push(rect);
        }
        if list > 0 {
            let start = self
                .selected
                .saturating_sub(usize::from(chart.height) - 1)
                .max(1);
            for (j, node) in g
                .nodes
                .iter()
                .enumerate()
                .skip(start)
                .take(chart.height.into())
            {
                let rect = Rect::new(chart.width, chart.y + (j - start) as u16, list, 1);
                let arrow = match node.relation {
                    "incoming" => "↙",
                    "outgoing" => "↗",
                    "both" => "↔",
                    _ => "·",
                };
                let mark = if self.query.expanded.contains(&node.file) {
                    "−"
                } else if node.expandable {
                    "+"
                } else {
                    " "
                };
                let style = if j == self.selected {
                    accent().reversed()
                } else {
                    Style::default()
                };
                frame.render_widget(
                    Line::styled(format!("{mark}{arrow} {}", clean(&node.display)), style),
                    rect,
                );
                self.targets.push((rect, j));
            }
        }
    }
}
