// The kind's answers the view draws, each a load: a page (`page`), the notes (`files`), a search's hits or a note's
// backlinks (`search`), the link graph (`graph`), a picture's address (`asset`); and the editor's: a draft (`draft`) and
// a draft's preview (`useDraftPreview`, after a typing pause). A load is asked through the view's action (`overlap`: a later ask may
// overlap an earlier one, and only the latest answer shows), asked again when what it asks about changes (the note, the
// words, the catalog's revision), and stands as loading, failed (the refusal's words) or ready. A method's answer shown
// from an effect is stale at once in a page that follows state; these answers follow nothing but the catalog, whose
// `revision` the view reads, so a page keyed on the revision is never staler than the catalog it was parsed against.

import type { Context, Static } from "@earendil-works/pi-roam/v1";
import { type Access, useAction } from "@earendil-works/pi-roam/v1/web";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { Draft, Graph, LibraryKind, Page, Scope as ScopeSchema, SearchResults } from "../contract.ts";

/** A graph's scope: one of the contract's `Scope` literals. */
type Scope = Static<typeof ScopeSchema>;

/** The library's Read, as the view acts on it. */
export type Read = Access<typeof LibraryKind.contract, "read">;
/** The library's Edit, as the editor acts on it. */
export type Edit = Access<typeof LibraryKind.contract, "edit">;

/** A page as `page` answers it: the note's source, outline, tree, footnote spans and length. */
export type PageAnswer = Static<typeof Page>;
/** The notes `files` answers for words: their paths, and whether more were cut. */
export type FilesAnswer = { readonly results: readonly { readonly file: string }[]; readonly truncated: boolean };
/** A search's answer: the hits with their bytes, and what was cut, skipped or missing. */
export type SearchAnswer = Static<typeof SearchResults>;
/** One hit: the note, its excerpt, its bytes and the catalog revision it was found at. */
export type HitAnswer = SearchAnswer["results"][number];
/** The link graph as `graph` answers it. */
export type GraphAnswer = Static<typeof Graph>;
/** A node of the graph. */
export type GraphNodeAnswer = GraphAnswer["nodes"][number];

/** How a load stands: asked and not answered, refused (its words), or answered. */
export type Load<T> =
	| { readonly kind: "loading" }
	| { readonly kind: "failed"; readonly error: string }
	| { readonly kind: "ready"; readonly value: T };

/** A load's ask: the method called through the reader's access (Read, or Edit which gives Read), through the context the action gives. */
export type Ask<T, A extends Read = Read> = (access: A, ctx: Context) => Promise<T>;

/** The page of `file` (nothing asked for none), asked again at another catalog revision. */
export function usePage(read: Read | undefined, file: string | undefined, revision: number): Load<PageAnswer> {
	const ask = useMemo(
		() => (file === undefined ? undefined : (read: Read, ctx: Context) => read.page({ file }, ctx)),
		[file],
	);
	return useAnswer(read, `page:${revision}:${file ?? ""}`, ask);
}

/** The notes whose path matches `q` (every note for no words). */
export function useFiles(read: Read | undefined, q: string, revision: number): Load<FilesAnswer> {
	const ask = useCallback<Ask<FilesAnswer>>((read, ctx) => read.files({ q }, ctx), [q]);
	return useAnswer(read, `files:${revision}:${q}`, ask);
}

/** The hits of `q` across the notes (nothing asked for no words). */
export function useSearch(read: Read | undefined, q: string): Load<SearchAnswer> {
	const ask = useMemo(() => (q === "" ? undefined : (read: Read, ctx: Context) => read.search({ q }, ctx)), [q]);
	return useAnswer(read, `search:${q}`, ask);
}

/** The notes linking to `file` (nothing asked for none). */
export function useBacklinks(read: Read | undefined, file: string | undefined): Load<SearchAnswer> {
	const ask = useMemo(
		() =>
			file === undefined ? undefined : (read: Read, ctx: Context) => read.search({ q: "", backlinks: file }, ctx),
		[file],
	);
	return useAnswer(read, `backlinks:${file ?? ""}`, ask);
}

/** A note's draft as `draft` answers it: the file's text with LF, the tag a save hands back, and whether the file uses CRLF. */
export type DraftAnswer = Static<typeof Draft>;

/** How a preview of a draft stands: the last page the core answered (drawn while a newer text is parsed), the refusal's words when it refused the text, and whether the page is of the text shown. */
export type DraftPreview = {
	readonly page: PageAnswer | undefined;
	readonly error: string | undefined;
	readonly stale: boolean;
};

/** The file's draft, asked once (nothing asked for none). */
export function useDraft(edit: Edit | undefined, file: string | undefined): Load<DraftAnswer> {
	const ask = useMemo(
		() => (file === undefined ? undefined : (edit: Edit, ctx: Context) => edit.draft({ file }, ctx)),
		[file],
	);
	return useAnswer(edit, `draft:${file ?? ""}`, ask);
}

/** How long after the last keystroke the draft is parsed for the preview. */
export const PREVIEW_PAUSE_MS = 200;

/** The preview of `text` (the draft of `file`), asked `PREVIEW_PAUSE_MS` after the last change: the latest text's answer alone shows, the page before it drawn until then. */
export function useDraftPreview(edit: Edit | undefined, file: string, text: string): DraftPreview {
	const { overlap } = useAction(edit);
	const [state, setState] = useState<{ readonly text: string; readonly page?: PageAnswer; readonly error?: string }>({
		text,
	});
	useEffect(() => {
		if (edit === undefined) return;
		let current = true;
		const timer = window.setTimeout(() => {
			void overlap((ctx) => edit.preview({ file, text }, ctx)).then((result) => {
				if (!current) return;
				setState({ text, ...(result.kind === "done" ? { page: result.value } : { error: result.error }) });
			});
		}, PREVIEW_PAUSE_MS);
		return () => {
			current = false;
			window.clearTimeout(timer);
		};
	}, [edit, file, text, overlap]);
	return { page: state.page, error: state.error, stale: state.text !== text };
}

/** A picture's address to load it by (`asset`: the route's address signed for the reader, for an hour) and its type. */
export type PictureAnswer = { readonly url: string; readonly mime: string };

/** The address of picture `path` of the library, asked once per page (a page open an hour shows a later re-fetch broken). */
export function usePicture(read: Read | undefined, path: string): Load<PictureAnswer> {
	const ask = useMemo(() => (read: Read, ctx: Context) => read.asset({ path }, ctx), [path]);
	return useAnswer(read, `asset:${path}`, ask);
}

/** The link graph around `file` in `scope`, filtered by `q`. */
export function useGraph(read: Read | undefined, file: string | undefined, scope: Scope, q: string): Load<GraphAnswer> {
	const ask = useCallback<Ask<GraphAnswer>>((read, ctx) => read.graph({ file, scope, q }, ctx), [file, scope, q]);
	return useAnswer(read, `graph:${file ?? ""}:${scope}:${q}`, ask);
}

/**
 * `ask`'s answer for `key`, as a load: asked in an effect when `read`, `key` or `ask` change (never for `ask` left out:
 * loading), the latest ask's answer alone shown, the view's action carrying its context. The load shows loading until the
 * answer for the current `key` is in, never an earlier key's.
 */
function useAnswer<T, A extends Read>(access: A | undefined, key: string, ask: Ask<T, A> | undefined): Load<T> {
	const { overlap } = useAction(access);
	const [state, setState] = useState<{ readonly access: A; readonly key: string; readonly load: Load<T> }>();
	useEffect(() => {
		if (access === undefined || ask === undefined) return;
		let current = true;
		void overlap((ctx) => ask(access, ctx)).then((result) => {
			if (!current) return;
			setState({
				access,
				key,
				load:
					result.kind === "done"
						? { kind: "ready", value: result.value }
						: { kind: "failed", error: result.error },
			});
		});
		return () => {
			current = false;
		};
	}, [access, key, ask, overlap]);
	return state?.key === key && state.access === access ? state.load : { kind: "loading" };
}
