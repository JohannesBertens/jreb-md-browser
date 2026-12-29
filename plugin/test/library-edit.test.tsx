// The editor in a page of a real browser on the real kind (`componentPage`, run from a copy of the plugin by `page.ts`): the
// library a temp copy of the fixtures (`library.node.ts`), so Save writes a real file, a change on disk is a real conflict,
// and a refresh brings a real `changed` event. Edit for an editor and none for a Viewer; the preview shows typed text after
// the pause, its links inert; Save writes the file and returns to reading; an unchanged Save calls nothing and leaves the
// file's time; a conflict keeps the draft with Copy draft, Reload disk and keep editing, and a move away keeps it too
// (the banner's Resume); Cancel with changes asks and without leaves; the narrow switch; Ctrl+S; Esc; a CRLF paste sent as
// LF; a `changed` event during editing; the editor as a window over the page, 80% of the viewport (the whole screen on a
// phone), closed by Save, Cancel, Esc, its × or a press outside as Cancel would. Needs Chrome or Chromium (`CHROMIUM_BIN`
// names one it doesn't find by itself).

import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context, type ThingId, withTicks } from "@earendil-works/pi-roam/v1";
import { PHONE } from "@earendil-works/pi-roam/v1/testing";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { LibraryKind, LibraryView } from "../contract.ts";
import { libraryFolder, noteOnDisk, removeFolder, writeNote } from "./library.node.ts";

/** A page with a library of a folder made for the case, shown at README; `folder` removed at the case's end. The page of a
 * component test has no chrome frame: the root is made the column of a fixed height the main area is. */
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
	await page.screen.findByRole("heading", { name: "Field guide" });
	return { page, folder, library, remove: () => removeFolder(folder) };
}

/** The editor's window (the modal's popup), waited for. */
const window = () => waitForElement<HTMLElement>("[data-jreb-editor]");

/** How far two numbers are apart, for "about". */
const near = (a: number, b: number, tolerance: number) => Math.abs(a - b) <= tolerance;

/** The editor's source field, waited for. */
const source = () =>
	waitFor(() => {
		const area = document.querySelector<HTMLTextAreaElement>("[data-jreb-source]");
		assert.ok(area !== null, "the source field");
		return area;
	});

/** Enters the editor of the note shown. */
async function edit(page: ComponentPage): Promise<HTMLTextAreaElement> {
	await page.user.click(await page.screen.findByRole("button", { name: "Edit" }));
	return source();
}

/** Whether an element shows (laid out: neither it nor an ancestor `display: none`). */
const shown = (element: Element | null) => element !== null && (element as HTMLElement).offsetParent !== null;

/** Sets the field's value as a paste would (the native setter, then an input event), CRLF kept as typed. */
function paste(area: HTMLTextAreaElement, text: string): void {
	const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;
	assert.ok(set !== undefined, "the textarea's value setter");
	set.call(area, text);
	area.dispatchEvent(new Event("input", { bubbles: true }));
}

it("offers Edit to an editor and not to a Viewer", async () => {
	const { page, remove } = await opened();
	try {
		assert.ok((await page.screen.findByRole("button", { name: "Edit" })) !== null, "an editor's");
		await page.setRole("viewer");
		await waitFor(() => assert.ok(page.screen.queryByRole("button", { name: "Edit" }) === null, "not a Viewer's"));
		await page.setRole("editor");
		await page.screen.findByRole("button", { name: "Edit" });
	} finally {
		await remove();
	}
});

it("opens the editor as a window over the page, 80% of the viewport, with the split at 1280", async () => {
	const { page, remove } = await opened();
	try {
		await edit(page);
		const box = (await window()).getBoundingClientRect();
		assert.ok(near(box.width, innerWidth * 0.8, 8), `the width is 80%: ${box.width} of ${innerWidth}`);
		assert.ok(near(box.height, innerHeight * 0.8, 8), `the height is 80%: ${box.height} of ${innerHeight}`);
		assert.ok(near(box.left + box.width / 2, innerWidth / 2, 1), "centered");
		// Wide enough for the split: both panes show, the toggle in the toolbar, no switch.
		assert.ok(shown(document.querySelector("[data-jreb-source]")), "the source shows");
		await waitFor(() =>
			assert.ok(shown(document.querySelector("[data-jreb-preview]")), "the preview shows beside it"),
		);
		assert.ok(shown(document.querySelector("[data-jreb-layout='split']")), "the split toggle");
		assert.ok(!shown(document.querySelector("[data-jreb-pane='source']")), "no narrow switch");
		assert.equal(
			await page.screen.findByRole("dialog").then((d) => d.hasAttribute("data-jreb-editor")),
			true,
			"a dialog",
		);
	} finally {
		await remove();
	}
});

it("shows typed text in the preview after the pause, its links inert, and the source keeps the focus", async () => {
	const { page, remove } = await opened();
	try {
		const area = await edit(page);
		assert.ok(document.activeElement === area, "the source has the focus");
		await waitFor(() =>
			assert.match(document.querySelector("[data-jreb-preview]")?.textContent ?? "", /Field guide/),
		);
		// A preview's links are text: following one is reading's.
		assert.ok(document.querySelector("[data-jreb-preview] a") === null, "no link in the preview");
		assert.match(document.querySelector("[data-jreb-preview]")?.textContent ?? "", /the second setup/);
		await page.user.type(area, "A draft typed here. ");
		await waitFor(() =>
			assert.match(
				document.querySelector("[data-jreb-preview]")?.textContent ?? "",
				/A draft typed here\./,
				"the preview follows",
			),
		);
		assert.ok(document.activeElement === area, "the source keeps the focus while the preview updates");
		// Save is offered once the text changed.
		assert.equal((await page.screen.findByRole<HTMLButtonElement>("button", { name: "Save" })).disabled, false);
	} finally {
		await remove();
	}
});

it("saves through the file and returns to reading the saved text", async () => {
	const { page, folder, remove } = await opened();
	try {
		const before = await noteOnDisk(folder, "README.md");
		await edit(page);
		// A new paragraph where the field's caret is.
		await page.user.keyboard("{Enter}{Enter}Saved from the editor.");
		await page.user.click(await page.screen.findByRole("button", { name: "Save" }));
		await waitFor(() => assert.ok(document.querySelector("[data-jreb-editor]") === null, "the window closed"));
		assert.ok(page.screen.queryByRole("dialog") === null, "no dialog left");
		// Reading the saved note: its page names the new paragraph, and the file on disk holds it, nothing else changed.
		await waitFor(() =>
			assert.match(
				document.querySelector("[data-jreb-article]")?.textContent ?? "",
				/Saved from the editor\./,
				"the saved text",
			),
		);
		assert.match(location.pathname, /\/~\/README\.md$/, "reading the note, in place of the editor's entry");
		const after = await noteOnDisk(folder, "README.md");
		assert.equal(
			after.text.replace("\n\nSaved from the editor.", ""),
			before.text,
			"the text, with the paragraph added",
		);
		assert.ok(after.mtimeMs >= before.mtimeMs, "written");
		assert.ok(document.querySelector("[data-jreb-drafts]") === null, "no draft kept");
	} finally {
		await remove();
	}
});

it("writes nothing on an unchanged Save, and leaves at once", async () => {
	const { page, folder, remove } = await opened();
	try {
		const before = await noteOnDisk(folder, "README.md");
		const area = await edit(page);
		assert.equal(
			(await page.screen.findByRole<HTMLButtonElement>("button", { name: "Save" })).disabled,
			true,
			"nothing to save",
		);
		const saves = page.calls.log.filter((entry) => entry.method === "save").length;
		await page.user.keyboard("{Control>}s{/Control}");
		await waitFor(() => assert.ok(document.querySelector("[data-jreb-editor]") === null, "the editor left"));
		assert.equal(page.calls.log.filter((entry) => entry.method === "save").length, saves, "no save asked");
		const after = await noteOnDisk(folder, "README.md");
		assert.equal(after.text, before.text);
		assert.equal(after.mtimeMs, before.mtimeMs, "the file untouched");
		assert.ok(area.isConnected === false);
	} finally {
		await remove();
	}
});

it("keeps a conflicting draft with its ways out, and a move away keeps it too", async () => {
	const { page, folder, remove } = await opened();
	try {
		const area = await edit(page);
		await page.user.type(area, "{End}{Enter}{Enter}My change.{Enter}");
		// Another writer changes the file after the draft began.
		await writeNote(folder, "README.md", "# Field guide, changed elsewhere\n");
		await page.user.click(await page.screen.findByRole("button", { name: "Save" }));
		const refusal = await waitForElement("[data-jreb-refusal]");
		assert.match(refusal.textContent ?? "", /changed on disk/i, "the conflict's words");
		assert.match(
			document.querySelector<HTMLTextAreaElement>("[data-jreb-source]")?.value ?? "",
			/My change\./,
			"the draft stays",
		);
		// Copy draft: the clipboard has the draft, and the line says so.
		await page.user.click(await page.screen.findByRole("button", { name: "Copy draft" }));
		await waitFor(() => assert.match(document.querySelector("[data-jreb-edit-state]")?.textContent ?? "", /Copied/));
		await waitFor(async () => assert.match(await navigator.clipboard.readText(), /My change\./));
		// Keep editing: the refusal goes, the draft stays.
		await page.user.click(await page.screen.findByRole("button", { name: "Keep editing" }));
		await waitFor(() => assert.ok(document.querySelector("[data-jreb-refusal]") === null, "editing again"));
		assert.match(document.querySelector<HTMLTextAreaElement>("[data-jreb-source]")?.value ?? "", /My change\./);
		// A move away (Back) keeps the draft: reading shows it, and Resume brings it back.
		history.back();
		await waitFor(() => assert.ok(document.querySelector("[data-jreb-editor]") === null, "reading"));
		await page.screen.findByText(/Unsaved draft of README\.md/);
		await page.user.click(await page.screen.findByRole("button", { name: "Resume" }));
		const again = await source();
		assert.match(again.value, /My change\./, "the draft resumed");
		// Reload disk, asked first: the file's text replaces the draft.
		await page.user.click(await page.screen.findByRole("button", { name: "Save" }));
		await waitForElement("[data-jreb-refusal]");
		await page.user.click(await page.screen.findByRole("button", { name: "Reload disk" }));
		await waitForElement("[data-jreb-question]");
		await page.user.click(await page.screen.findByRole("button", { name: "Reload" }));
		await waitFor(() =>
			assert.equal(
				document.querySelector<HTMLTextAreaElement>("[data-jreb-source]")?.value,
				"# Field guide, changed elsewhere\n",
			),
		);
		assert.ok(document.querySelector("[data-jreb-refusal]") === null, "the conflict gone");
	} finally {
		await remove();
	}
});

it("asks before Cancel drops a changed draft, and leaves at once otherwise", async () => {
	const { page, remove } = await opened();
	try {
		let area = await edit(page);
		await page.user.keyboard("{Escape}");
		await waitFor(() => assert.ok(document.querySelector("[data-jreb-editor]") === null, "unchanged: left"));
		assert.ok(document.querySelector("[data-jreb-drafts]") === null, "nothing kept");
		area = await edit(page);
		await page.user.type(area, "Touched");
		await page.user.keyboard("{Escape}");
		const question = await waitForElement("[data-jreb-question]");
		assert.match(question.textContent ?? "", /Discard your changes\?/);
		await page.user.click(await page.screen.findByRole("button", { name: "Keep editing" }));
		await waitFor(() => assert.ok(document.querySelector("[data-jreb-question]") === null, "the question gone"));
		assert.ok(document.querySelector("[data-jreb-editor]") !== null, "still editing, the window open");
		assert.match(document.querySelector<HTMLTextAreaElement>("[data-jreb-source]")?.value ?? "", /Touched/);
		await page.user.keyboard("{Escape}");
		await page.user.click(await page.screen.findByRole("button", { name: "Discard" }));
		await waitFor(() => assert.ok(document.querySelector("[data-jreb-editor]") === null, "left after discarding"));
		assert.ok(document.querySelector("[data-jreb-drafts]") === null, "nothing kept");
	} finally {
		await remove();
	}
});

it("closes from its × and from a press outside as Cancel does: asked when changed, at once otherwise", async () => {
	const { page, remove } = await opened();
	try {
		// The × on an unchanged draft: closed at once.
		await edit(page);
		await page.user.click(await waitForElement("[data-jreb-close]"));
		await waitFor(() => assert.ok(document.querySelector("[data-jreb-editor]") === null, "the window closed"));
		assert.ok(document.querySelector("[data-jreb-drafts]") === null, "nothing kept");
		// The × on a changed draft: asked; the window stays.
		await edit(page);
		await page.user.type(await source(), "Touched");
		await page.user.click(await waitForElement("[data-jreb-close]"));
		await waitForElement("[data-jreb-question]");
		assert.ok(document.querySelector("[data-jreb-editor]") !== null, "the window open under the question");
		await page.user.click(await page.screen.findByRole("button", { name: "Discard" }));
		await waitFor(() => assert.ok(document.querySelector("[data-jreb-editor]") === null, "closed after discarding"));
		// A press outside (the backdrop): unchanged, closed at once; changed, asked.
		await edit(page);
		await page.user.mouse.move({ x: 4, y: 4 });
		await page.user.mouse.down();
		await page.user.mouse.up();
		await waitFor(() => assert.ok(document.querySelector("[data-jreb-editor]") === null, "closed from outside"));
		await edit(page);
		await page.user.type(await source(), "Touched");
		await page.user.mouse.move({ x: 4, y: 4 });
		await page.user.mouse.down();
		await page.user.mouse.up();
		await waitForElement("[data-jreb-question]");
		assert.ok(document.querySelector("[data-jreb-editor]") !== null, "asked, the window open");
		await page.user.keyboard("{Escape}");
		await waitFor(() => assert.ok(document.querySelector("[data-jreb-question]") === null, "the question closed"));
		assert.ok(document.querySelector("[data-jreb-editor]") !== null, "still editing");
	} finally {
		await remove();
	}
});

it("fills the screen on a phone, one pane at a time, switched by Source and Preview", async () => {
	const { page, remove } = await opened({ viewport: PHONE });
	try {
		const area = await edit(page);
		const box = (await window()).getBoundingClientRect();
		assert.ok(
			near(box.width, innerWidth, 2) && near(box.height, innerHeight, 2),
			`the whole screen: ${box.width}×${box.height}`,
		);
		assert.ok(shown(area), "the source shows");
		assert.ok(!shown(document.querySelector("[data-jreb-preview]")), "the preview hidden");
		assert.ok(!shown(document.querySelector("[data-jreb-layout='split']")), "no split toggle");
		await page.user.click(await waitForElement("[data-jreb-pane='preview']"));
		await waitFor(() => assert.ok(shown(document.querySelector("[data-jreb-preview]")), "the preview shows"));
		assert.ok(!shown(document.querySelector("[data-jreb-source]")), "the source hidden");
		await page.user.click(await waitForElement("[data-jreb-pane='source']"));
		await waitFor(() => assert.ok(shown(document.querySelector("[data-jreb-source]")), "the source again"));
		assert.ok(document.activeElement === document.querySelector("[data-jreb-source]"), "the field focused again");
	} finally {
		await remove();
	}
});

it("sends a CRLF paste as LF, and Ctrl+S saves", async () => {
	const { page, folder, remove } = await opened();
	try {
		const area = await edit(page);
		paste(area, "A line.\r\nAnother.\r\n");
		await waitFor(() =>
			assert.equal(
				document.querySelector<HTMLTextAreaElement>("[data-jreb-source]")?.value,
				"A line.\nAnother.\n",
				"LF in the draft",
			),
		);
		await page.user.keyboard("{Control>}s{/Control}");
		await waitFor(() => assert.ok(document.querySelector("[data-jreb-editor]") === null, "saved and left"));
		const save = page.calls.log.find((entry) => entry.method === "save");
		assert.ok(save !== undefined, "a save was asked");
		assert.equal((save.args[0] as { text: string }).text, "A line.\nAnother.\n", "sent with LF");
		assert.equal((await noteOnDisk(folder, "README.md")).text, "A line.\nAnother.\n");
	} finally {
		await remove();
	}
});

it("keeps the draft through a changed event, and says so", async () => {
	const { page, folder, library, remove } = await opened();
	try {
		const area = await edit(page);
		await page.user.type(area, "Kept through the change. ");
		await waitFor(() =>
			assert.match(
				document.querySelector("[data-jreb-preview]")?.textContent ?? "",
				/Kept through the change\./,
				"previewed",
			),
		);
		await writeNote(folder, "math.md", "# Formulas, changed\n");
		const held = withTicks(
			await page.host.get(LibraryKind.contract, { workspace: page.team, thing: library as ThingId }, context),
			"read",
		);
		assert.ok(held !== undefined, "Read");
		await held.refresh({}, context);
		await waitFor(() =>
			assert.match(
				document.querySelector("[data-jreb-edit-state]")?.textContent ?? "",
				/library changed; your draft is kept/i,
			),
		);
		assert.match(
			document.querySelector<HTMLTextAreaElement>("[data-jreb-source]")?.value ?? "",
			/Kept through the change\./,
			"the draft kept",
		);
		assert.match(
			document.querySelector("[data-jreb-preview]")?.textContent ?? "",
			/Kept through the change\./,
			"the preview is the draft's",
		);
	} finally {
		await remove();
	}
});

/** Waits for the first element `selector` matches. */
async function waitForElement<T extends HTMLElement = HTMLElement>(selector: string): Promise<T> {
	return waitFor(() => {
		const element = document.querySelector<T>(selector);
		assert.ok(element !== null, `${selector} is drawn`);
		return element;
	});
}
