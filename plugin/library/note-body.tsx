// A note's body drawn from the core's tree (`NoteBody`): the tree's blocks under Elanor's prose root (`MarkdownRoot`, the
// page's one look), each top-level block wrapped and marked with the byte it starts at (`data-jreb-block`), so a place in
// the source (a line of a draft) finds the block that shows it. Shared by the article (`article.tsx`) and the editor's
// preview (`preview.tsx`); its root carries the UI typeface throughout (the `.note` rules of `article.module.css`), so
// both read alike. Memoized: drawn again only when the tree or what it is drawn with changes.

import { MarkdownRoot } from "@earendil-works/elanor-markdown/react";
import { memo } from "react";
import styles from "./article.module.css";
import { type Drawing, RenderNode } from "./render-node.tsx";
import type { TreeNode } from "./tree.ts";

/** The note's text, its blocks each marked by the byte they start at. */
export const NoteBody = memo(function NoteBody({
	tree,
	drawing,
}: {
	readonly tree: TreeNode;
	readonly drawing: Drawing;
}) {
	return (
		<div className={styles.note} data-jreb-note-body="">
			<MarkdownRoot>
				{tree.children.map((block) => (
					<div data-jreb-block={block.span[0]} key={block.span[0]}>
						<RenderNode drawing={drawing} node={block} />
					</div>
				))}
			</MarkdownRoot>
		</div>
	);
});

/** The task items' numbers in document order, by their marker's byte (the checkbox components keep state by them). */
export function taskNumbers(tree: TreeNode): ReadonlyMap<number, number> {
	const numbers = new Map<number, number>();
	let index = 0;
	const visit = (node: TreeNode) => {
		if (typeof node.kind !== "string" && node.kind.kind === "Task") numbers.set(node.span[0], index++);
		node.children.forEach(visit);
	};
	visit(tree);
	return numbers;
}
