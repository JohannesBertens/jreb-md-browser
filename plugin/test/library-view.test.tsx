// The library's view in a page of a real browser on a real Pi with the plugin's server (`componentPage`, `test/page.ts` runs
// it in a copy of the plugin): the kind's server is the real one and the library a folder of the shared fixtures, the plugin's
// own notes (`test/notes/`) and a picture (`library.node.ts`), so every answer is the core's. The tree (folders, the current
// note, Find), the article for every node kind the notes hold (properties, headings by id, callout, table, fence, Mermaid
// through the page's engine, task list, a wiki link naming two notes picked in a popover, an external link's attributes, a
// picture through the asset route, a footnote, math), Back from a heading returning to the note before, a search hit marked
// and scrolled to, the contents following the scroll, the graph's list opening a note, the source, the backlinks, the phone's
// drawer, and `data-selectable` on the article. Needs Chrome or Chromium (`CHROMIUM_BIN`).

import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context, withTicks } from "@earendil-works/pi-roam/v1";
import { PHONE } from "@earendil-works/pi-roam/v1/testing";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { getQueriesForElement, waitFor } from "@testing-library/dom";
import { LibraryKind, LibraryView } from "../contract.ts";
import { LibraryRoute, pageSpot } from "../library/library-route.ts";
import { libraryFolder, removeFolder, removeNote } from "./library.node.ts";

/** A page with a library of a folder made for the case, shown at its start; `folder` removed at the case's end. The page of
 * a component test has no chrome frame: the root is made the column of a fixed height the main area is, so the view's own
 * scrollers scroll in it as they do on the page. */
async function opened(options: { readonly viewport?: typeof PHONE; readonly height?: number } = {}) {
	const page = await componentPage({ as: "editor", viewport: options.viewport });
	const root = document.getElementById("root");
	assert.ok(root !== null, "the page's root");
	Object.assign(root.style, {
		display: "flex",
		flexDirection: "column",
		height: `${options.height ?? options.viewport?.height ?? 600}px`,
	});
	const folder = await libraryFolder();
	const library = await page.make(LibraryKind, { name: "Notes", input: { folder } });
	page.show(library, LibraryView);
	return { page, folder, library, remove: () => removeFolder(folder) };
}

/** The article's scroller. */
const article = () => document.querySelector<HTMLElement>("[data-jreb-article]");

/** A search box by its label, waited for. */
function page_searchbox(name: string): Promise<HTMLElement> {
	const { findByRole } = getQueriesForElement(document.body);
	return findByRole("searchbox", { name });
}

/** Waits for the first element `selector` matches, as the page's `findBy` queries do. */
async function waitForElement<T extends HTMLElement = HTMLElement>(selector: string): Promise<T> {
	return waitFor(() => {
		const element = document.querySelector<T>(selector);
		assert.ok(element !== null, `${selector} is drawn`);
		return element;
	});
}

/** The arrival address of a link to the view's piece, as the link's `href` is written (the page resolves it on arrival). */
const arrival = (page: ComponentPage, library: string, piece: readonly string[]) =>
	`/at/w/${page.team}/t/${library}/-/${piece.map(encodeURIComponent).join("/")}?view=${LibraryView}`;

/** The index's search field, waited for (the kit's `SearchField` is the input). */
const searchInput = () => page_searchbox("Find in notes…");

/** A note's row in the index (a tree item, so by its attribute), waited for. */
const noteRow = (file: string) => waitForElement(`[data-jreb-index] [data-jreb-note="${file}"]`);

/** Opens note `file` from the index by its row, opening its folder's row first when the folder is closed. */
async function openNote(page: ComponentPage, file: string): Promise<void> {
	const folder = file.slice(0, file.lastIndexOf("/"));
	if (folder !== "") {
		const row = document.querySelector<HTMLElement>(`[data-jreb-index] [data-jreb-folder="${folder}"]`);
		if (row?.getAttribute("aria-expanded") === "false") await page.user.click(row);
	}
	await page.user.click(await noteRow(file));
}

it("shows the tree with its folder and the current note, and finds notes by words", async () => {
	const { page, library, remove } = await opened();
	try {
		await page.screen.findByRole("heading", { name: "Field guide" });
		// The title row names the note and the folder.
		assert.match(document.querySelector("[data-jreb-title]")?.textContent ?? "", /README\.md/);
		await page.screen.findByRole("tree", { name: "Index" });
		const current = document.querySelector('[data-jreb-note="README.md"]');
		assert.equal(current?.getAttribute("aria-current"), "page", "the start's note is current");
		await noteRow("math.md");
		// The folder's note is a link to its page once the folder opens: the arrival address of the view's piece.
		await page.user.click(document.querySelector<HTMLElement>('[data-jreb-folder="notes"]')!);
		const guide = await noteRow("notes/Guide.md");
		assert.equal(guide.tagName, "A", "a link");
		assert.equal(
			guide.getAttribute("href"),
			arrival(page, library, ["~", "notes", "Guide.md"]),
			"the arrival address",
		);
		// Find: the words filter the tree by a note's name and list the hits in the notes' text.
		await page.user.click(page.screen.getByRole("button", { name: "Find" }));
		await page.user.type(await searchInput(), "guide");
		await waitFor(() =>
			assert.ok(document.querySelector('[data-jreb-index] [data-jreb-note="math.md"]') === null, "filtered"),
		);
		await waitForElement('[data-jreb-index] [data-jreb-note="notes/Guide.md"]');
		await page.user.click(page.screen.getByRole("button", { name: "Clear the search" }));
		await page.user.type(await searchInput(), "special phrase");
		await waitFor(() => assert.ok(document.querySelector("[data-jreb-index-empty]") !== null, "no note is named so"));
		await page.screen.findByText("Matches");
		await waitForElement('[data-jreb-hit-rows] [data-jreb-note="notes/Guide.md"]');
		assert.match(document.querySelector("[data-jreb-count]")?.textContent ?? "", /6 notes/);
	} finally {
		await remove();
	}
});

it("draws the fixture's note with every kind it holds", async () => {
	const { page, library, remove } = await opened();
	try {
		await page.screen.findByRole("heading", { name: "Field guide" });
		assert.equal(library.length > 0, true);
		assert.ok(article()?.hasAttribute("data-selectable"), "Select all takes the article");
		assert.equal(document.querySelector('[data-jreb-heading="field-guide"]')?.textContent, "Field guide");
		// The wiki link leads to the other note at its heading, by the address.
		const link = document.querySelector<HTMLAnchorElement>(
			'a[data-jreb-link="local"][data-jreb-file="notes/Guide.md"]',
		);
		assert.ok(link !== null, "the wiki link");
		assert.equal(link.textContent, "the second setup");
		assert.equal(
			link.getAttribute("href"),
			arrival(page, library, LibraryRoute.format(pageSpot("notes/Guide.md", { kind: "heading", id: "setup-1" }))),
			"the link's arrival address names the view and the piece",
		);
		// A closed callout folds its text under its title.
		const callout = document.querySelector<HTMLElement>('[data-jreb-callout="tip"]');
		assert.ok(callout !== null, "the callout");
		assert.equal(callout.dataset.open, undefined, "closed");
		assert.equal(callout.querySelector("summary")?.textContent, "Tip — A short tip");
		assert.equal(callout.querySelector("details")?.open, false);
		// Three lists of one item each, as written with three markers.
		assert.equal(document.querySelectorAll("[data-jreb-article] ul").length, 3);
		// The table: a head, right-aligned Action, inline content inside cells.
		const table = document.querySelector("[data-jreb-article] table");
		assert.ok(table !== null, "the table");
		assert.deepEqual(
			[...table.querySelectorAll("th")].map((th) => th.textContent),
			["Key", "Action"],
		);
		assert.equal(table.querySelectorAll("tbody tr").length, 3);
		// Inline code and bold as Elanor draws them.
		assert.equal(document.querySelector("[data-jreb-code]")?.textContent, "md-explorer web");
		assert.ok(
			[...document.querySelectorAll("[data-jreb-article] strong")].some((strong) => strong.textContent === "Copy"),
			"bold as Elanor draws it",
		);
		// The backlinks of the start's note: the other note links here.
		await page.screen.findByText("Linked from");
		await waitForElement('[data-jreb-backlink-rows] [data-jreb-note="notes/Guide.md"]');
	} finally {
		await remove();
	}
});

it("draws properties before the text, headings by their ids, a Mermaid diagram through the page's engine and the link home", async () => {
	const { page, remove } = await opened();
	try {
		await page.screen.findByRole("heading", { name: "Field guide" });
		await openNote(page, "notes/Guide.md");
		await waitForElement('[data-jreb-heading="setup"]');
		const properties = document.querySelector("[data-jreb-properties]");
		assert.ok(properties !== null, "the properties");
		assert.deepEqual(
			[...properties.querySelectorAll("dt")].map((dt) => dt.textContent),
			["title", "tags"],
		);
		assert.equal(properties.querySelector("dd")?.textContent, "Release notes");
		assert.deepEqual(
			[...document.querySelectorAll<HTMLElement>("[data-jreb-article] [data-jreb-heading]")].map(
				(h) => h.dataset.jrebHeading,
			),
			["guide", "setup", "setup-1"],
		);
		// Mermaid: the diagram engine draws an SVG once loaded (its code block gives way to the figure).
		const figure = await waitForElement('[data-jreb-article] figure[data-state="drawn"]');
		assert.ok(figure.querySelector("svg") !== null, "drawn as SVG");
		// Non-ASCII text and the entity as written; the link home.
		await page.screen.findByText("This Café has 東京 and 👩‍💻.");
		assert.ok(
			[...document.querySelectorAll("[data-jreb-article] p")].some((p) => p.textContent?.includes("AT&T")),
			"the entity as written",
		);
		const home = document.querySelector<HTMLAnchorElement>('a[data-jreb-link="local"][data-jreb-file="README.md"]');
		assert.equal(home?.textContent, "Return home");
	} finally {
		await remove();
	}
});

it("draws a formula through the page's engine", async () => {
	const { page, remove } = await opened();
	try {
		await page.screen.findByRole("heading", { name: "Field guide" });
		await openNote(page, "math.md");
		await page.screen.findByRole("heading", { name: "Formulas" });
		const formula = document.querySelector<HTMLElement>("[data-jreb-article] [data-tex]");
		assert.ok(formula !== null, "the formula");
		assert.equal(formula.dataset.tex, "$$\ne^{i\\pi} + 1 = 0\n$$");
		await waitFor(() => assert.equal(formula.dataset.state, "drawn"));
	} finally {
		await remove();
	}
});

it("draws tasks, picks a note for a wiki link naming two, an external link's attributes, a picture through the asset route and a footnote", async () => {
	const { page, remove } = await opened();
	try {
		await page.screen.findByRole("heading", { name: "Field guide" });
		await openNote(page, "More.md");
		await page.screen.findByRole("heading", { name: "More" });
		// Tasks: two checkboxes, the first ticked, read only as the library is.
		const boxes = document.querySelectorAll<HTMLElement>("[data-jreb-article] [role='checkbox']");
		assert.equal(boxes.length, 2);
		assert.equal(boxes[0]?.getAttribute("aria-checked"), "true");
		assert.equal(boxes[1]?.getAttribute("aria-checked"), "false");
		// The ambiguous link opens the two candidates in a popover; the pick goes to the note.
		await page.user.click(await page.screen.findByRole("button", { name: "Setup" }));
		await waitForElement('[data-jreb-candidate="Setup.md"]');
		assert.ok(document.querySelector('[data-jreb-choices][role="dialog"]') !== null, "the popover");
		await page.user.click(document.querySelector<HTMLElement>('[data-jreb-candidate="Setup.markdown"]')!);
		await page.screen.findByRole("heading", { name: "Setup B" });
		assert.ok(page.moves.some((move) => move.kind === "push" && move.to.includes("Setup.markdown")));
		// Back to the note with the rest.
		await openNote(page, "More.md");
		await page.screen.findByRole("heading", { name: "More" });
		// An external link opens a new tab with neither this page nor its address, titled as written.
		const away = document.querySelector<HTMLAnchorElement>('a[data-jreb-link="external"]');
		assert.equal(away?.href, "https://pi.dev/");
		assert.equal(away?.target, "_blank");
		assert.ok(away?.rel.includes("noreferrer") && away.rel.includes("noopener"));
		assert.equal(away?.title, "Pi's home");
		// A picture of the library by the address `asset` answers: the route's, signed for the reader (the page sets no
		// cookie), and its bytes come through it.
		const picture = await waitForElement<HTMLImageElement>(
			'img[data-jreb-picture="asset"][data-jreb-asset="pictures/pixel.png"]',
		);
		const source = new URL(picture.src);
		assert.equal(picture.alt, "A pixel");
		assert.equal(source.origin, location.origin);
		assert.match(source.pathname, /^\/x\/md-explorer\/asset\/[^/]+\/[^/]+\/pictures\/pixel\.png$/);
		assert.ok(source.searchParams.has("pi-roam-token"), "signed for the reader");
		assert.ok(
			page.calls.log.some((entry) => entry.method === "asset"),
			"the address was asked of the kind",
		);
		await waitFor(() => assert.equal(picture.naturalWidth, 1, "the picture's bytes came through the route"));
		const reached = await fetch(source, { credentials: "same-origin" });
		assert.equal(reached.status, 200);
		assert.equal(reached.headers.get("content-type"), "image/png");
		// A footnote's reference scrolls to its definition; a missing link is marked unresolved.
		assert.ok(document.querySelector("[data-jreb-footref]")?.textContent === "1");
		assert.ok(document.querySelector("[data-jreb-footnote] [data-jreb-heading]") === null);
		assert.match(document.querySelector("[data-jreb-footnote]")?.textContent ?? "", /The footnote's text\./);
		assert.ok(document.querySelector('[data-jreb-link="unresolved"]')?.textContent === "nowhere");
		assert.ok(document.querySelector("[data-jreb-article] del")?.textContent === "struck");
		// A hard break as a `<br>`, an ordered list, a rule.
		assert.ok(document.querySelector("[data-jreb-article] p br") !== null, "the hard break");
		assert.equal(document.querySelector("[data-jreb-article] ol")?.children.length, 2);
		assert.ok(document.querySelector("[data-jreb-article] [role='separator']") !== null, "the rule");
	} finally {
		await remove();
	}
});

it("returns from a heading to the note before on Back", async () => {
	const { page, remove } = await opened();
	try {
		await page.screen.findByRole("heading", { name: "Field guide" });
		const before = location.pathname + location.search;
		await page.user.click(await page.screen.findByRole("link", { name: "the second setup" }));
		await waitFor(() =>
			assert.ok(document.querySelector('[data-jreb-heading="setup-1"]') !== null, "the other note"),
		);
		assert.notEqual(location.pathname + location.search, before, "a step");
		assert.match(location.pathname, /\/notes\/Guide\.md\/h\/setup-1$/);
		history.back();
		await page.screen.findByRole("heading", { name: "Field guide" });
		assert.equal(location.pathname + location.search, before, "Back lands on the note before");
	} finally {
		await remove();
	}
});

/** Read the first Setup by scrolling the plain file, not by opening a heading link. */
async function readSetup(page: ComponentPage) {
	await page.screen.findByRole("heading", { name: "Field guide" });
	await openNote(page, "notes/Guide.md");
	await waitForElement('[data-jreb-article] figure[data-state="drawn"]');
	assert.match(location.pathname, /\/notes\/Guide\.md$/);
	const setup = await waitForElement('[data-jreb-heading="setup"]');
	setup.scrollIntoView({ block: "start" });
	await page.loaded();
}

/** The right file alone isn't enough: the first Setup must actually be at the top. */
async function expectSetup() {
	const setup = await waitForElement('[data-jreb-heading="setup"]');
	const scroller = article();
	assert.ok(scroller !== null);
	await waitFor(() =>
		assert.ok(Math.abs(setup.getBoundingClientRect().top - scroller.getBoundingClientRect().top) < 8),
	);
}

it("resumes the visible heading only in the library where it was read", async () => {
	const { page, library, folder, remove } = await opened({ height: 400 });
	try {
		await readSetup(page);
		page.render(null);
		await waitFor(() => assert.ok(article() === null));
		// A second library of the very same folder has its own reading position.
		const other = await page.make(LibraryKind, { name: "Other", input: { folder } });
		page.show(other, LibraryView);
		await page.screen.findByRole("heading", { name: "Field guide" });
		await page.loaded();
		page.show(library, LibraryView);
		await expectSetup();
		await waitFor(() => assert.match(location.pathname, /\/notes\/Guide\.md\/h\/setup$/));
		assert.equal(page.moves.at(-1)?.kind, "replace", "resuming adds no history step");
		await openNote(page, "README.md");
		await page.screen.findByRole("heading", { name: "Field guide" });
		assert.match(location.pathname, /\/README\.md$/, "the explicit link wins");
	} finally {
		await remove();
	}
});

it("returns on Back to the heading read by scrolling a plain file", async () => {
	const { page, remove } = await opened({ height: 400 });
	try {
		await readSetup(page);
		// An index link leaves the article's scroll position alone as we follow it.
		await openNote(page, "math.md");
		await page.screen.findByRole("heading", { name: "Formulas" });
		await page.loaded();
		history.back();
		await expectSetup();
	} finally {
		await remove();
	}
});

it("returns on Back to the heading read after following a different heading link", async () => {
	const { page, remove } = await opened({ height: 400 });
	try {
		await page.user.click(await page.screen.findByRole("link", { name: "the second setup" }));
		await waitForElement('[data-jreb-article] figure[data-state="drawn"]');
		assert.match(location.pathname, /\/h\/setup-1$/);
		const setup = await waitForElement('[data-jreb-heading="setup"]');
		// A pointer press ends the initial placement while the diagram settles.
		setup.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
		setup.scrollIntoView({ block: "start" });
		await page.loaded();
		await openNote(page, "math.md");
		await page.screen.findByRole("heading", { name: "Formulas" });
		await page.loaded();
		history.back();
		await expectSetup();
	} finally {
		await remove();
	}
});

it("falls back to the initial note when the last note was removed", async () => {
	const { page, library, folder, remove } = await opened();
	try {
		await page.screen.findByRole("heading", { name: "Field guide" });
		await openNote(page, "math.md");
		await page.screen.findByRole("heading", { name: "Formulas" });
		await page.loaded();
		page.render(null);
		await waitFor(() => assert.ok(article() === null));
		await removeNote(folder, "math.md");
		const held = withTicks(
			await page.host.get(LibraryKind.contract, { workspace: page.team, thing: library }, context),
			"read",
		);
		assert.ok(held !== undefined);
		await held.refresh({}, context);
		page.show(library, LibraryView);
		await page.screen.findByRole("heading", { name: "Field guide" });
		await waitFor(() => assert.match(location.pathname, /\/README\.md$/));
	} finally {
		await remove();
	}
});

it("marks a search hit and scrolls it into view", async () => {
	const { page, remove } = await opened();
	try {
		await page.screen.findByRole("heading", { name: "Field guide" });
		await page.user.click(page.screen.getByRole("button", { name: "Find" }));
		await page.user.type(await searchInput(), "special phrase");
		await page.user.click(await waitForElement('[data-jreb-hit-rows] [data-jreb-note="notes/Guide.md"]'));
		const marks = await page.screen.findAllByText("special", { selector: "mark" });
		assert.ok(marks.length > 0, "the hit is marked");
		const mark = document.querySelector<HTMLElement>("[data-jreb-hit]");
		const scroller = article();
		assert.ok(mark !== null && scroller !== null);
		const box = mark.getBoundingClientRect();
		const pane = scroller.getBoundingClientRect();
		assert.ok(box.top >= pane.top && box.top < pane.bottom, "in view");
		assert.ok(scroller.scrollTop > 0, "scrolled");
	} finally {
		await remove();
	}
});

it("follows the scroll in the contents", async () => {
	// A page as high as a small window: the note scrolls within it.
	const { page, remove } = await opened({ height: 400 });
	try {
		await page.screen.findByRole("heading", { name: "Field guide" });
		await openNote(page, "notes/Guide.md");
		await waitForElement('[data-jreb-heading="setup"]');
		// The diagram's drawing moves what is below it: measured once it is drawn.
		await waitForElement('[data-jreb-article] figure[data-state="drawn"]');
		await page.user.click(page.screen.getByRole("button", { name: "Contents" }));
		const first = await waitForElement('[data-jreb-outline="guide"]');
		await waitFor(() => assert.equal(first.getAttribute("aria-current"), "true", "the first heading is in view"));
		// The person scrolls to the first Setup heading: the contents mark follows.
		const scroller = article();
		const setup = document.querySelector<HTMLElement>('[data-jreb-heading="setup"]');
		assert.ok(scroller !== null && setup !== null);
		scroller.scrollTo({
			top: setup.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop,
		});
		await waitFor(() =>
			assert.equal(
				document.querySelector('[data-jreb-outline="setup"]')?.getAttribute("aria-current"),
				"true",
				"the heading in view",
			),
		);
		// A press on a heading of the contents scrolls the article there (the properties above it stay above).
		await page.user.click(document.querySelector<HTMLElement>('[data-jreb-outline="guide"]')!);
		const guide = document.querySelector<HTMLElement>('[data-jreb-heading="guide"]');
		assert.ok(guide !== null);
		await waitFor(() =>
			assert.ok(
				Math.abs(guide.getBoundingClientRect().top - scroller.getBoundingClientRect().top) < 8,
				"the heading at the top",
			),
		);
		await waitFor(() => assert.equal(first.getAttribute("aria-current"), "true", "the first heading again"));
	} finally {
		await remove();
	}
});

it("lists the graph's notes and opens one", async () => {
	const { page, remove } = await opened();
	try {
		await page.screen.findByRole("heading", { name: "Field guide" });
		await page.user.click(page.screen.getByRole("button", { name: "Graph" }));
		await waitForElement('[data-jreb-plot] [data-jreb-node="notes/Guide.md"]');
		await waitForElement('[data-jreb-graph-node="notes/Guide.md"]');
		assert.ok(document.querySelector('[data-jreb-node="README.md"][data-current]') !== null, "the note asked about");
		assert.equal((await page.screen.findByRole("button", { name: "Links" })).getAttribute("aria-pressed"), "true");
		// The scope is the address's, replaced in place.
		await page.user.click(await page.screen.findByRole("button", { name: "Linked from" }));
		await waitFor(() => assert.match(location.pathname, /~graph\/README\.md\/in$/));
		assert.ok(page.moves.at(-1)?.kind === "replace", "the scope is replaced in place");
		await page.user.click(await waitForElement('[data-jreb-graph-node="notes/Guide.md"]'));
		await waitForElement('[data-jreb-heading="setup"]');
	} finally {
		await remove();
	}
});

it("shows the source and scrolls to the backlinks", async () => {
	const { page, remove } = await opened();
	try {
		await page.screen.findByRole("heading", { name: "Field guide" });
		// The backlinks under the article, scrolled to by the header's button.
		await page.screen.findByRole("heading", { name: "Linked from" });
		await page.user.click(page.screen.getByRole("button", { name: "Backlinks" }));
		const backlinks = document.querySelector<HTMLElement>("[data-jreb-backlinks]");
		assert.ok(backlinks !== null);
		let pane = article()?.getBoundingClientRect();
		let box = backlinks.getBoundingClientRect();
		assert.ok(pane !== undefined && box.top >= pane.top && box.top < pane.bottom, "in view");
		// The source as it is, Select all taking it.
		await page.user.click(page.screen.getByRole("button", { name: "Source" }));
		const raw = document.querySelector<HTMLElement>("[data-jreb-raw][data-selectable]");
		assert.ok(raw !== null && (raw.textContent ?? "").startsWith("# Field guide"), "the source");
		assert.equal(raw.scrollTop, 0);
		// Back on the page: the article's scroller is where it was.
		await page.user.click(page.screen.getByRole("button", { name: "Source" }));
		await page.screen.findByRole("heading", { name: "Field guide" });
		pane = article()?.getBoundingClientRect();
		box = document.querySelector<HTMLElement>("[data-jreb-backlinks]")?.getBoundingClientRect() ?? box;
		assert.ok(pane !== undefined && box.top >= pane.top && box.top < pane.bottom, "the scroller kept its place");
	} finally {
		await remove();
	}
});

it("sets the article and the editor's preview in the UI typeface throughout", async () => {
	const { page, remove } = await opened();
	try {
		await page.screen.findByRole("heading", { name: "Field guide" });
		// Elanor's prose root and its headings carry the prose (serif) family: the note's body overrides both with the UI family.
		const family = (selector: string) => getComputedStyle(document.querySelector(selector) as Element).fontFamily;
		const prose = document.createElement("span");
		prose.style.fontFamily = "var(--semantic-typography-prose-primary-font-family)";
		document.body.append(prose);
		const serif = getComputedStyle(prose).fontFamily;
		prose.remove();
		const headings = ["h1", "h2"].map((tag) => family(`[data-jreb-article] ${tag}`));
		const body = family("[data-jreb-article] p");
		const outside = family("[data-jreb-count]");
		assert.match(outside, /Niphra Sans/, "the UI family is the page's");
		assert.notEqual(serif, outside, "the prose family differs");
		assert.deepEqual(headings, [outside, outside], "the headings are in the UI family");
		assert.equal(body, outside, "the body is in the UI family");
		assert.match(family("[data-jreb-article] code"), /Niphra Mono/, "code keeps its family");
		// The editor's preview draws the same body: its headings and text are in the UI family too, its code in the code family.
		await page.user.click(await page.screen.findByRole("button", { name: "Edit" }));
		await waitFor(() => assert.ok(document.querySelector("[data-jreb-preview] h1") !== null, "the preview"));
		assert.equal(family("[data-jreb-preview] h1"), outside, "the preview's heading");
		assert.equal(family("[data-jreb-preview] p"), outside, "the preview's text");
		assert.match(family("[data-jreb-preview] code"), /Niphra Mono/, "the preview's code");
		assert.match(family("[data-jreb-source]"), /Niphra Mono/, "the source is in the code family");
	} finally {
		await remove();
	}
});

it("opens the index as a drawer on a phone", async () => {
	const { page, remove } = await opened({ viewport: PHONE });
	try {
		await page.screen.findByRole("heading", { name: "Field guide" });
		assert.ok(document.querySelector("[data-jreb-index]") === null, "no index column");
		await page.user.click(page.screen.getByRole("button", { name: "Index" }));
		const dialog = await page.screen.findByRole("dialog");
		assert.match(dialog.textContent ?? "", /Index/);
		const math = await waitForElement('[role="dialog"] [data-jreb-note="math.md"]');
		assert.ok(dialog.contains(math), "the drawer's tree lists the note");
		await page.user.click(math);
		await page.screen.findByRole("heading", { name: "Formulas" });
		assert.ok(page.screen.queryByRole("dialog") === null, "the drawer went with the move");
	} finally {
		await remove();
	}
});
