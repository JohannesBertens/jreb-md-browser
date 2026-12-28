// The core's document tree as `page` answers it (`crates/md-wasm/src/lib.rs`'s table, `reader-core`'s `tree.rs`): a node is
// `{ kind, span: [a, b], children }`, its `kind` a string for a childless marker or an object naming itself in `kind` with
// its fields; every span in bytes of the note's UTF-8, and a link's destination as the core resolved it against the
// catalog. Data only, trusted as the core's own contract's (never checked at runtime): the view casts an answer's `tree`
// to it once (`treeOf`).

/** A byte span `[start, end)` into a note's UTF-8. */
export type Span = readonly [number, number];

/** A node of the tree: what it is, where it is in the source, and what it holds. */
export type TreeNode = {
	readonly kind: NodeKind;
	readonly span: Span;
	readonly children: readonly TreeNode[];
};

/** What a node is: a childless marker by name, or a kind with its fields. */
export type NodeKind =
	| Marker
	| HeadingKind
	| TextKind
	| BreakKind
	| ListKind
	| TaskKind
	| CodeKind
	| FenceKind
	| TableKind
	| AnchorKind
	| RefKind
	| FootnoteKind
	| FootRefKind
	| PropertiesKind
	| CalloutKind
	| MathKind;

/** A childless marker: the root, a paragraph, a rule, a quote, a list item, emphasis, a table's head, rows and cells, a definition list and its terms. */
export type Marker =
	| "Root"
	| "Paragraph"
	| "Rule"
	| "Quote"
	| "Item"
	| "Bold"
	| "Italic"
	| "Strike"
	| "Head"
	| "Row"
	| "Cell"
	| "Definition"
	| "Term"
	| "Description";

/** A heading: its level, the id a link names it by (a slug of its text, numbered when repeated), and its text. */
export type HeadingKind = {
	readonly kind: "Heading";
	/** 1 to 6, as a heading's `#` count. */
	readonly level: 1 | 2 | 3 | 4 | 5 | 6;
	readonly id: string;
	readonly text: string;
};
/** Text as written (escapes and entities decoded, inline HTML that renders as text included). */
export type TextKind = { readonly kind: "Text"; readonly text: string };
/** A line break in a paragraph: a hard one (two spaces, a backslash), or soft (rendered as a space). */
export type BreakKind = { readonly kind: "Break"; readonly hard: boolean };
/** A list: `start` the first number of an ordered one, `null` for a bullet list. */
export type ListKind = { readonly kind: "List"; readonly start: number | null };
/** A task item's marker, the first child of its `Item`. */
export type TaskKind = { readonly kind: "Task"; readonly checked: boolean };
/** Inline code. */
export type CodeKind = { readonly kind: "Code"; readonly text: string };
/** A fenced code block: its `Text` child the code, `text` the language of its info string (empty for none). */
export type FenceKind = { readonly kind: "Fence"; readonly text: string };
/** A table's columns and their alignment (`default` sets none). */
export type TableKind = { readonly kind: "Table"; readonly align: readonly Align[] };
export type Align = "default" | "left" | "center" | "right";
/** An empty anchor (`<a id>` or `<a name>`), a target for a link's fragment. */
export type AnchorKind = { readonly kind: "Anchor"; readonly id: string };
/** A link or a picture as written (`raw`, its `title`), wiki or not, a picture or not, a picture's width as written, and where the core resolved it. */
export type RefKind = {
	readonly kind: "Ref";
	readonly raw: string;
	readonly title: string;
	readonly wiki: boolean;
	readonly image: boolean;
	readonly width: number | null;
	readonly dest: Destination;
};
/** A footnote's definition, a block at the root: its label, its number once the text refers to it (`null` when none does). */
export type FootnoteKind = { readonly kind: "Footnote"; readonly id: string; readonly number: number | null };
/** A reference to a footnote from the text: its label, its number, and how many references it has. */
export type FootRefKind = {
	readonly kind: "FootRef";
	readonly id: string;
	readonly number: number;
	readonly count: number;
};
/** The front matter's properties, each a key and its value as written. */
export type PropertiesKind = {
	readonly kind: "Properties";
	readonly entries: readonly (readonly [string, string])[];
};
/** A callout (a quote starting with `[!kind]`): the core's lower-cased kind, its title, and whether it was written open (`-` closes it; `null` when not said). */
export type CalloutKind = {
	readonly kind: "Callout";
	readonly callout: string;
	readonly title: string;
	readonly open: boolean | null;
};
/** A formula: `display` stands alone; `text` the TeX between its delimiters. */
export type MathKind = { readonly kind: "Math"; readonly display: boolean; readonly text: string };

/** Where a link leads, as the core resolved it: a note and its heading, a picture of the library, the web, several notes a short wiki link names, or nothing. */
export type Destination =
	| { readonly kind: "Local"; readonly file: string; readonly fragment: string }
	| { readonly kind: "Asset"; readonly path: string }
	| { readonly kind: "External"; readonly url: string }
	| { readonly kind: "Choices"; readonly candidates: readonly string[]; readonly fragment: string }
	| { readonly kind: "Missing" };

/** The page's `tree` as the nodes it are: the core's node JSON is this file's shape, which the contract keeps `unknown` as data. */
export function treeOf(tree: unknown): TreeNode {
	return tree as TreeNode;
}
