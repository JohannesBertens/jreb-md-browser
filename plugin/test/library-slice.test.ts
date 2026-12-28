// The core's spans into a note's text (`library/slice.ts`) over the golden answers (`test/golden/`): a span cut out of the
// source by bytes (a heading's text, a paragraph with a non-ASCII character), the plain text of what a node holds, and a
// search hit's bytes marked inside the `Text` nodes it lies in (the hit of "a special phrase" lies in three `Text` nodes: the
// words around the bold word, and the bold word itself), at the page's revision alone, never where the pieces would not join
// back.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { it } from "node:test";
import { marked, overlaps, plainText, sliceSource } from "../library/slice.ts";
import { type TextKind, type TreeNode, treeOf } from "../library/tree.ts";
import { NoteText } from "../own.ts";

const GOLDEN = new URL("./golden/", import.meta.url);
const documents: Record<string, { source: string; tree: unknown; revision: number }> = JSON.parse(
	readFileSync(new URL("document.json", GOLDEN), "utf8"),
);
const search: { results: { file: string; start: number; end: number; revision: number }[] } = JSON.parse(
	readFileSync(new URL("search.json", GOLDEN), "utf8"),
);
const guide = documents["notes/Guide.md"];
const text = new NoteText(guide.source);
const tree = treeOf(guide.tree);

/** Every node of the tree, in document order. */
function nodesOf(node: TreeNode, into: TreeNode[] = []): TreeNode[] {
	into.push(node);
	for (const child of node.children) nodesOf(child, into);
	return into;
}

/** The `Text` nodes of the tree, in document order, with their spans. */
function texts(): (TextKind & { readonly span: readonly [number, number] })[] {
	return nodesOf(tree).flatMap((node) =>
		typeof node.kind !== "string" && node.kind.kind === "Text" ? [{ ...node.kind, span: node.span }] : [],
	);
}

it("cuts a span out of the source by bytes", () => {
	const guideHeading = tree.children.find(
		(node) => typeof node.kind !== "string" && node.kind.kind === "Heading" && node.kind.id === "guide",
	);
	assert.ok(guideHeading !== undefined);
	assert.equal(plainText(guideHeading.children), "Guide");
	const [headingText] = texts();
	assert.equal(sliceSource(text, headingText.span), "Guide");
	// 東京 and the emoji are three and eleven bytes: the span of their paragraph cuts them whole.
	const cafe = texts().find((node) => node.text.includes("東京"));
	assert.ok(cafe !== undefined);
	assert.equal(sliceSource(text, cafe.span), "This Café has 東京 and 👩‍💻.");
});

it("spells what nodes hold as plain text", () => {
	const link = nodesOf(tree).find((node) => typeof node.kind !== "string" && node.kind.kind === "Ref");
	assert.ok(link !== undefined);
	assert.equal(plainText(link.children), "Return home");
	const fence = nodesOf(tree).find((node) => typeof node.kind !== "string" && node.kind.kind === "Fence");
	assert.ok(fence !== undefined);
	assert.match(plainText([fence]), /^flowchart LR\n/);
});

it("marks a hit's bytes inside the text nodes it lies in", () => {
	const [hit] = search.results;
	assert.equal(hit.file, "notes/Guide.md");
	const inHit = texts().filter((node) => overlaps(node.span, [hit.start, hit.end]));
	assert.equal(inHit.length, 3);
	const [before, bold, after] = inHit.map((node) => marked(text, node.span, node.text, hit, guide.revision));
	assert.deepEqual(before, ["Second target with ", { hit: "a " }]);
	assert.deepEqual(bold, [{ hit: "special" }]);
	assert.deepEqual(after, [{ hit: " phrase" }, " and AT"]);
	// A hit of another catalog revision marks nothing.
	assert.deepEqual(marked(text, inHit[0].span, inHit[0].text, hit, guide.revision + 1), ["Second target with a "]);
});

it("marks nothing where the pieces would not join back", () => {
	// A hit inside the entity `&amp;` (bytes 309..314): its pieces decoded apart are not the node's text.
	const entity = texts().find((node) => node.text === "&");
	assert.ok(entity !== undefined);
	assert.deepEqual(
		marked(text, entity.span, entity.text, { revision: guide.revision, start: 310, end: 313 }, guide.revision),
		["&"],
	);
});
