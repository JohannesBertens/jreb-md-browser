// The library view's piece of the address, as `LibrarySpot` spells it: a page (`~`, the note's names, then `h` and a
// heading's id, or `hit` and a hit's revision, start and end: `library-spot.ts`'s spelling, which the tools' "Open in
// library" writes too), the link graph of a note (`~graph`, the note's names, the scope, then `q` and the filter's words),
// or a note's source (`~raw` and the note's names). The piece is a trust boundary (anything may be typed into an
// address): a segment that names no note, scope, id or number makes the piece unreadable, and the view falls back to its
// start. A note's path is the core's own (names below the library's folder joined by `/`); it is read back as a full
// path's names are (`segmentsPath`: `%` and `\` unescaped, `.` and `..` refused), never split by hand. Data only.

import {
	appendedPath,
	checkValue,
	pathBelow,
	pathSegments,
	type Static,
	segmentsPath,
} from "@earendil-works/pi-roam/v1";
import type { RouteShape } from "@earendil-works/pi-roam/v1/web";
import { type LibrarySpot, Scope as ScopeSchema } from "../contract.ts";
import { spotSegments } from "../library-spot.ts";

/** A graph's scope: one of the contract's `Scope` literals. */
type Scope = Static<typeof ScopeSchema>;

/** The segment naming a page's piece; `GRAPH`, `RAW` and `EDIT` the graph's, the source's and the editor's. */
const PAGE = "~";
const GRAPH = "~graph";
const RAW = "~raw";
const EDIT = "~edit";
/** The segment before a heading's id, before a hit's three numbers, and before a filter's words. */
const HEADING = "h";
const HIT = "hit";
const QUERY = "q";
/** The root a relative path is read below, to be split and escaped by the full-path helpers; names join back with `/`. */
const ROOT = "/";
const SEPARATOR = "/";
const DIGITS = /^\d+$/;

/** The view's piece: a `LibrarySpot` as its value, nothing hosted below it. */
export const LibraryRoute: RouteShape<LibrarySpot> = {
	parse: (segments) => {
		const [first, ...rest] = segments;
		if (first === undefined) return { value: pageSpot(undefined), inner: [] };
		if (first === PAGE) {
			const spot = readPage(rest);
			return spot === undefined ? undefined : { value: spot, inner: [] };
		}
		if (first === GRAPH) {
			const spot = readGraph(rest);
			return spot === undefined ? undefined : { value: spot, inner: [] };
		}
		if (first === RAW || first === EDIT) {
			const file = fileOf(rest);
			if (file === undefined) return undefined;
			return { value: first === RAW ? rawSpot(file) : editSpot(file), inner: [] };
		}
		return undefined;
	},
	format: (spot) => {
		switch (spot.kind) {
			case "page": {
				// A tool's "Open in library" spells a page's piece too (`library-spot.ts`): one spelling for both.
				if (spot.file === undefined) return [PAGE];
				return spotSegments({
					kind: "page",
					file: spot.file,
					heading: spot.heading,
					hit:
						spot.hit === undefined
							? undefined
							: { revision: spot.hit.revision, start: spot.hit.start, end: spot.hit.end },
				});
			}
			case "graph": {
				const scope: Scope = checkValue(ScopeSchema, spot.scope) === undefined ? (spot.scope as Scope) : "both";
				const words = spot.q === undefined || spot.q === "" ? [] : [QUERY, ...textSegments(spot.q)];
				return [GRAPH, ...fileSegments(spot.file), scope, ...words];
			}
			case "raw":
				return [RAW, ...fileSegments(spot.file)];
			case "edit":
				return [EDIT, ...fileSegments(spot.file)];
			default:
				return [PAGE];
		}
	},
};

/** The spot of a page at `file` (the library's first note when left out), opened at a heading or at a search hit when given. */
export function pageSpot(file: string | undefined, at?: PageAt): LibrarySpot {
	return {
		kind: "page",
		...(file === undefined ? {} : { file }),
		...(at?.kind === "heading" ? { heading: at.id } : {}),
		...(at?.kind === "hit" ? { hit: { revision: at.revision, start: at.start, end: at.end } } : {}),
	};
}

/** Where a page opens: at one of its headings (the core's id), or at a search hit (its bytes in the note's UTF-8). */
export type PageAt =
	| { readonly kind: "heading"; readonly id: string }
	| { readonly kind: "hit"; readonly revision: number; readonly start: number; readonly end: number };

/** The spot of the link graph around `file` (the library's first note when left out) in a scope, filtered by `q`. */
export function graphSpot(file: string | undefined, scope: Scope, q: string): LibrarySpot {
	return { kind: "graph", ...(file === undefined ? {} : { file }), scope, ...(q === "" ? {} : { q }) };
}

/** The spot of a note's source. */
export function rawSpot(file: string): LibrarySpot {
	return { kind: "raw", file };
}

/** The spot of a note's editor: the draft kept for it resumes, else the file's text from disk. */
export function editSpot(file: string): LibrarySpot {
	return { kind: "edit", file };
}

/** The graph's scope a spot names, `both` for one that names none (a spot written before the scope was the view's). */
export function scopeOf(spot: LibrarySpot): Scope {
	return checkValue(ScopeSchema, spot.scope) === undefined ? (spot.scope as Scope) : "both";
}

/** The page spot in `rest` after `~`: the note's names, then a heading or a hit; `undefined` when unreadable. */
function readPage(rest: readonly string[]): LibrarySpot | undefined {
	const heading = rest.indexOf(HEADING);
	const hit = rest.indexOf(HIT);
	if (heading >= 0 && (hit < 0 || heading < hit)) {
		const file = fileOf(rest.slice(0, heading));
		const id = textOf(rest.slice(heading + 1));
		return file === undefined || id === undefined ? undefined : pageSpot(file, { kind: "heading", id });
	}
	if (hit >= 0) {
		const file = fileOf(rest.slice(0, hit));
		const numbers = rest.slice(hit + 1);
		if (file === undefined || numbers.length !== 3 || numbers.some((n) => !DIGITS.test(n))) return undefined;
		const [revision, start, end] = numbers.map(Number) as [number, number, number];
		return pageSpot(file, { kind: "hit", revision, start, end });
	}
	const file = fileOf(rest);
	// `~` alone is the start, as no segment is.
	return file === undefined ? (rest.length === 0 ? pageSpot(undefined) : undefined) : pageSpot(file);
}

/** The graph spot in `rest` after `~graph`: the note's names, the scope, then `q` and the filter's words; `undefined` when unreadable. */
function readGraph(rest: readonly string[]): LibrarySpot | undefined {
	const wordsAt = rest.lastIndexOf(QUERY);
	const before = wordsAt >= 0 ? rest.slice(0, wordsAt) : rest;
	const words = wordsAt >= 0 ? textOf(rest.slice(wordsAt + 1)) : "";
	const scope = before.at(-1);
	if (scope === undefined || checkValue(ScopeSchema, scope) !== undefined || words === undefined) return undefined;
	const file = fileOf(before.slice(0, -1));
	if (file === undefined && before.length > 1) return undefined;
	return graphSpot(file, scope as Scope, words);
}

/** The note `segments` name (at least one), read back from its escaped segments; `undefined` for none or a malformed one. */
function fileOf(segments: readonly string[]): string | undefined {
	const names = namesOf(segments);
	return names === undefined || names.length === 0 ? undefined : names.join(SEPARATOR);
}

/** The one text `segments` name (a heading's id, a filter's words): its names joined by `/`; `undefined` when malformed or none. */
function textOf(segments: readonly string[]): string | undefined {
	const names = namesOf(segments);
	return names === undefined || names.length === 0 ? undefined : names.join(SEPARATOR);
}

/** `segments` as the names of a path below the root, `segmentsPath` having refused what no name is; `undefined` for a malformed escape, `.` or `..`, or a separator inside a name. */
function namesOf(segments: readonly string[]): readonly string[] | undefined {
	const path = segmentsPath(segments);
	return path === undefined ? path : pathBelow(ROOT, path);
}

/** A note's names as address segments: read below the root and escaped as a full path's are (none for no note). */
function fileSegments(file: string | undefined): readonly string[] {
	return file === undefined ? [] : pathSegments(appendedPath(ROOT, file) ?? ROOT);
}

/** A filter's words as address segments: as a path below the root, its `/` separating names, the rest escaped. */
function textSegments(text: string): readonly string[] {
	return pathSegments(appendedPath(ROOT, text) ?? ROOT);
}
