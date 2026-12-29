// The editor's preview (`Preview`): the draft as the core parses it (`useDraftPreview`, after a typing pause), drawn by the
// note's renderer with its links inert (following a link is reading's), in a scroller of its own that follows the source:
// the line the person is at (the caret's, or the first visible one) is found in the draft by its bytes, and the block
// starting at or before them is brought to the preview's top. The page before a newer text's answer stays drawn meanwhile.

import { ErrorLine } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useMemo, useRef } from "react";
import { NoteText } from "../own.ts";
import { type Edit, type Read, useDraftPreview } from "./answers.ts";
import styles from "./edit.module.css";
import { NoteBody, taskNumbers } from "./note-body.tsx";
import type { ArticleTarget, Drawing } from "./render-node.tsx";
import { type TreeNode, treeOf } from "./tree.ts";

/** The draft `text` of `file` as it renders, following `line`. */
export function Preview({
	edit,
	read,
	target,
	file,
	text,
	line,
}: {
	readonly edit: Edit | undefined;
	readonly read: Read | undefined;
	readonly target: ArticleTarget;
	readonly file: string;
	readonly text: string;
	readonly line: number;
}) {
	const preview = useDraftPreview(edit, file, text);
	const scroller = useRef<HTMLDivElement>(null);
	const page = preview.page;
	const tree = useMemo(() => (page === undefined ? undefined : treeOf(page.tree)), [page]);
	const drawing = useMemo<Drawing | undefined>(() => {
		if (page === undefined) return undefined;
		const note = new NoteText(page.source);
		return {
			text: note,
			revision: page.revision,
			hit: undefined,
			tasks: taskNumbers(treeOf(page.tree)),
			target,
			read,
			links: "inert",
			scrollTo: (to) => {
				const attribute = to.kind === "footnote" ? "data-jreb-footnote" : "data-jreb-footref";
				scroller.current
					?.querySelector(`[${attribute}="${CSS.escape(to.id)}"]`)
					?.scrollIntoView({ block: "start" });
			},
		};
	}, [page, target, read]);
	// The block the person is at, brought to the top when the line or the page changes.
	useEffect(() => {
		const element = scroller.current;
		const content = element?.firstElementChild ?? null;
		if (element === null || content === null || tree === undefined) return;
		const block = blockAt(tree, lineStart(text, line));
		if (block === undefined) return;
		const shown = element.querySelector(`[data-jreb-block="${block}"]`);
		if (shown === null) return;
		element.scrollTop = shown.getBoundingClientRect().top - content.getBoundingClientRect().top;
	}, [line, tree, text]);
	if (preview.error !== undefined && page === undefined) return <ErrorLine text={preview.error} />;
	if (drawing === undefined || tree === undefined)
		return (
			<p className={styles.standing} data-jreb-preview-loading="">
				…
			</p>
		);
	return (
		<div
			className={styles.previewScroller}
			data-jreb-preview=""
			data-stale={preview.stale ? "" : undefined}
			ref={scroller}
			tabIndex={-1}
		>
			<div className={styles.previewContent}>
				<NoteBody drawing={drawing} tree={tree} />
				{preview.error === undefined ? null : <ErrorLine text={preview.error} />}
			</div>
		</div>
	);
}

/** The byte where 1-based `line` of `text` starts (the text's end past its last line). */
function lineStart(text: string, line: number): number {
	const note = new NoteText(text);
	let unit = 0;
	for (let counted = 1; counted < line && unit < text.length; counted++) {
		const next = text.indexOf("\n", unit);
		if (next < 0) break;
		unit = next + 1;
	}
	return note.byteAt(unit);
}

/** The top-level block starting at or before byte `offset` (the last one). */
function blockAt(tree: TreeNode, offset: number): number | undefined {
	let found: number | undefined;
	for (const block of tree.children) {
		if (block.span[0] > offset) break;
		found = block.span[0];
	}
	return found;
}
