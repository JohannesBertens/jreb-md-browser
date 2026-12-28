// The plugin applied again and again under an open page, a server and a session's worker (`hotSwapProbe`, the idle lane):
// nothing of a generation that should be gone stays alive, not the compiled module, not a library's reader (a library is
// opened once, then never rendered again), not the holder that keeps it between calls. Needs Chrome or Chromium
// (`CHROMIUM_BIN` names one it doesn't find by itself).
import assert from "node:assert/strict";
import { cp, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { type Context, BACKGROUND_CONTEXT as context, type ThingId, until } from "@earendil-works/pi-roam/v1";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { makeThing, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { type HotSwapProbeOptions, hotSwapProbe, type TestServer, within } from "@earendil-works/pi-roam/v1/testing";
import { LibraryKind } from "../contract.ts";
import { PLUGIN, type Subject, subject } from "./subject.ts";

const FIXTURES = join(PLUGIN, "..", "fixtures");

/** What the probe's `targets` hands a target maker, and what it answers. */
type Targets = NonNullable<HotSwapProbeOptions["targets"]>;
type Made = Parameters<Targets>[1];
type Target = Awaited<ReturnType<Targets>>[number];

/** A library of `notes` below the probe's project, as a target the tour opens once. */
async function library(server: TestServer, made: Made, notes: string, ctx: Context): Promise<Target> {
	return server.host.root(async (root) => {
		const one = await root.get(OneThing, { kind: ThisDevice.name });
		// This device's one thing implements the machine interface.
		const machine = (await until(one.thing, (value) => value !== "", within("This device", root))) as MachineId;
		const { thing } = await makeThing(
			await root.get(Things, {}),
			LibraryKind,
			{
				workspace: made.project,
				name: "Notes",
				input: { folder: notes, machine },
				by: { kind: "person", person: made.owner },
			},
			root,
		);
		return { path: `/w/${made.pi}/${made.project}/t/${thing satisfies ThingId}` };
	}, ctx);
}

it("keeps nothing of an old generation after its applies", async () => {
	const copy: Subject = await subject();
	const notesRoot = await realpath(await mkdtemp(join(tmpdir(), "jreb-hot-swap-")));
	const notes = join(notesRoot, "fixtures");
	await cp(FIXTURES, notes, { recursive: true });
	try {
		const report = await hotSwapProbe(
			{
				lane: "idle",
				plugins: [copy.dir],
				// A library opened once in the page: its reader, a wasm instance, is held across the applies.
				targets: async (server, made, ctx) => [await library(server, made, notes, ctx)],
			},
			context,
		);
		assert.deepEqual([...report.retained, ...report.applyFailures], [], report.text);
	} finally {
		await copy.remove();
		await rm(notesRoot, { recursive: true, force: true });
	}
});
