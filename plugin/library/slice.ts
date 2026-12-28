// The core's spans into a note's text: a node's span cut out of the source by bytes, the plain text of what a node holds
// (a link's label, a picture's description, a column's width), and a search hit's bytes marked inside a `Text` or `Code`
// node. The spans count bytes of the note's UTF-8 and strings count UTF-16 code units: `NoteText` (`own.ts`) maps between
// them. A node's text is the source decoded (escapes and entities resolved), so a hit's bytes are cut out of the source
// and each piece decoded apart; where the pieces do not join back to the node's text (a hit that splits an entity), the
// node shows as it is, unmarked.

import type { NoteText } from "../own.ts";
import type { Span, TreeNode } from "./tree.ts";

/** A search hit as the address names it: the catalog revision it was found at, and its bytes in the note. */
export type HitSpan = { readonly revision: number; readonly start: number; readonly end: number };

/** The source from byte `start` to byte `end` of a span the core answered, decoded. */
export function sliceSource(text: NoteText, span: Span): string {
	return text.slice(span[0], span[1]);
}

/** What `nodes` hold as plain text, as the core's own `Node::text` spells it: text and code as written, a formula with its delimiters, a break as a space, the rest through its children. */
export function plainText(nodes: readonly TreeNode[]): string {
	return nodes
		.map((node) => {
			const { kind } = node;
			if (typeof kind === "string") return plainText(node.children);
			switch (kind.kind) {
				case "Text":
				case "Code":
					return kind.text;
				case "Math":
					return kind.display ? `$${kind.text}$$` : `$${kind.text}$`;
				case "Break":
					return " ";
				default:
					return plainText(node.children);
			}
		})
		.join("");
}

/** A text node's span with a hit in it: its text in pieces, the hit's own marked; or the text as it is when no hit is in it or the pieces do not join back. */
export type Marked = readonly (string | { readonly hit: string })[];

/** `span`'s text (a `Text` or `Code` node's, `decoded`) in pieces around `hit`, a search hit's bytes (its revision the page's, or it is not marked). */
export function marked(
	text: NoteText,
	span: Span,
	decoded: string,
	hit: HitSpan | undefined,
	revision: number,
): Marked {
	if (hit === undefined || hit.revision !== revision) return [decoded];
	const [start, end] = span;
	const [from, to] = [Math.max(start, hit.start), Math.min(end, hit.end)] as Span;
	if (!overlaps(span, [hit.start, hit.end])) return [decoded];
	const before = sliceSource(text, [start, from]);
	const inside = sliceSource(text, [from, to]);
	const after = sliceSource(text, [to, end]);
	// Decoded apart, the pieces may differ from the node's text (a hit inside an entity): then nothing is marked.
	if (before + inside + after !== decoded) return [decoded];
	// A hit at a span's edge leaves an empty piece out.
	return [before, { hit: inside }, after].filter((piece) => typeof piece !== "string" || piece !== "");
}

/** Whether `span` and `hit` share a byte (one that ends where the other starts does not). */
export function overlaps(span: Span, hit: Span): boolean {
	return span[0] < hit[1] && hit[0] < span[1];
}
