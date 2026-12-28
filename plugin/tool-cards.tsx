// The transcript's cards of the library's tools (target §18, "Tool cards"): what each call says on its run's line and
// what it shows opened. `open`, `backlinks` and `graph` name a note, so each is a row of its own: the library's card
// with Open in library at that note (a heading for `open`). `search` names none (its hits are the tool's answer, which
// the transcript keeps for the model alone), so it stays in its run's line, as `files` and `outline` do, its step naming
// what was asked. A card draws from the call's arguments only: they are the model's (a trust boundary), and a settled
// script keeps its nested calls' cut, which every reading here allows for.

import { checkValue, type FacetSelf, ThingId } from "@earendil-works/pi-roam/v1";
import {
	type CardCall,
	type ItemCall,
	type Label,
	type NestedCall,
	type ToolCard,
	toolCard,
} from "@earendil-works/pi-roam/v1/web/transcript";
import { messages } from "./messages.ts";
import { type LibraryAt, OpenInLibrary, type PageSpot, spotLine } from "./open-in-library.tsx";
import { BACKLINKS_TOOL, FILES_TOOL, GRAPH_TOOL, OPEN_TOOL, OUTLINE_TOOL, SEARCH_TOOL } from "./tool-names.ts";

/** A call's argument, when its arguments are whole and name a string; else undefined (cut arguments name none). */
function text(call: CardCall, name: string): string | undefined {
	if (call.args.kind !== "object") return undefined;
	const value = call.args.value[name];
	return typeof value === "string" ? value : undefined;
}

/** A call's `hit` argument, when its arguments are whole and name one. */
function hitOf(call: CardCall): PageSpot["hit"] {
	if (call.args.kind !== "object") return undefined;
	const { revision, start, end } = call.args.value;
	if (typeof revision !== "number" || typeof start !== "number" || typeof end !== "number") return undefined;
	return { revision, start, end };
}

/** The page a call asked about: its file, with the heading or the hit `open` was given; undefined without a file. */
function spotOf(call: CardCall): PageSpot | undefined {
	const file = text(call, "file");
	if (file === undefined) return undefined;
	return { kind: "page", file, heading: text(call, "heading"), hit: hitOf(call) };
}

/** A call's `library` argument, when it is a thing's id: the arguments are the model's, so the string is checked against the brand's schema before it is made one. */
function libraryOf(call: CardCall): ThingId | undefined {
	const named = text(call, "library");
	// The brand is made here and only here: `checkValue` found nothing wrong with it.
	return named !== undefined && checkValue(ThingId, named) === undefined ? (named as ThingId) : undefined;
}

/** The library a call named and the page it asked about, in the session the transcript shows; undefined without them. */
function asked(call: CardCall): (LibraryAt & { readonly spot: PageSpot }) | undefined {
	const library = libraryOf(call);
	const spot = spotOf(call);
	return library === undefined || spot === undefined ? undefined : { session: call.session, library, spot };
}

/** What a tool with a page's row takes: its call (`item`'s and `callDetail`'s calls both are `CardCall`s). */
type PageItemProps = { readonly call: CardCall };

/** The card of a call naming a note: the library's row with Open in library, once the call is done; nothing before, or
 * for a call that names none. `mark` tells the tests' rows apart by the tool that made them. */
function pageItem(mark: "open" | "backlinks" | "graph") {
	function PageItem({ call }: PageItemProps) {
		const at = asked(call);
		if (call.status !== "done" || at === undefined) return null;
		return <OpenInLibrary at={at} spot={at.spot} line={spotLine(at.spot)} mark={mark} />;
	}
	return PageItem;
}

const OPEN_ITEM = pageItem("open");
const BACKLINKS_ITEM = pageItem("backlinks");
const GRAPH_ITEM = pageItem("graph");

/** The card of a call naming a note, its words by `about`'s keys: a row of its own with the note's card. */
function pageCard(
	done: "cardOpened" | "cardLinkedTo" | "cardGraphed",
	doing: "cardOpening" | "cardLinkingTo" | "cardGraphing",
	counted: "cardOpenedTimes" | "cardLinkedTimes" | "cardGraphedTimes",
	Item: typeof OPEN_ITEM,
): ToolCard {
	return {
		describe: (call) => about(call, done, "cardNamedNothing"),
		running: (call) => about(call, doing, "cardNamingNothing"),
		summary: (count, place) => ({ message: messages.message(counted, count, place), count }),
		standalone: true,
		item: ({ call }: { readonly call: ItemCall }) => <Item call={call} />,
		callDetail: ({ call }: { readonly call: NestedCall }) => <Item call={call} />,
	};
}

/** `search`: "Searched `setup`", the query in the code typeface; its hits are the model's to answer with. */
const SEARCH_CARD: ToolCard = {
	describe: (call) => searching(call, "cardSearched", "cardSearchedNothing"),
	running: (call) => searching(call, "cardSearching", "cardSearchedNothing"),
	summary: (count, place) => ({ message: messages.message("cardSearchedTimes", count, place), count }),
	description: (call) => text(call, "q"),
};

/** `backlinks`: "The links to `notes/Guide.md`". */
const BACKLINKS_CARD: ToolCard = {
	...pageCard("cardLinkedTo", "cardLinkingTo", "cardLinkedTimes", BACKLINKS_ITEM),
	description: (call) => text(call, "file"),
};

/** `graph`: "The graph around `README.md`". */
const GRAPH_CARD: ToolCard = pageCard("cardGraphed", "cardGraphing", "cardGraphedTimes", GRAPH_ITEM);

/** `open`: a row of its own, the page shown. */
const OPEN_CARD: ToolCard = pageCard("cardOpened", "cardOpening", "cardOpenedTimes", OPEN_ITEM);

/** `files`: "Listed the notes", its filter in the step. */
const FILES_CARD: ToolCard = {
	describe: () => ({ kind: "tool", verb: messages.message("cardListed") }),
	running: () => ({ kind: "tool", verb: messages.message("cardListing") }),
	summary: (count, place) => ({ message: messages.message("cardListedTimes", count, place), count }),
	description: (call) => text(call, "q"),
};

/** `outline`: "Read the outline of `notes/Guide.md`". */
const OUTLINE_CARD: ToolCard = {
	describe: (call) => about(call, "cardOutlined", "cardNamedNothing"),
	running: (call) => about(call, "cardOutlining", "cardNamingNothing"),
	summary: (count, place) => ({ message: messages.message("cardOutlinedTimes", count, place), count }),
};

/** The six tools' cards, by installed name: what the facet contributes and what a test reads. */
export const LIBRARY_CARDS: readonly { readonly tool: string; readonly card: ToolCard }[] = [
	{ tool: SEARCH_TOOL, card: SEARCH_CARD },
	{ tool: BACKLINKS_TOOL, card: BACKLINKS_CARD },
	{ tool: GRAPH_TOOL, card: GRAPH_CARD },
	{ tool: OPEN_TOOL, card: OPEN_CARD },
	{ tool: FILES_TOOL, card: FILES_CARD },
	{ tool: OUTLINE_TOOL, card: OUTLINE_CARD },
];

/** Gives the six tools their cards in every transcript. */
export function libraryToolCards(self: FacetSelf): void {
	for (const { tool, card } of LIBRARY_CARDS) toolCard(self, tool, card);
}

/** A label about a note: `verb` placing the file; `nothing` for a call naming none, or keeping its arguments cut. */
function about(call: CardCall, verb: MessageName, nothing: MessageName): Label {
	const file = text(call, "file");
	return file === undefined
		? { kind: "read", verb: messages.message(nothing) }
		: { kind: "read", verb: messages.message(verb, file), object: file };
}

/** A label of a search: `verb` placing the query; `nothing` for a call naming none. */
function searching(call: CardCall, verb: MessageName, nothing: MessageName): Label {
	const q = text(call, "q");
	return q === undefined
		? { kind: "search", verb: messages.message(nothing) }
		: { kind: "search", verb: messages.message(verb, q), object: q };
}

/** A key of the plugin's catalog: what `messages.message` takes. */
type MessageName = Parameters<typeof messages.message>[0];
