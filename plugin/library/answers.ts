// The kind's answers the view draws, each a load: a page (`page`), the notes (`files`), a search's hits or a note's
// backlinks (`search`), and the link graph (`graph`). A load is asked through the view's action (`overlap`: a later ask may
// overlap an earlier one, and only the latest answer shows), asked again when what it asks about changes (the note, the
// words, the catalog's revision), and stands as loading, failed (the refusal's words) or ready. A method's answer shown
// from an effect is stale at once in a page that follows state; these answers follow nothing but the catalog, whose
// `revision` the view reads, so a page keyed on the revision is never staler than the catalog it was parsed against.

import type { Context, Static } from "@earendil-works/pi-roam/v1";
import { type Access, useAction } from "@earendil-works/pi-roam/v1/web";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { Graph, LibraryKind, Page, Scope as ScopeSchema, SearchResults } from "../contract.ts";

/** A graph's scope: one of the contract's `Scope` literals. */
type Scope = Static<typeof ScopeSchema>;

/** The library's Read, as the view acts on it. */
export type Read = Access<typeof LibraryKind.contract, "read">;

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

/** A load's ask: the method called as the reader, through the context the action gives. */
export type Ask<T> = (read: Read, ctx: Context) => Promise<T>;

/** The page of `file` (nothing asked for none), asked again at another catalog revision. */
export function usePage(read: Read | undefined, file: string | undefined, revision: number): Load<PageAnswer> {
	const ask = useMemo(
		() => (file === undefined ? undefined : (read: Read, ctx: Context) => read.page({ file }, ctx)),
		[file],
	);
	return useAnswer(read, `page:${revision}:${file ?? ""}`, ask);
}

/** The notes whose path matches `q` (every note for no words). */
export function useFiles(read: Read | undefined, q: string): Load<FilesAnswer> {
	const ask = useCallback<Ask<FilesAnswer>>((read, ctx) => read.files({ q }, ctx), [q]);
	return useAnswer(read, `files:${q}`, ask);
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
function useAnswer<T>(read: Read | undefined, key: string, ask: Ask<T> | undefined): Load<T> {
	const { overlap } = useAction(read);
	const [state, setState] = useState<{ readonly key: string; readonly load: Load<T> }>();
	useEffect(() => {
		if (read === undefined || ask === undefined) return;
		let current = true;
		void overlap((ctx) => ask(read, ctx)).then((result) => {
			if (!current) return;
			setState({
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
	}, [read, key, ask, overlap]);
	return state?.key === key ? state.load : { kind: "loading" };
}
