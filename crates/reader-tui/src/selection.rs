use ratatui::{buffer::Buffer, layout::Rect};
use unicode_width::UnicodeWidthStr;

// Row first so ordinary tuple ordering follows reading order.
type Point = (u16, u16);

pub struct Selection {
    pub area: Rect,
    start: Point,
    end: Point,
    pub text: String,
}

impl Selection {
    pub fn new(area: Rect, x: u16, y: u16) -> Self {
        Self {
            area,
            start: (y, x),
            end: (y, x),
            text: String::new(),
        }
    }

    pub fn extend(&mut self, x: u16, y: u16) -> bool {
        self.end = (
            y.clamp(self.area.top(), self.area.bottom() - 1),
            x.clamp(self.area.left(), self.area.right() - 1),
        );
        self.end != self.start
    }

    // Read the same cells we highlight, including horizontal panning and wrapping.
    pub fn highlight(&mut self, buffer: &mut Buffer) {
        self.text.clear();
        if self.start == self.end {
            return;
        }
        let (first, last) = (self.start.min(self.end), self.start.max(self.end));
        for y in first.0..=last.0 {
            let mut x = self.area.left();
            while x < self.area.right() {
                let cell = &mut buffer[(x, y)];
                let next = x + cell.symbol().width().max(1) as u16;
                if (y, next - 1) >= first && (y, x) <= last {
                    self.text.push_str(cell.symbol());
                    cell.modifier.toggle(ratatui::style::Modifier::REVERSED);
                }
                x = next;
            }
            self.text.truncate(self.text.trim_end_matches(' ').len());
            if y != last.0 {
                self.text.push('\n');
            }
        }
    }
}

#[test]
fn reverse_drag_copies_whole_graphemes_and_excludes_the_sidebar() {
    let mut buffer = Buffer::with_lines(["tree  abc東京", "tree  ", "tree   end"]);
    let mut selection = Selection::new(Rect::new(6, 0, 7, 3), 9, 2);
    selection.extend(10, 0);
    selection.highlight(&mut buffer);
    assert_eq!(selection.text, "東京\n\n end");
}
