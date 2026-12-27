//! Terminal graphics live in the same scrolling rows as text. Only Kitty
//! needs an extra pass after ratatui flushes its character buffer.
use base64::{Engine, engine::general_purpose::STANDARD};
use image::{DynamicImage, RgbaImage, imageops};
use ratatui::{
    Frame,
    layout::{Rect, Size},
};
use ratatui_image::{
    Image,
    picker::{Picker, ProtocolType, cap_parser::QueryStdioOptions},
    sliced::{SlicedImage, SlicedProtocol},
};
use std::{
    env,
    io::{self, Write},
    sync::{
        Arc,
        atomic::{AtomicU32, Ordering},
    },
};

pub fn detect() -> Option<Picker> {
    let program = env::var("TERM_PROGRAM").unwrap_or_default();
    let term = env::var("TERM").unwrap_or_default();
    // Do not change multiplexer passthrough settings or probe monochrome sessions.
    if env::var_os("NO_COLOR").is_some()
        || env::var_os("TMUX").is_some()
        || program == "tmux"
        || term == "dumb"
        || term.starts_with("screen")
        || term.starts_with("tmux")
    {
        return None;
    }
    #[cfg(unix)]
    let picker = query(&program)?;
    #[cfg(not(unix))]
    let picker = Picker::from_query_stdio_with_options(QueryStdioOptions {
        timeout_ms: 180,
        ..Default::default()
    })
    .ok()?;
    let font = picker.font_size();
    (picker.protocol_type() != ProtocolType::Halfblocks
        && (1..=128).contains(&font.width)
        && (1..=256).contains(&font.height))
    .then_some(picker)
}

// Herdr answers the Kitty probe but can omit both CSI 16 t and ioctl
// pixel dimensions. Keep capability detection independent of the cell size.
#[cfg(unix)]
fn query(program: &str) -> Option<Picker> {
    use ratatui_image::picker::cap_parser::{Parser, Response};
    use rustix::event::{PollFd, PollFlags, poll};
    use std::time::{Duration, Instant};
    let mut parser = Parser::new();
    let mut protocol = None;
    let mut cell = None;
    let stdin = io::stdin();
    let mut fds = [PollFd::new(&stdin, PollFlags::IN)];
    let mut out = io::stdout().lock();
    out.write_all(Parser::query(false, QueryStdioOptions::default()).as_bytes())
        .ok()?;
    out.flush().ok()?;
    let deadline = Instant::now() + Duration::from_millis(180);
    let mut buf = [0; 256];
    'probe: for _ in 0..32 {
        let timeout = deadline
            .checked_duration_since(Instant::now())?
            .try_into()
            .ok()?;
        if poll(&mut fds, Some(&timeout)).ok()? == 0 {
            return None;
        }
        let n = rustix::io::read(&stdin, &mut buf[..]).ok()?;
        if n == 0 {
            return None;
        }
        for &byte in &buf[..n] {
            for response in parser.push(byte.into()) {
                match response {
                    Response::Kitty => protocol = Some(ProtocolType::Kitty),
                    Response::Sixel if protocol.is_none() => protocol = Some(ProtocolType::Sixel),
                    Response::CellSize(size) => cell = size,
                    Response::Status => break 'probe,
                    _ => (),
                }
            }
        }
    }
    if matches!(program, "WezTerm" | "iTerm.app") {
        protocol = Some(ProtocolType::Iterm2);
    }
    let protocol = protocol?;
    // Kitty and OSC 1337 can scale to a destination rectangle in cells.
    // Give them a high-density raster when the outer font is unknown.
    let cell = cell
        .or_else(window_cell)
        .or_else(|| (protocol != ProtocolType::Sixel).then_some((20, 40)))?;
    Some(with_cell(protocol, cell))
}

fn window_cell() -> Option<(u16, u16)> {
    let win = crossterm::terminal::window_size().ok()?;
    let w = win.width.checked_div(win.columns)?;
    let h = win.height.checked_div(win.rows)?;
    ((1..=128).contains(&w) && (1..=256).contains(&h)).then_some((w, h))
}

// v12's constructor is the only way to supply measured dimensions without
// a second stdin query, which would race crossterm after startup.
#[allow(deprecated)]
fn with_cell(protocol: ProtocolType, cell: (u16, u16)) -> Picker {
    let mut p = Picker::from_fontsize(cell.into());
    p.set_protocol_type(protocol);
    p
}

pub fn refresh_cell(picker: &mut Option<Picker>) -> bool {
    if let Some(p) = picker
        && let Some(cell) = window_cell()
    {
        let font = p.font_size();
        if cell != (font.width, font.height) {
            *p = with_cell(p.protocol_type(), cell);
            return true;
        }
    }
    false
}

enum Data {
    Kitty { id: u32, pixels: Arc<RgbaImage> },
    Inline(Box<SlicedProtocol>),
}
pub struct Picture {
    pub row: usize,
    pub column: u16,
    size: Size,
    data: Data,
}

impl Picture {
    pub fn new(
        picker: &Picker,
        image: &RgbaImage,
        requested: Option<u32>,
        available: usize,
        used: &mut usize,
    ) -> Option<Self> {
        let font = picker.font_size();
        let (cw, ch) = (u32::from(font.width), u32::from(font.height));
        let (w, h) = image.dimensions();
        let limit = (available as u32 * cw).min(requested.unwrap_or(w)).min(w);
        if limit == 0 || h == 0 {
            return None;
        }
        let height = (h * limit).div_ceil(w);
        let size = Size::new(limit.div_ceil(cw) as u16, height.div_ceil(ch) as u16);
        let (width, height) = (u32::from(size.width) * cw, u32::from(size.height) * ch);
        // Charge repeated references as well as distinct files.
        let bytes = (width * height * 4) as usize;
        if *used + bytes > 32 * 1024 * 1024 {
            return None;
        }
        let mut pixels = RgbaImage::new(width, height);
        if limit < w {
            let scaled = imageops::resize(
                image,
                limit,
                ((h * limit + w / 2) / w).max(1),
                imageops::FilterType::Triangle,
            );
            imageops::replace(&mut pixels, &scaled, 0, 0);
        } else {
            imageops::replace(&mut pixels, image, 0, 0);
        }
        let data = if picker.protocol_type() == ProtocolType::Kitty {
            static NEXT_ID: AtomicU32 = AtomicU32::new(1);
            Data::Kitty {
                id: NEXT_ID.fetch_add(1, Ordering::Relaxed),
                pixels: Arc::new(pixels),
            }
        } else {
            Data::Inline(Box::new(
                SlicedProtocol::new(picker, DynamicImage::ImageRgba8(pixels), Some(size)).ok()?,
            ))
        };
        *used += bytes;
        Some(Self {
            row: 0,
            column: 0,
            size,
            data,
        })
    }
    pub fn height(&self) -> u16 {
        self.size.height
    }
}

#[derive(Clone, Copy, PartialEq, Eq)]
struct Placement {
    id: u32,
    rect: Rect,
    skip: u16,
    cell: u32,
}

#[derive(Default)]
pub struct Graphics {
    shown: Vec<Placement>,
    next: Vec<(Placement, Arc<RgbaImage>)>,
}
impl Graphics {
    pub fn begin(&mut self) {
        self.next.clear()
    }
    pub fn draw(&mut self, pic: &Picture, top: usize, reader: Rect, frame: &mut Frame) {
        let first = pic.row.max(top);
        let end = (pic.row + usize::from(pic.height())).min(top + usize::from(reader.height));
        if first >= end {
            return;
        }
        let skip = (first - pic.row) as u16;
        let rect = Rect::new(
            reader.x + pic.column,
            reader.y + (first - top) as u16,
            pic.size.width,
            (end - first) as u16,
        );
        match &pic.data {
            Data::Kitty { id, pixels } => self.next.push((
                Placement {
                    id: *id,
                    rect,
                    skip,
                    cell: pixels.height() / u32::from(pic.height()),
                },
                pixels.clone(),
            )),
            Data::Inline(protocol) => match protocol.as_ref() {
                SlicedProtocol::Sliced(rows) => {
                    for (y, row) in rows
                        .iter()
                        .skip(skip.into())
                        .take(rect.height.into())
                        .enumerate()
                    {
                        frame.render_widget(
                            Image::new(row),
                            Rect::new(rect.x, rect.y + y as u16, rect.width, 1),
                        );
                    }
                }
                other => {
                    frame.render_widget(SlicedImage::new(other, (0, -(skip as i16)).into()), rect)
                }
            },
        }
    }

    pub fn flush(&mut self) -> io::Result<()> {
        let mut out = io::stdout().lock();
        for old in &self.shown {
            if !self.next.iter().any(|(new, _)| new.id == old.id) {
                write!(out, "\x1b_Ga=d,d=I,i={},q=2\x1b\\", old.id)?;
            }
        }
        for &(place, ref pixels) in &self.next {
            let Placement {
                id,
                rect,
                skip,
                cell,
            } = place;
            if self.shown.contains(&place) {
                continue;
            }
            if !self.shown.iter().any(|old| old.id == id) {
                upload(&mut out, id, pixels)?;
            }
            // Reusing the placement id moves the existing image without
            // retransmitting pixels. Source coordinates are in pixels.
            let y = u32::from(skip) * cell;
            let h = u32::from(rect.height) * cell;
            write!(
                out,
                "\x1b7\x1b[{};{}H\x1b_Ga=p,i={id},p=1,q=2,C=1,y={y},h={h},c={},r={}\x1b\\\x1b8",
                rect.y + 1,
                rect.x + 1,
                rect.width,
                rect.height
            )?;
        }
        self.shown.clear();
        self.shown.extend(self.next.iter().map(|(p, _)| *p));
        out.flush()
    }
    pub fn clear(&mut self) -> io::Result<()> {
        self.begin();
        self.flush()
    }
}
impl Drop for Graphics {
    fn drop(&mut self) {
        let _ = self.clear();
    }
}

fn upload(out: &mut impl Write, id: u32, pixels: &RgbaImage) -> io::Result<()> {
    // Kitty limits each base64 payload to 4096 bytes.
    let mut buf = [0; 4096];
    let mut chunks = pixels.as_raw().chunks(3072);
    write!(
        out,
        "\x1b_Ga=t,f=32,i={id},s={},v={},q=2,",
        pixels.width(),
        pixels.height()
    )?;
    while let Some(chunk) = chunks.next() {
        let more = chunks.len() != 0;
        write!(out, "m={};", u8::from(more))?;
        let n = STANDARD.encode_slice(chunk, &mut buf).unwrap();
        out.write_all(&buf[..n])?;
        out.write_all(b"\x1b\\")?;
        if more {
            out.write_all(b"\x1b_G")?;
        }
    }
    Ok(())
}
