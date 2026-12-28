// The index (`Index`): above, the search (`search.tsx`); under it, the library's notes as a tree (`index-tree.tsx`: Elanor's
// `FileTree`, folders by the core's `/`-joined paths, the note shown as the current row, each note a link to its page),
// filtered by the search's words to the notes `files` answers; at its foot, how many notes the library holds and whether all
// are read. A column beside the article on a desktop, a drawer's content on a phone (`inSheet`).

import { FileTree } from "@earendil-works/elanor-react";
import { appendedPath, pathParts } from "@earendil-works/pi-roam/v1";
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { useCallback, useMemo } from "react";
import { messages } from "../messages.ts";
import type { FilesAnswer } from "./answers.ts";
import styles from "./library.module.css";
import { pageSpot } from "./library-route.ts";
import { SearchPanel } from "./search.tsx";
import type { SpotHref } from "./use-spot-href.ts";

/** What the index draws with: the reader's Read and the search's words, the notes matching them, the note shown, and the catalog's count. */
export function Index({
	read,
	q,
	onQ,
	focus,
	files,
	current,
	href,
	fileCount,
	partial,
	inSheet,
}: {
	readonly read: Parameters<typeof SearchPanel>[0]["read"];
	readonly q: string;
	readonly onQ: (q: string) => void;
	readonly focus: number;
	readonly files: FilesAnswer | undefined;
	readonly current: string | undefined;
	readonly href: SpotHref;
	readonly fileCount: number;
	readonly partial: boolean;
	readonly inSheet: boolean;
}) {
	const { t } = useMessages(messages);
	return (
		<nav aria-label={t("index")} className={inSheet ? styles.indexInSheet : styles.index} data-jreb-index="">
			<SearchPanel files={files} focus={focus} href={href} onQ={onQ} q={q} read={read} />
			<NotesTree current={current} files={files} href={href} />
			<p className={styles.indexNote} data-jreb-count="">
				{partial ? t("partialCount", fileCount) : t("count", fileCount)}
			</p>
		</nav>
	);
}

/** The notes `files` answers as a tree, the note shown current, each note a link to its page. */
function NotesTree({
	files,
	current,
	href,
}: {
	readonly files: FilesAnswer | undefined;
	readonly current: string | undefined;
	readonly href: SpotHref;
}) {
	const { t } = useMessages(messages);
	const items = useMemo(() => itemsOf(files?.results.map((note) => note.file) ?? []), [files]);
	// One function while what a row draws with stays: the tree renders only the rows whose node changed.
	const row = useCallback(
		({ node }: { readonly node: Folder | Item }) =>
			"children" in node ? (
				<FileTree.Item data-jreb-folder={node.id}>
					<FileTree.ItemIcon />
					<FileTree.ItemLabel>{node.name}</FileTree.ItemLabel>
				</FileTree.Item>
			) : (
				// biome-ignore lint/a11y/useAnchorContent: the item's children render into the anchor.
				<FileTree.Item data-jreb-note={node.id} render={<a href={href(pageSpot(node.id))} />}>
					<FileTree.ItemIcon />
					<FileTree.ItemLabel>{node.name}</FileTree.ItemLabel>
				</FileTree.Item>
			),
		[href],
	);
	if (files === undefined) return null;
	if (items.length === 0)
		return (
			<p className={styles.indexNote} data-jreb-index-empty="">
				{t("noMatches")}
			</p>
		);
	return (
		<FileTree.Root aria-label={t("index")} currentId={current ?? null} items={items}>
			{row}
		</FileTree.Root>
	);
}

/** A note of the tree: a leaf named by its path. */
type Item = { readonly id: string; readonly name: string };
/** A folder of the tree: its name, its path (its id), and what it holds in the order the core lists it. */
type Branch = { readonly name: string; readonly path: string; readonly children: Map<string, Branch | Item> };
/** A folder's node of the tree (Elanor's `FileTreeNode`): children present, even none. */
type Folder = Item & { readonly children: readonly (Folder | Item)[] };

/** The notes `files` as a tree of folders and notes, in the order the core lists them. */
function itemsOf(files: readonly string[]): readonly (Folder | Item)[] {
	const root: Branch = { name: "", path: "", children: new Map() };
	for (const file of files) {
		// A note's path is the core's: names below the library's folder joined by `/`, taken apart by the full-path rules.
		const names = pathParts(appendedPath("/", file) ?? "/")?.names ?? [];
		let at = root;
		for (const name of names.slice(0, -1)) {
			let branch = at.children.get(name);
			if (branch === undefined || !("children" in branch)) {
				branch = { name, path: at.path === "" ? name : `${at.path}/${name}`, children: new Map() };
				at.children.set(name, branch);
			}
			at = branch;
		}
		const name = names.at(-1);
		if (name !== undefined) at.children.set(name, { id: file, name });
	}
	const items = (at: Branch): (Folder | Item)[] =>
		[...at.children.values()].map((child) =>
			"children" in child ? { id: child.path, name: child.name, children: items(child) } : child,
		);
	return items(root);
}
