// The library's tool cards in a page (`componentPage`, run from a copy of the plugin by `page.ts`): the facet's three
// contributions are in the page's registries (the cards, the `@` mention, a library recommended at a project); each
// card's words for a call, whole or cut; and a card's row for a call naming a note: the library's name and the note's
// line, with Open in library going to the library's view at the spot (the move's address names the view and the spot's
// piece). A call still running, or one whose arguments a settled script kept cut, shows no row; a reader not let in on
// the library sees "Not available" and no Open. Needs Chrome or Chromium (`CHROMIUM_BIN` names one it doesn't find).
import assert from "node:assert/strict";
import { it } from "node:test";
import type { JsonObject, SessionId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { Recommended, useRegistry } from "@earendil-works/pi-roam/v1/web";
import { MentionTypes } from "@earendil-works/pi-roam/v1/web/mentions";
import { type CardCall, ToolCards } from "@earendil-works/pi-roam/v1/web/transcript";
import { waitFor } from "@testing-library/dom";
import { LibraryKind } from "../contract.ts";
import { messages } from "../messages.ts";
import { LIBRARY_CARDS } from "../tool-cards.tsx";
import { BACKLINKS_TOOL, FILES_TOOL, GRAPH_TOOL, OPEN_TOOL, OUTLINE_TOOL, SEARCH_TOOL } from "../tool-names.ts";
import { fixturesFolder } from "./fixtures.node.ts";

/** The page's language is English: the words as the person reads them. */
const OPEN = "Open in library";

/** The card of `tool`, as the transcript keeps it. */
function cardOf(tool: string) {
	const card = LIBRARY_CARDS.find(({ tool: named }) => named === tool)?.card;
	assert.ok(card !== undefined, `${tool} has a card`);
	return card;
}

/** A call as a card's `item` and `callDetail` get it: done, its arguments whole. */
function doneCall(session: WorkspaceId, library: string, args: JsonObject): CardCall {
	// The library's place is Team, where the card locates it; the session is the fallback a card asks only where that
	// refuses, never here, so Team stands in for one.
	return {
		name: OPEN_TOOL,
		args: { kind: "object", value: { library, ...args } },
		status: "done",
		session: session as SessionId,
	};
}

/** A library of the repository's fixtures in the case's Team; its id. */
async function libraryInTeam(page: ComponentPage): Promise<string> {
	return await page.make(LibraryKind, { name: "Notes", input: { folder: await fixturesFolder() } });
}

it("contributes its cards, its mention and its recommendation to the page's registries", async () => {
	const page = await componentPage({ as: "editor" });
	page.render(<Registries />);
	const read = await page.screen.findByText<HTMLElement>(/^\{"cards"/);
	const known = JSON.parse(read.textContent ?? "{}") as {
		cards: readonly string[];
		mention: string;
		kinds: readonly string[];
	};
	assert.deepEqual(known.cards.toSorted(), [
		BACKLINKS_TOOL,
		FILES_TOOL,
		GRAPH_TOOL,
		OPEN_TOOL,
		OUTLINE_TOOL,
		SEARCH_TOOL,
	]);
	assert.equal(known.mention, "things");
	// The coding and the documents plugins' entries come first, in plugin order; the library is among what a project
	// offers first.
	assert.ok(known.kinds.includes(LibraryKind.name), `a project recommends: ${known.kinds.join(", ")}`);
});

it("words each call by what it asked: a search's query, the others' file; nothing for cut arguments", () => {
	const call = (name: string, value: JsonObject): CardCall => ({
		name,
		args: { kind: "object", value },
		status: "done",
		session: "s" as SessionId,
	});
	const cut = (name: string): CardCall => ({
		name,
		args: { kind: "cut", text: "{" },
		status: "done",
		session: "s" as SessionId,
	});
	const described = (tool: string, aCall: CardCall) => cardOf(tool).describe?.(aCall);
	assert.deepEqual(described(SEARCH_TOOL, call(SEARCH_TOOL, { q: "setup" })), {
		kind: "search",
		verb: messages.message("cardSearched", "setup"),
		object: "setup",
	});
	assert.deepEqual(described(OPEN_TOOL, call(OPEN_TOOL, { file: "README.md" })), {
		kind: "read",
		verb: messages.message("cardOpened", "README.md"),
		object: "README.md",
	});
	assert.deepEqual(described(BACKLINKS_TOOL, call(BACKLINKS_TOOL, { file: "notes/Guide.md" })), {
		kind: "read",
		verb: messages.message("cardLinkedTo", "notes/Guide.md"),
		object: "notes/Guide.md",
	});
	assert.deepEqual(described(GRAPH_TOOL, call(GRAPH_TOOL, { file: "notes/Guide.md" })), {
		kind: "read",
		verb: messages.message("cardGraphed", "notes/Guide.md"),
		object: "notes/Guide.md",
	});
	assert.deepEqual(described(OUTLINE_TOOL, call(OUTLINE_TOOL, { file: "README.md" })), {
		kind: "read",
		verb: messages.message("cardOutlined", "README.md"),
		object: "README.md",
	});
	assert.deepEqual(described(FILES_TOOL, call(FILES_TOOL, { q: "guide" })), {
		kind: "tool",
		verb: messages.message("cardListed"),
	});
	// A settled script keeps its nested calls' arguments cut: words of their own, naming nothing.
	assert.deepEqual(described(SEARCH_TOOL, cut(SEARCH_TOOL)), {
		kind: "search",
		verb: messages.message("cardSearchedNothing"),
	});
	assert.deepEqual(described(OPEN_TOOL, cut(OPEN_TOOL)), { kind: "read", verb: messages.message("cardNamedNothing") });
	assert.deepEqual(described(OUTLINE_TOOL, cut(OUTLINE_TOOL)), {
		kind: "read",
		verb: messages.message("cardNamedNothing"),
	});
});

it("a card's row opens the library's view at the page the call named, with its heading", async () => {
	const page = await componentPage({ as: "editor" });
	const library = await libraryInTeam(page);
	const Item = cardOf(OPEN_TOOL).item;
	assert.ok(Item !== undefined, "open has a row");
	page.render(<Item call={doneCall(page.team, library, { file: "notes/Guide.md", heading: "setup-1" })} />);
	const open = await page.screen.findByRole("button", { name: OPEN });
	const row = document.querySelector("[data-jreb-open]");
	assert.equal(row?.getAttribute("data-jreb-open"), "open");
	assert.equal(row?.getAttribute("data-jreb-file"), "notes/Guide.md");
	assert.equal(document.querySelector("[data-jreb-line]")?.textContent, "notes/Guide.md › setup-1");
	await page.user.click(open);
	await waitFor(() =>
		assert.match(page.moves.at(-1)?.to ?? "", /view=jreb\.md-explorer\.library/, page.moves.at(-1)?.to),
	);
	// The view's piece: the file's names after `~`, then the heading's anchor.
	assert.match(page.moves.at(-1)?.to ?? "", /-\/~\/notes\/Guide\.md\/h\/setup-1\?/);
	assert.equal(page.moves.length, 1, "one history step");
});

it("backlinks' row opens the note the links to were asked for, at its start", async () => {
	const page = await componentPage({ as: "editor" });
	const library = await libraryInTeam(page);
	const Item = cardOf(BACKLINKS_TOOL).item;
	assert.ok(Item !== undefined, "backlinks has a row");
	page.render(<Item call={doneCall(page.team, library, { file: "README.md" })} />);
	const open = await page.screen.findByRole("button", { name: OPEN });
	assert.equal(document.querySelector("[data-jreb-open]")?.getAttribute("data-jreb-open"), "backlinks");
	await page.user.click(open);
	await waitFor(() => assert.match(page.moves.at(-1)?.to ?? "", /-\/~\/README\.md\?/));
});

it("shows no row while the call runs, nor for one whose arguments a script kept cut", async () => {
	const page = await componentPage({ as: "editor" });
	const library = await libraryInTeam(page);
	const Item = cardOf(GRAPH_TOOL).item;
	assert.ok(Item !== undefined, "graph has a row");
	page.render(
		<Item
			call={{
				name: GRAPH_TOOL,
				args: { kind: "object", value: { library, file: "README.md" } },
				status: "running",
				session: page.team as SessionId,
			}}
		/>,
	);
	await page.loaded();
	assert.ok(page.screen.queryByRole("button", { name: OPEN }) === null, "no row while it runs");
	page.render(
		<Item
			call={{ name: GRAPH_TOOL, args: { kind: "cut", text: "{" }, status: "done", session: page.team as SessionId }}
		/>,
	);
	await page.loaded();
	assert.ok(page.screen.queryByRole("button", { name: OPEN }) === null, "no row for cut arguments");
	assert.equal(page.moves.length, 0);
});

it("says Not available, with no Open, to a reader not let in on the library", async () => {
	const page = await componentPage({ as: "outsider" });
	const library = await libraryInTeam(page);
	const Item = cardOf(OPEN_TOOL).item;
	assert.ok(Item !== undefined, "open has a row");
	page.render(<Item call={doneCall(page.team, library, { file: "README.md" })} />);
	await page.screen.findByText("Not available");
	await page.loaded();
	assert.ok(page.screen.queryByRole("button", { name: OPEN }) === null, "no Open");
	assert.equal(page.moves.length, 0);
});

/** Draws what the page's registries hold of the plugin: its cards' tool names, its mention's group, its recommendation's kinds. */
function Registries() {
	const cards = useRegistry(ToolCards);
	const mentions = useRegistry(MentionTypes);
	const places = useRegistry(Recommended);
	if (cards === undefined || mentions === undefined || places === undefined) return null;
	const known = {
		cards: LIBRARY_CARDS.filter(({ tool }) => cards.has(tool)).map(({ tool }) => tool),
		mention: mentions.get(LibraryKind.name)?.value.group,
		kinds: places.get(Project.name)?.flatMap(({ kinds }) => kinds.map((kind) => kind.name)),
	};
	return <span>{JSON.stringify(known)}</span>;
}
