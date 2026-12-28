// The library kind on a session's worker: an acting kind (nothing is held for it), its tools in its kind's code-mode
// namespace `jreb__md_explorer__library`, each named by its verb (`tool-names.ts` spells the installed names):
// `files`, `search`, `backlinks`, `graph` and `outline`
// answer what the server answers a reader (`contract.ts`'s shapes: snake_case, byte spans, the catalog revision);
// `open` answers where to show a page, and its card's button opens the library's view there. Each tool opens its
// library for the call with `read` (`getThingWith`), so an agent without it is refused with what they may do. The
// agent finds libraries with `pi__things__workspace__things`; a person hands one over by an `@` mention or "+ New".
// No tool uses the `edit` methods in v0.1. A library mentioned in an input expands to where it is and the notes it
// holds.
import {
	agentTool,
	arr,
	bool,
	defineFacet,
	described,
	int,
	invalid,
	num,
	obj,
	opt,
	type Static,
	str,
	Workspace,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { chord } from "@earendil-works/pi-roam/v1/worker";
import { answered, defineTool, getThingWith, thingTools } from "@earendil-works/pi-roam/v1/worker/harness";
import { thingMention } from "@earendil-works/pi-roam/v1/worker/mentions";
import { LibraryId, LibraryKind, type Scope } from "./contract.ts";
import { messages } from "./messages.ts";

/** Where a library's id comes from, as the tools' descriptions say it (once per file). */
const LIBRARY_FROM = `\`library\` from ${agentTool(Workspace.name, "things")}, a make's answer or an \`@\` mention of it`;

/** A library's id, said. */
const LIBRARY = described(LibraryId, "The library's id: what to pass when a tool takes one for it.");

/** How a tool's answer describes a note: the core's key, relative to the folder. */
const FILE = described(str(), 'A note of the library, as its path below the folder ("notes/Guide.md").');

/** A hit as `search` and `backlinks` answer it (`contract.ts`'s `Hit`), each field said. */
const HIT = obj({
	file: FILE,
	excerpt: described(str(), "The line the hit is in, as the note writes it."),
	start: described(int(), "Where the hit starts in that note: a byte offset into the file's UTF-8."),
	end: described(int(), "Where the hit ends: a byte offset, past its last byte."),
	revision: described(int(), "The catalog revision it was found at."),
});

/** A search's answer (`contract.ts`'s `SearchResults`), each field said. */
const HITS = obj({
	results: described(arr(HIT), "The hits, best first."),
	truncated: described(bool(), "True: more hits were cut. Narrow `q`."),
	skipped: described(arr(str()), "The notes skipped: unreadable."),
	partial: described(bool(), "True: the index budget was reached, so some notes are not in."),
	missing: described(arr(str()), "The notes not loaded yet. Ask again in a moment."),
	revision: described(int(), "The catalog revision answered at."),
});

/** A node of the graph (`contract.ts`'s `GraphNode`), each field said. */
const NODE = obj({
	file: FILE,
	display: described(str(), "The node's label on the plot."),
	degree: described(int(), "Its links, in and out."),
	expandable: described(bool(), "True: more nodes hang off it than the plot shows. Pass it in `expand`."),
	relation: described(str(), 'How it stands to the file asked about: "current", "in", "out", "both" or "folder".'),
	// Numbers, not integers: the core's layout puts the note asked about at the center and the others around it, off the axes as soon as there are three (the fixtures' two lie at 0 and 1).
	x: described(num(), "Its place on the plot."),
	y: described(num(), "Its place on the plot."),
});

/** The graph (`contract.ts`'s `Graph`), each field said. */
const LINKS = obj({
	nodes: described(arr(NODE), 'The nodes; the file asked about has relation "current".'),
	edges: described(arr(arr(int())), "The links, each a pair of indexes into `nodes`."),
	visible_edges: described(int(), "The links drawn."),
	hidden: described(int(), "The links not drawn: more than the plot shows."),
	skipped: described(int(), "The notes left out of the graph: unreadable."),
});

/** What `outline` answers: a note's headings with the ids links name. */
const OUTLINE = obj({
	file: FILE,
	revision: described(int(), "The catalog revision answered at."),
	outline: described(
		arr(obj({ id: str(), text: str(), level: int(), offset: int() })),
		"The headings top to bottom: `id` the anchor a link names, `text`, `level` (1 to 6) and `offset`, a byte " +
			"offset into the note.",
	),
});

/** A hit to mark, as `search` answered it. */
const HIT_SPOT = obj({ revision: int(), start: int(), end: int() });

/** Where `open` shows a page: a heading by its id, or a hit to mark. */
const SPOT = obj({
	kind: described(str(), '"page".'),
	file: FILE,
	heading: opt(described(str(), "The heading to show, by its id from `outline`.")),
	hit: opt(described(HIT_SPOT, "The hit to mark, as `search` answered it.")),
});

/** What `open` answers: the library and where its view shows it. */
const OPENED = obj({
	library: LIBRARY,
	spot: described(SPOT, "Where the page is shown."),
});

export default defineFacet((_host, self) => {
	thingTools(self, LibraryKind, {
		description:
			"Markdown libraries: a folder of notes with wiki links, backlinks and a link graph. Search one, read a " +
			"page's outline or the graph around a note, or open a page beside the conversation for the person.",
		instructions:
			"A hit's `start` and `end` are bytes into the note's UTF-8, not characters: slice the file's bytes, not a " +
			"JavaScript string. `outline` answers the ids a link can name (`file#id`). `open` shows a page to the " +
			"person, not to you: read what you need with the other tools first.",
		tools: () => [files(), search(), backlinks(), graph(), outline(), open()],
	});
	// A library mentioned in an input: what the model reads of it, within the mention's budget (a few lines here).
	thingMention(self, LibraryKind, {
		expand: async (library, _budget, ctx) => {
			const read = withTicks(library, "read");
			if (read === undefined) return { kind: "unavailable" };
			const state = await read.files({ q: "" }, ctx);
			return {
				kind: "expanded",
				content: [
					{ type: "text", text: `A Markdown library at ${read.folder.value}.` },
					{
						type: "text",
						text:
							state.results.length === 0
								? "It holds no notes."
								: `Its notes: ${state.results.map(({ file }) => file).join(", ")}.`,
					},
				],
			};
		},
	});
});

/** jreb__md_explorer__library__files: the notes whose path matches `q`. */
function files() {
	return defineTool({
		name: "files",
		description: `Lists the notes of a library whose path contains \`q\` (every note when left out) (${LIBRARY_FROM}). Answers \`{ results: [{ file }], truncated }\`.`,
		parameters: obj({ library: LIBRARY, q: opt(str({ max: 256 })) }),
		structuredOutputSchema: obj({
			results: described(arr(obj({ file: FILE })), "The notes found."),
			truncated: described(bool(), "True: more were cut. Narrow `q`."),
		}),
		replay: "safe",
		execute: async ({ library, q }, _api, context) =>
			answered(
				await chord(
					async (ctx) => (await getThingWith(LibraryKind, library, "read", ctx)).files({ q: q ?? "" }, ctx),
					context,
				),
			),
	});
}

/** jreb__md_explorer__library__search: the hits of `q` across the notes. */
function search() {
	return defineTool({
		name: "search",
		description: `Searches a library for \`q\` (${LIBRARY_FROM}). Answers the hits with the line each is in and its byte span, the catalog revision, and whether more were cut; \`partial\` or a filled \`missing\` say the index is not whole.`,
		parameters: obj({ library: LIBRARY, q: str({ max: 256 }) }),
		structuredOutputSchema: HITS,
		replay: "safe",
		execute: async ({ library, q }, _api, context) =>
			answered(
				await chord(
					async (ctx) => (await getThingWith(LibraryKind, library, "read", ctx)).search({ q }, ctx),
					context,
				),
			),
	});
}

/** jreb__md_explorer__library__backlinks: the notes linking to a file. */
function backlinks() {
	return defineTool({
		name: "backlinks",
		description: `Lists the notes that link to \`file\` (${LIBRARY_FROM}), each with the line its link is in. Answers as \`search\` does.`,
		parameters: obj({ library: LIBRARY, file: FILE }),
		structuredOutputSchema: HITS,
		replay: "safe",
		execute: async ({ library, file }, _api, context) =>
			answered(
				await chord(
					async (ctx) =>
						(await getThingWith(LibraryKind, library, "read", ctx)).search({ q: "", backlinks: file }, ctx),
					context,
				),
			),
	});
}

/** jreb__md_explorer__library__graph: the link graph around a file. */
function graph() {
	return defineTool({
		name: "graph",
		description:
			`Answers the link graph around \`file\` (the library's first note when left out): its nodes with their ` +
			`relation to that file, its links as pairs of node indexes, and how much stayed hidden (${LIBRARY_FROM}).`,
		parameters: obj({
			library: LIBRARY,
			file: opt(FILE),
			scope: opt(described(str(), '"both", "in", "out" or "folder".')),
			q: opt(described(str({ max: 256 }), "Only the nodes whose path contains this.")),
			expand: opt(described(arr(FILE), "Nodes to draw the neighbours of, however far they sit.")),
		}),
		structuredOutputSchema: LINKS,
		replay: "safe",
		execute: async ({ library, file, scope, q, expand }, _api, context) =>
			answered(
				await chord(
					async (ctx) =>
						(await getThingWith(LibraryKind, library, "read", ctx)).graph(
							{ file, scope: scope as Static<typeof Scope> | undefined, q, expand },
							ctx,
						),
					context,
				),
			),
	});
}

/** jreb__md_explorer__library__outline: a note's headings. */
function outline() {
	return defineTool({
		name: "outline",
		description: `Answers a note's outline: its headings top to bottom, with the ids links name and their byte offsets (${LIBRARY_FROM}).`,
		parameters: obj({ library: LIBRARY, file: FILE }),
		structuredOutputSchema: OUTLINE,
		replay: "safe",
		execute: async ({ library, file }, _api, context) =>
			answered(
				await chord(async (ctx) => {
					const page = await (await getThingWith(LibraryKind, library, "read", ctx)).page({ file }, ctx);
					return { file: page.file, revision: page.revision, outline: page.outline };
				}, context),
			),
	});
}

/** jreb__md_explorer__library__open: shows a page beside the conversation, for the person. */
function open() {
	return defineTool({
		name: "open",
		description:
			`Shows a page of the library beside the conversation, at a heading or with a search hit marked when ` +
			`given, for the person to read there (${LIBRARY_FROM}). Answers \`{ library, spot }\`. It shows nothing ` +
			"to you: read what you need with the other tools first.",
		parameters: obj({
			library: LIBRARY,
			file: FILE,
			heading: opt(described(str(), "The heading to show, by its id from `outline`.")),
			hit: opt(described(HIT_SPOT, "The hit to mark, as `search` answered it.")),
		}),
		structuredOutputSchema: OPENED,
		replay: "safe",
		execute: async ({ library, file, heading, hit }, _api, context) =>
			answered(
				await chord(async (ctx) => {
					const reading = await getThingWith(LibraryKind, library, "read", ctx);
					// The page is asked for, not trusted: the note must be there, and its outline the heading, so the
					// card's button never opens the view at what the library does not hold.
					const page = await reading.page({ file }, ctx);
					if (heading !== undefined && !page.outline.some(({ id }) => id === heading)) {
						throw invalid("args", `jreb.md-explorer: ${file} has no heading ${heading}`, {
							message: messages.message("noHeading", file, heading),
						});
					}
					return { library, spot: spotOf(page.file, heading, hit) };
				}, context),
			),
	});
}

/** What `open` answers as its `spot`, typed (`SPOT` is the wire's). */
type Spot = Static<typeof SPOT>;

/**
 * Where `open` shows `file`: at `heading`, with `hit` marked, both or neither; a member only when given, as the
 * wire carries it (an argument left out is absent, never `undefined`).
 */
function spotOf(file: string, heading: string | undefined, hit: Static<typeof HIT_SPOT> | undefined): Spot {
	return { kind: "page", file, ...(heading === undefined ? {} : { heading }), ...(hit === undefined ? {} : { hit }) };
}
