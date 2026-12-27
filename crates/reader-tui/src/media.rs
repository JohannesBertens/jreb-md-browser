use crate::diagram;
use image::{DynamicImage, ImageReader, Limits, RgbaImage, imageops::FilterType};
use ratatui_image::picker::Picker;
use reader_core::{Destination, Document, Kind, Workspace};
use resvg::{tiny_skia, usvg};
use std::{
    collections::{HashMap, HashSet},
    io::{BufReader, Read},
};

#[derive(Default)]
pub struct Media {
    pub picker: Option<Picker>,
    pub diagrams: HashMap<usize, String>,
    pub examples: HashSet<usize>,
    pub pictures: HashMap<String, RgbaImage>,
}

impl Media {
    // All filesystem access, decoding, and diagram layout run on the reader worker.
    pub fn load(ws: &Workspace, doc: &Document, picker: Option<Picker>) -> Self {
        let native = picker.is_some();
        let mut media = Self {
            picker,
            ..Self::default()
        };
        let mut sources = HashSet::new();
        let mut budget = (if native { 32 } else { 8 }) * 1024 * 1024;
        let mut diagram_budget = 8 * 1024 * 1024;
        doc.root.visit(&mut |n| match &n.kind {
            Kind::Fence(lang) if lang.eq_ignore_ascii_case("mermaid") && diagram_budget > 0 => {
                let text = n.text();
                if let Ok(Some(drawing)) = std::panic::catch_unwind(|| diagram::draw(&text))
                    && drawing.len() <= diagram_budget
                    && !drawing.trim().is_empty()
                {
                    diagram_budget -= drawing.len();
                    sources.insert(text.trim().to_owned());
                    media.diagrams.insert(n.span.start, drawing);
                }
            }
            Kind::Ref(r) if r.image && budget > 0 => {
                if let Destination::Asset(file) = &r.dest
                    && !media.pictures.contains_key(file)
                    && let Some(pixels) = thumbnail(ws, file, native, budget)
                    && pixels.len() <= budget
                {
                    budget -= pixels.len();
                    media.pictures.insert(file.clone(), pixels);
                }
            }
            _ => (),
        });
        if !sources.is_empty() {
            doc.root.visit(&mut |n| {
                if matches!(&n.kind,Kind::Fence(lang) if lang.is_empty())
                    && sources.contains(n.text().trim())
                {
                    media.examples.insert(n.span.start);
                }
            });
        }
        media
    }
}

fn thumbnail(ws: &Workspace, path: &str, native: bool, budget: usize) -> Option<RgbaImage> {
    let edge = (budget / 4).isqrt().min(2048) as u32;
    if edge == 0 {
        return None;
    }
    let (width, height) = if native { (edge, edge) } else { (160, 100) };
    let (file, mime) = ws.asset(path).ok()?;
    if file.metadata().ok()?.len() > 32 * 1024 * 1024 {
        return None;
    }
    if mime == "image/svg+xml" {
        let mut text = String::new();
        file.take(4 * 1024 * 1024).read_to_string(&mut text).ok()?;
        // Never allow nested SVG references to read outside the workspace.
        static FONTS: std::sync::LazyLock<usvg::FontdbResolver> =
            std::sync::LazyLock::new(usvg::FontdbResolver::system);
        let resolvers = usvg::Resolvers {
            font: &*FONTS,
            image_href: usvg::ImageHrefResolver {
                resolve_data: Box::new(|_, _, _, _| None),
                resolve_string: Box::new(|_, _, _| None),
            },
        };
        let tree = usvg::Tree::from_str(&text, &usvg::Options::default(), &resolvers).ok()?;
        let size = tree.size();
        let scale = (width as f32 / size.width()).min(height as f32 / size.height());
        // A small icon should not consume the full page budget.
        let scale = if native { scale.min(2.) } else { scale };
        let mut pixmap = tiny_skia::Pixmap::new(
            (size.width() * scale).round() as u32,
            (size.height() * scale).round() as u32,
        )?;
        resvg::render(
            &tree,
            tiny_skia::Transform::from_scale(scale, scale),
            &mut pixmap.as_mut(),
        );
        // tiny-skia stores premultiplied RGBA. Terminals expect straight alpha.
        let (w, h) = (pixmap.width(), pixmap.height());
        let mut data = pixmap.take();
        for px in data.as_chunks_mut::<4>().0 {
            let alpha = u16::from(px[3]);
            if alpha != 0 && alpha != 255 {
                for channel in &mut px[..3] {
                    *channel = (u16::from(*channel) * 255 / alpha) as u8;
                }
            }
        }
        return RgbaImage::from_raw(w, h, data);
    }
    let mut reader = ImageReader::new(BufReader::new(file))
        .with_guessed_format()
        .ok()?;
    let mut limits = Limits::default();
    limits.max_image_width = Some(8192);
    limits.max_image_height = Some(8192);
    limits.max_alloc = Some(96 * 1024 * 1024);
    reader.limits(limits);
    let image: DynamicImage = reader.decode().ok()?;
    let image = if image.width() > width || image.height() > height {
        image.resize(width, height, FilterType::Triangle)
    } else {
        image
    };
    Some(image.into_rgba8())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::layout::Page;
    #[test]
    fn raster_preview_respects_budget_and_never_enlarges() {
        let folder = tempfile::tempdir().unwrap();
        RgbaImage::new(640, 320)
            .save(folder.path().join("test.png"))
            .unwrap();
        let ws = Workspace::open(folder.path()).unwrap();
        let size =
            |native, budget| thumbnail(&ws, "test.png", native, budget).map(|p| p.dimensions());
        assert_eq!(size(true, 32 << 20), Some((640, 320)));
        assert_eq!(size(true, 4 * 200 * 200), Some((200, 100)));
        assert_eq!(size(true, 3), None);
        assert_eq!(size(false, 8 << 20), Some((160, 80)));
    }

    #[test]
    fn small_icons_leave_room_for_other_images_and_diagrams() {
        let dir = tempfile::tempdir().unwrap();
        let mut source = String::new();
        for i in 0..4 {
            std::fs::write(dir.path().join(format!("{i}.svg")),r#"<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12"><circle cx="6" cy="6" r="6"/></svg>"#).unwrap();
            source.push_str(&format!("![Icon]({i}.svg)\n\n"));
        }
        source.push_str("\x60\x60\x60mermaid\nflowchart LR\nA --> B\n\x60\x60\x60");
        std::fs::write(dir.path().join("README.md"), source).unwrap();
        let ws = Workspace::open(dir.path()).unwrap();
        let media = Media::load(
            &ws,
            &ws.read("README.md").unwrap(),
            Some(Picker::halfblocks()),
        );
        assert_eq!(media.pictures.len(), 4);
        assert!(media.pictures.values().all(|img| img.width() <= 24));
        assert_eq!(media.diagrams.len(), 1);
    }

    #[test]
    fn visual_page_and_source() {
        let folder = tempfile::tempdir().unwrap();
        std::fs::write(folder.path().join("README.md"), "# Heading\n\n`inline`\n\n```\nflowchart LR\nA --> B\n```\n\n```mermaid\nflowchart LR\nA --> B\n```\n\n![Sun](sun.svg)\n\n```mermaid\nbroken diagram\n```").unwrap();
        std::fs::write(folder.path().join("sun.svg"),r#"<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12"><circle cx="6" cy="6" r="6" fill="orange"/></svg>"#).unwrap();
        let ws = Workspace::open(folder.path()).unwrap();
        let doc = ws.read("README.md").unwrap();
        let media = Media::load(&ws, &doc, None);
        assert_eq!(media.pictures.len(), 1);
        let text = |source| {
            Page::render(&doc, 48, &HashSet::new(), &media, source)
                .rows
                .iter()
                .map(|r| r.line(None).to_string())
                .collect::<Vec<_>>()
                .join("\n")
        };
        let page = text(false);
        assert!(page.starts_with("Heading\n═"));
        assert!(!page.contains('`'));
        assert!(page.contains('▸') && !page.contains("flowchart"));
        assert!(page.contains(['▀', '█', '▓', '▒', '░']) && page.contains("Sun"));
        assert!(page.contains("Diagram unavailable") && page.contains("broken diagram"));
        assert_eq!(text(true).matches("flowchart LR").count(), 1);
    }
    #[test]
    fn sample_gallery() {
        let Ok(path) = std::env::var("MD_SAMPLE_ROOT") else {
            return;
        };
        let ws = Workspace::open(path).unwrap();
        for (file, count) in [("Diagrams/Mermaid.md", 10), ("Diagrams/Examples.md", 21)] {
            let doc = ws.read(file).unwrap();
            let media = Media::load(&ws, &doc, None);
            assert_eq!(media.diagrams.len(), count);
            for width in [44, 110] {
                let page = Page::render(&doc, width, &HashSet::new(), &media, false);
                let text = page
                    .rows
                    .iter()
                    .map(|r| r.line(None).to_string())
                    .collect::<Vec<_>>()
                    .join("\n");
                assert!(!text.contains("Diagram unavailable"));
                assert!(!text.contains("flowchart LR"));
                for drawing in media.diagrams.values() {
                    let line = drawing.lines().max_by_key(|s| s.len()).unwrap().trim_end();
                    assert!(text.contains(line), "{file} missing {line}");
                }
            }
        }
        let doc = ws.read("Guides/Pictures.md").unwrap();
        assert_eq!(Media::load(&ws, &doc, None).pictures.len(), 4);
    }
}
