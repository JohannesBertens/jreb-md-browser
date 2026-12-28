// The make form in a page (`componentPage`, run from a copy of the plugin by `page.ts`): at a project it offers the
// project's own folder first (the nearest session defaults' folder, titled by the place), and a pick readies the form
// with it, so "+ New" at a project, which offers a library first, makes one of the project's notes in two presses.
// Needs Chrome or Chromium (`CHROMIUM_BIN` names one it doesn't find by itself).
import assert from "node:assert/strict";
import { it } from "node:test";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import type { MakeState } from "@earendil-works/pi-roam/v1/web";
import { useMachines } from "@earendil-works/pi-roam/v1/web/environments";
import { waitFor } from "@testing-library/dom";
import type { LibraryInput } from "../contract.ts";
import { LibraryMake } from "../web.tsx";
import { fixturesFolder } from "./fixtures.node.ts";

/** The page's language is English: the words as the person reads them. */
const CHOOSE = "Choose a folder.";
const PLACE_FOLDER = "Notes's folder";

/** The maker `page.make` makes by: the testing plugin's, as server code. */
const BY = { kind: "plugin", plugin: ids.plugin("pi.testing") } as const;

it("offers the project's own folder first, and a pick readies the form with it", async () => {
	const page = await componentPage({ as: "editor" });
	const folder = await fixturesFolder();
	const project = await page.things.makeWorkspace({
		kind: Project.name,
		workspace: page.team,
		name: "Notes",
		input: { folder, machine: await deviceOf(page) },
		by: BY,
	});
	// What the form hands a Make: its state, each time it changes.
	const states: MakeState<LibraryInput>[] = [];
	page.render(
		<LibraryMake
			blocked={false}
			onState={(state) => {
				states.push(state);
			}}
			workspace={project}
		/>,
	);
	await page.loaded();
	assert.deepEqual(states.at(-1), { kind: "missing", line: CHOOSE }, "nothing is chosen yet");
	await page.user.click(await page.screen.findByRole("button", { name: CHOOSE }));
	// The menu's first group is the place's, titled by it, and its one row names the folder.
	const group = (await page.screen.findByText(PLACE_FOLDER)).closest("[data-command-group]");
	const row = group?.querySelector("[data-command-row]");
	assert.ok(row !== null && row !== undefined, "the group offers the folder");
	assert.match(row.getAttribute("data-command-row") ?? "", /fixtures$/);
	await page.user.click(row);
	await waitFor(() => assert.equal(states.at(-1)?.kind, "ready", "the pick readies the form"));
	const ready = states.at(-1);
	assert.ok(ready?.kind === "ready");
	assert.equal(ready.input.folder, folder);
	assert.equal(ready.input.machine, await deviceOf(page));
});

/** This device's machine, as the page knows it at the case's Team (its one machine there). */
async function deviceOf(page: ComponentPage): Promise<MachineId> {
	// The rows' first machine is This device's: the picker lists This device first.
	const found: MachineId[] = [];
	function Devices() {
		const machines = useMachines(page.team);
		const first = machines.kind === "ready" ? machines.rows[0] : undefined;
		if (first !== undefined && !found.includes(first.machine)) found.push(first.machine);
		return null;
	}
	page.render(<Devices />);
	await waitFor(() => assert.ok(found[0] !== undefined, "This device is known at Team"));
	page.render(null);
	return found[0];
}
