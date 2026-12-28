---
name: jreb-md-browser
description: A local Markdown reader with a linen index, serif reading column and optional split editor.
colors:
  ink: "#302a22"
  muted: "#706555"
  accent: "#865312"
  paper: "#fffefa"
  linen: "#f4f1e9"
  rule: "#e4ded1"
  gold: "#eddeb9"
  index-text: "#504738"
  selected-text: "#603e0f"
  hover: "#eae5da"
  note: "#283e4c"
  note-ground: "#edf1f3"
  tip: "#254934"
  tip-ground: "#ecf2e9"
  warning: "#673e0c"
  warning-ground: "#faf0d8"
  unresolved: "#884120"
  field-border: "#c9c0ae"
typography:
  title:
    fontFamily: "Source, Georgia, serif"
    fontSize: "clamp(2rem, 4vw, 2.65rem)"
    fontWeight: 650
    lineHeight: 1.2
    letterSpacing: "-0.025em"
  body:
    fontFamily: "Source, Georgia, serif"
    fontSize: "1.16rem"
    lineHeight: 1.68
  index:
    fontFamily: "Sans, sans-serif"
    fontSize: "1rem"
    lineHeight: 1.3
  code:
    fontFamily: "ui-monospace, monospace"
    fontSize: "0.84em"
    lineHeight: 1.6
rounded:
  control: "5px"
  code: "4px"
components:
  toggle:
    rounded: "{rounded.control}"
    textColor: "{colors.muted}"
    padding: "10px"
  file:
    typography: "{typography.index}"
    textColor: "{colors.index-text}"
    rounded: "{rounded.control}"
    padding: "0.5rem 0.7rem"
  file-current:
    backgroundColor: "{colors.gold}"
    textColor: "{colors.selected-text}"
  link:
    textColor: "{colors.accent}"
  code-block:
    typography: "{typography.code}"
    backgroundColor: "{colors.linen}"
    rounded: "{rounded.code}"
    padding: "1rem 1.25rem"
---

# Design System: jreb-md-browser

## Overview

Both readers use `reader-core` for file names, section order and link destinations. The web design tokens below apply to the Paperback browser interface.

## Terminal presentation

The terminal uses the host font and palette. A bold title, rules, indented lists and an ochre accent separate the article from its navigation. Reversed cells mark selections even in monochrome. Show the index beside the article from 80 columns and switch between them in narrower panes. Keep the active file visible in the header.

Use the same labels for keyboard and mouse actions. Draw diagrams with Unicode lines and local pictures with half blocks. Keep diagram source available. On a drag, highlight only article cells and offer **Copy** in the footer.

## Paperback

The file index reads like a table of contents. Compact names leave room for nesting, and one gold row marks the open page.

The article sits directly on warm paper. A short line of type and generous leading keep the eye moving through long passages.

- Serif prose and sans serif file names
- Fine rules between flat surfaces
- A turning chevron for each folder

## Colors

### Primary

Ochre marks links, keyboard focus and the book icon. Pale gold backs selected text and the current file.

### Neutral

Use brown ink on paper for prose. Linen groups the index, code and table headers. Muted brown recedes in the path and file icons.

## Typography

Source Serif 4 (`Source`) carries the article and folder title. Section headings use 1.65em for h2 and share the title’s weight and tight spacing. Source Sans 3 (`Sans`) keeps paths, tables and file names compact. Code scales with surrounding text.

**The Measure Rule.** Center the article at up to 68ch and leave at least 1.5rem on each side.

## Layout

The sticky 17rem index scrolls independently. Both headers are 3.75rem tall. At 720px and below, the index starts closed and opens above the article up to 60dvh. Body text drops to 1.08rem.

## Elevation & Depth

A single 1px rule separates linen from paper. Surfaces meet without shadows.

## Shapes

Keep panels square. Soften interactive rows and code edges. Use thin outline icons with rounded joins.

## Components

- **Index toggle** sits beside the path. Hover shades the button and keyboard focus adds a 2px ochre outline with a 2px gap.
- **File rows** wrap long names. Folders and the current file use weight 600. Indent each level by 1rem. Opening a folder turns its chevron a quarter turn.
- **Article links** keep their underline, which thickens from 1px to 2px on hover.
- **Code blocks** scroll horizontally on wide screens and wrap on narrow screens.

## Do's and Don'ts

### Do:

- **Do** reveal the current file when a reader follows a link.
- **Do** contain wide tables and diagrams within the article.

### Don't:

- **Don't** let hover obscure the gold selection.
- **Don't** animate folder turns when the reader prefers reduced motion.

## Reading controls

Keep file and content search above the tree. Use the same gold for keyboard selection and the active file. Show matching parent paths and excerpts in smaller sans text. The path bar holds a compact outline disclosure. Properties precede the article and backlinks follow it. Callouts pair a written label with a subtle blue, green or amber ground. On narrow screens the outline stays within the viewport and the tree starts closed.

## Editing controls

Use a monospace source pane on the left and a rendered preview on the right. Keep the source focused as previews update. At widths below 96 terminal columns or 840 browser pixels, show one pane at a time. Make save, cancel and conflict recovery visible without hiding the draft.
