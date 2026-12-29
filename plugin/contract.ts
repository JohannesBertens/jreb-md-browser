// The library kind (`md-explorer.library`): a folder of Markdown notes on a machine, read through the Markdown
// core. Read follows its catalog and asks it pages, searches, the link graph and links' destinations; Edit includes Read
// and drafts, previews and saves a note. An answer's fields are the core's JSON as `crates/md-wasm/src/lib.rs`'s table
// spells them (snake_case where it mirrors the core, `visible_edges`), every span a byte offset into the note's UTF-8.
// Data only: every facet imports it.
import {
	arr,
	bool,
	editor,
	FolderPath,
	type IdOf,
	int,
	method,
	nullable,
	num,
	obj,
	oneOf,
	opt,
	participant,
	type Static,
	str,
	TypedPath,
	unknown,
	viewer,
} from "@earendil-works/pi-roam/v1";
import { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { messages } from "./messages.ts";
import { explorerPlugin } from "./plugin.ts";

// The plugin's message catalog, for translations (`translations`).
export { messages } from "./messages.ts";

/** The library kind's one view (`md-explorer.library`). */
export const LibraryView = explorerPlugin.view("library");

/** What a make hands over: the folder as typed, and the machine it is on (This device's when left out). */
export const LibraryInput = obj({ folder: TypedPath, machine: opt(MachineId) });
export type LibraryInput = Static<typeof LibraryInput>;

/** A graph's scope: links both ways, into the file, out of it, or within its folder. */
export const Scope = oneOf("both", "in", "out", "folder");

/** One search hit: where in the file's UTF-8 bytes it is, and the catalog revision it was found at. */
export const Hit = obj({ file: str(), excerpt: str(), start: int(), end: int(), revision: int() });

/** A search's answer: the hits, whether more were cut, the notes skipped (unreadable) and missing (not loaded yet). */
export const SearchResults = obj({
	results: arr(Hit),
	truncated: bool(),
	skipped: arr(str()),
	partial: bool(),
	missing: arr(str()),
	revision: int(),
});

/** A node of the link graph: its place on the plot, its degree, and how it relates to the file asked about. */
export const GraphNode = obj({
	file: str(),
	display: str(),
	degree: int(),
	expandable: bool(),
	relation: str(),
	x: num(),
	y: num(),
});

/** The link graph around a file: its nodes, edges as pairs of node indexes, and how much stayed hidden. */
export const Graph = obj({
	nodes: arr(GraphNode),
	edges: arr(arr(int())),
	visible_edges: int(),
	hidden: int(),
	skipped: int(),
});

/** A heading of a page's outline: its id (the anchor a link names), its byte offset into the note. */
export const Heading = obj({ id: str(), text: str(), level: int(), offset: int() });

/** A page: the note's source, its outline and tree (the core's node JSON), the spans of its footnote definitions. */
export const Page = obj({
	revision: int(),
	file: str(),
	source: str(),
	outline: arr(Heading),
	tree: unknown(),
	definitions: arr(arr(int())),
	length: int(),
});

/** A link's destination as the core resolved it (`Local`, `Asset`, `External`, `Choices` or `Missing`), as data. */
export const Destination = unknown();

/** Where a view shows a library: a page, then a heading or a search hit; the graph of a file in a scope; or raw source. */
export const LibrarySpot = obj({
	kind: str(),
	file: opt(str()),
	heading: opt(str()),
	hit: opt(obj({ revision: int(), start: int(), end: int() })),
	scope: opt(str()),
	q: opt(str()),
});
export type LibrarySpot = Static<typeof LibrarySpot>;

/** A draft the core answered: the note's text, the tag a save hands back, and whether it uses CRLF line endings. */
export const Draft = obj({ text: str(), tag: str(), crlf: bool() });

/**
 * The library kind. Read is a Viewer's; Edit is a Participant's and gives Read. The state's `folder` and `machine` are
 * where the library is; `revision`, `fileCount`, `initial` and `partial` follow the catalog as the server holds it.
 * An Editor of a place may make a library there.
 */
export const LibraryKind = explorerPlugin.thing("library", {
	version: 1,
	make: { atLeast: editor },
	input: LibraryInput,
	state: {
		folder: FolderPath,
		machine: MachineId,
		revision: int(),
		fileCount: int(),
		initial: nullable(str()),
		partial: bool(),
	},
	methods: {
		/** The notes whose path matches `q`. */
		files: method(obj({ q: str({ max: 256 }) }), obj({ results: arr(obj({ file: str() })), truncated: bool() })),
		/** Hits of `q` across the notes; with `backlinks`, the notes linking to that file. */
		search: method(obj({ q: str({ max: 256 }), backlinks: opt(str()) }), SearchResults),
		/** The link graph around `file` (the initial file by default), in a scope, filtered, with files expanded. */
		graph: method(obj({ file: opt(str()), scope: opt(Scope), q: opt(str()), expand: opt(arr(str())) }), Graph),
		/** One note parsed: its source, outline, tree and definitions. */
		page: method(obj({ file: str() }), Page),
		/** Where a link written `raw` from `file` leads. */
		resolve: method(obj({ file: str(), raw: str() }), Destination),
		/** A picture of the library by its relative path: the asset route's address signed for the caller (an hour; the page sets no cookie, so a signed address is how a picture loads), and its type. */
		asset: method(obj({ path: str() }), obj({ url: str(), mime: str() })),
		/** Lists the folder anew and reloads what changed. */
		refresh: method(obj({}), obj({ revision: int(), fileCount: int(), partial: bool() })),
		/** The note's text as it is on disk, with the tag a save hands back. */
		draft: method(obj({ file: str() }), Draft),
		/** The page a draft `text` of `file` would make. */
		preview: method(obj({ file: str(), text: str() }), Page),
		/** Saves `text` to `file` unless it changed since `tag` was given; a refused save is a refusal. */
		save: method(obj({ file: str(), tag: str(), text: str() }), obj({ saved: bool() })),
	},
	events: {
		/** After a refresh that moved the catalog's revision. */
		changed: obj({ revision: int(), fileCount: int(), partial: bool() }),
	},
	ticks: {
		read: {
			label: messages.message("tickRead"),
			atLeast: viewer,
			gives: [
				"folder",
				"machine",
				"revision",
				"fileCount",
				"initial",
				"partial",
				"files",
				"search",
				"graph",
				"page",
				"resolve",
				"asset",
				"refresh",
				"changed",
			],
		},
		edit: { label: messages.message("tickEdit"), atLeast: participant, gives: ["read", "draft", "preview", "save"] },
	},
});

/** A library's id: a thing of `LibraryKind`. */
export type LibraryId = IdOf<typeof LibraryKind>;

/** A library's id's schema (see `LibraryId`). */
export const LibraryId = str<LibraryId>();
