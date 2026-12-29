// The article's nodes drawn (`RenderNode`): the core's tree, one node at a time. Inline content and structure are the
// plugin's own, drawn with Elanor's Markdown components (`markdownComponents`, the ones `<Markdown>` renders, so the
// article has the page's one look) around what the core resolved: links by their destination (`ref-node.tsx`), headings by
// the core's ids (the outline and `h/<id>` scroll to them), the front matter's properties before the text, callouts,
// footnotes, and a search hit marked where its bytes are. Fenced code, formulas and Mermaid go through those same components
// to the page's engines (shiki, KaTeX, pele), straight from the tree: no slice is ever parsed again, so no reference
// definition needs appending. Memoized: a node draws again only when it or what it is drawn with changes.

import { type MarkdownComponents, markdownComponents } from "@earendil-works/elanor-markdown/react";
import { Heading, InlineCode } from "@earendil-works/elanor-react";
import type { Target } from "@earendil-works/pi-roam/v1/web";
import { memo, type ReactNode } from "react";
import type { NoteText } from "../own.ts";
import type { Read } from "./answers.ts";
import styles from "./article.module.css";
import { RefNode } from "./ref-node.tsx";
import { type HitSpan, marked, plainText } from "./slice.ts";
import type { Align, TreeNode } from "./tree.ts";

/** Elanor's Markdown components, the ones an article's blocks are drawn with. */
const C: MarkdownComponents = markdownComponents;

/** A column's alignment as the table components take it (`null` sets none). */
const ALIGN: Record<Align, "start" | "center" | "end" | null> = {
	default: null,
	left: "start",
	center: "center",
	right: "end",
};

/** The thing the article is a view of, as links name it. */
export type ArticleTarget = Extract<Target, { readonly kind: "thing" }>;

/** What the nodes are drawn with: the page's text (its spans cut by bytes) and revision, the hit to mark (found at that revision), the task items' numbers by their marker's byte, the thing links name, a picture's address, whether links are live, and the article's own scroll. */
export type Drawing = {
	readonly text: NoteText;
	readonly revision: number;
	readonly hit: HitSpan | undefined;
	readonly tasks: ReadonlyMap<number, number>;
	readonly target: ArticleTarget;
	/** The library's Read, for a picture's signed address. */
	readonly read: Read | undefined;
	/** Whether links go somewhere (`live`, the article) or are text (`inert`, a preview of a draft). */
	readonly links: "live" | "inert";
	/** Scrolls the article to one of its own: a footnote's definition, or the text referring to it. */
	readonly scrollTo: (to: { readonly kind: "footnote" | "reference"; readonly id: string }) => void;
};

/** One node of the article. */
export const RenderNode = memo(function RenderNode({
	node,
	drawing,
}: {
	readonly node: TreeNode;
	readonly drawing: Drawing;
}): ReactNode {
	const { kind } = node;
	if (typeof kind === "string") return <Marker drawing={drawing} name={kind} node={node} />;
	switch (kind.kind) {
		case "Heading":
			return (
				<Heading className={styles.heading} data-jreb-heading={kind.id} level={kind.level} size={kind.level}>
					<Children drawing={drawing} nodes={node.children} />
				</Heading>
			);
		case "Text":
			return <Text drawing={drawing} node={node} text={kind.text} />;
		case "Break":
			return kind.hard ? <C.break /> : " ";
		case "List":
			return (
				<C.list loose={loose(node)} ordered={kind.start !== null} start={kind.start ?? 1}>
					<Children drawing={drawing} nodes={node.children} />
				</C.list>
			);
		case "Task":
			return null;
		case "Code":
			return (
				<InlineCode data-jreb-code="" data-reveal="with-next">
					<Text drawing={drawing} node={node} text={kind.text} />
				</InlineCode>
			);
		case "Fence": {
			const code = plainText(node.children);
			// A ```math block is a formula; Mermaid a diagram; the rest code, highlighted by the page's engine.
			if (kind.text === "math") return <C.math layout="display" tex={code} />;
			if (kind.text === "mermaid") return <C.diagram source={code} />;
			return <C.codeBlock code={code} language={kind.text === "" ? null : kind.text} open={false} />;
		}
		case "Table":
			return <Table drawing={drawing} node={node} />;
		case "Anchor":
			return <span className={styles.anchor} data-jreb-anchor={kind.id} />;
		case "Ref":
			return (
				<RefNode drawing={drawing} label={plainText(node.children)} ref={kind}>
					<Children drawing={drawing} nodes={node.children} />
				</RefNode>
			);
		case "Footnote":
			return (
				<div className={styles.footnote} data-jreb-footnote={kind.id} role="doc-footnote">
					{kind.number === null ? null : <span className={styles.footnoteNumber}>{kind.number}</span>}
					<Children drawing={drawing} nodes={node.children} />
				</div>
			);
		case "FootRef":
			return (
				<sup className={styles.footnoteRef}>
					<button
						className={styles.footnoteButton}
						data-jreb-footref={kind.id}
						onClick={() => drawing.scrollTo({ kind: "footnote", id: kind.id })}
						type="button"
					>
						{kind.number}
					</button>
				</sup>
			);
		case "Properties":
			return (
				<dl className={styles.properties} data-jreb-properties="">
					{kind.entries.map(([key, value]) => (
						<div className={styles.property} key={key}>
							<dt className={styles.propertyKey}>{key}</dt>
							<dd className={styles.propertyValue}>{value}</dd>
						</div>
					))}
				</dl>
			);
		case "Callout":
			return (
				<aside
					className={styles.callout}
					data-jreb-callout={kind.callout}
					data-open={kind.open === false ? undefined : ""}
				>
					{kind.open === false ? (
						<details>
							<summary className={styles.calloutTitle}>{kind.title}</summary>
							<Children drawing={drawing} nodes={node.children} />
						</details>
					) : (
						<>
							<p className={styles.calloutTitle}>{kind.title}</p>
							<Children drawing={drawing} nodes={node.children} />
						</>
					)}
				</aside>
			);
		case "Math":
			return <C.math layout={kind.display ? "display" : "inline"} tex={kind.text} />;
		default:
			return null;
	}
});

/** A childless marker: the root, a block, emphasis, or a table's or a definition list's part. */
function Marker({
	name,
	node,
	drawing,
}: {
	readonly name: string;
	readonly node: TreeNode;
	readonly drawing: Drawing;
}): ReactNode {
	switch (name) {
		case "Root":
			return <Children drawing={drawing} nodes={node.children} />;
		case "Paragraph":
			return (
				<C.paragraph>
					<Children drawing={drawing} nodes={node.children} />
				</C.paragraph>
			);
		case "Rule":
			return <C.thematicBreak />;
		case "Quote":
			return (
				<C.blockquote>
					<Children drawing={drawing} nodes={node.children} />
				</C.blockquote>
			);
		case "Item": {
			// A task item's marker is its first child; its number is the article's, so a ticked box keeps its state.
			const marker = taskOf(node);
			const index = marker === undefined ? undefined : drawing.tasks.get(marker.start);
			return (
				<C.listItem task={marker !== undefined && index !== undefined ? { checked: marker.checked, index } : null}>
					<Children drawing={drawing} nodes={marker === undefined ? node.children : node.children.slice(1)} />
				</C.listItem>
			);
		}
		case "Bold":
			return (
				<C.strong>
					<Children drawing={drawing} nodes={node.children} />
				</C.strong>
			);
		case "Italic":
			return (
				<C.emphasis>
					<Children drawing={drawing} nodes={node.children} />
				</C.emphasis>
			);
		case "Strike":
			return (
				<C.strikethrough>
					<Children drawing={drawing} nodes={node.children} />
				</C.strikethrough>
			);
		case "Definition":
			return (
				<dl className={styles.definitions}>
					<Children drawing={drawing} nodes={node.children} />
				</dl>
			);
		case "Term":
			return (
				<dt>
					<Children drawing={drawing} nodes={node.children} />
				</dt>
			);
		case "Description":
			return (
				<dd>
					<Children drawing={drawing} nodes={node.children} />
				</dd>
			);
		// A table's head, rows and cells are drawn by the table.
		default:
			return null;
	}
}

/** A `Text` or `Code` node: its text, the hit's bytes marked when they lie in it. */
function Text({
	node,
	text,
	drawing,
}: {
	readonly node: TreeNode;
	readonly text: string;
	readonly drawing: Drawing;
}): ReactNode {
	const pieces = marked(drawing.text, node.span, text, drawing.hit, drawing.revision);
	const [first] = pieces;
	if (pieces.length === 1 && typeof first === "string") return first;
	return pieces.map((piece) =>
		typeof piece === "string" ? (
			piece
		) : (
			<mark className={styles.hit} data-jreb-hit="" key="hit">
				{piece.hit}
			</mark>
		),
	);
}

/** A table: its head row and its rows, each cell's content inline and aligned as the delimiter row said, a column as wide as its widest text. */
function Table({ node, drawing }: { readonly node: TreeNode; readonly drawing: Drawing }): ReactNode {
	const { align } = node.kind as { readonly kind: "Table"; readonly align: readonly Align[] };
	const [head, ...rows] = node.children;
	const widths = columnWidths([head, ...rows].filter((row) => row !== undefined));
	const cells = (row: TreeNode, as: boolean) =>
		row.children.map((cell, column) => (
			<C.tableCell
				align={ALIGN[align[column] ?? "default"]}
				column={column}
				columnWidth={widths[column] ?? 0}
				head={as}
				key={cell.span[0]}
			>
				<Children drawing={drawing} nodes={cell.children} />
			</C.tableCell>
		));
	return (
		<C.table
			body={rows.map((row) => (
				<C.tableRow head={false} key={row.span[0]}>
					{cells(row, false)}
				</C.tableRow>
			))}
			head={
				head === undefined ? null : (
					<C.tableRow head key={head.span[0]}>
						{cells(head, true)}
					</C.tableRow>
				)
			}
		/>
	);
}

/** Each column's widest text, in characters (the table components measure a column in `ch`). */
function columnWidths(rows: readonly TreeNode[]): number[] {
	const widths: number[] = [];
	for (const row of rows)
		row.children.forEach((cell, column) => {
			widths[column] = Math.max(widths[column] ?? 0, [...plainText(cell.children)].length);
		});
	return widths;
}

/** Whether a list is loose (its items hold paragraphs, which the components space) or tight (their content is inline). */
function loose(node: TreeNode): boolean {
	return node.children.some((item) => item.children.some((child) => child.kind === "Paragraph"));
}

/** `nodes` in order, each by its own component. */
function Children({ nodes, drawing }: { readonly nodes: readonly TreeNode[]; readonly drawing: Drawing }): ReactNode {
	return nodes.map((node) => <RenderNode drawing={drawing} key={node.span[0]} node={node} />);
}

/** A task item's marker (`Task`), a list item's first child when it has one: whether it is ticked, and its byte. */
function taskOf(item: TreeNode): { readonly checked: boolean; readonly start: number } | undefined {
	const first = item.children[0];
	if (first === undefined || typeof first.kind === "string" || first.kind.kind !== "Task") return undefined;
	return { checked: first.kind.checked, start: first.span[0] };
}
