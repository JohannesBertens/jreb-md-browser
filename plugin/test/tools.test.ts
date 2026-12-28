// The library kind's tools as an agent calls them from a script (`testHarness`, the plugin a copy `subject()` made):
// each answers what the real server facet answers a reader (`files`, `search`, `backlinks`, `graph`, `outline`), `open`
// answers where to show a page and refuses a heading the note lacks; a library the agents may not read refuses every
// tool with what they may do. The installed names (`tool-names.ts`) are the declaration's, and the agent's tool
// inventory carries them.
import assert from "node:assert/strict";
import { cp, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, until, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { makeThing, makeWorkspace, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import {
	ids,
	Place,
	TEST_MODEL_PROVIDER,
	TEST_PLACES,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { type LibraryId, LibraryKind } from "../contract.ts";
import { jrebPlugin } from "../plugin.ts";
import { BACKLINKS_TOOL, FILES_TOOL, GRAPH_TOOL, OPEN_TOOL, OUTLINE_TOOL, SEARCH_TOOL } from "../tool-names.ts";
import { PLUGIN, type Subject, subject } from "./subject.ts";

const FIXTURES = join(PLUGIN, "..", "fixtures");

/** The plugin's copy the server builds. */
let copy: Subject;
let t: TestServer;
let h: TestHarness;
/** The case's folder: the fixtures. */
let notes: string;
/** A library of `notes` in the agents' session, made as server code. */
let library: LibraryId;
let device: MachineId;
let pi: WorkspaceId;

beforeEach(async () => {
	copy = await subject();
	t = await testServer({ plugins: [copy.dir, TEST_MODEL_PROVIDER, TEST_PLACES] }, context);
	h = await testHarness(t, { plugins: [copy.dir] }, context);
	({ device, pi } = await t.host.root(async (ctx) => {
		const one = await ctx.get(OneThing, { kind: ThisDevice.name });
		// This device's one thing implements the machine interface.
		const machine = (await until(one.thing, (thing) => thing !== "", within("This device", ctx))) as MachineId;
		return { device: machine, pi: await (await ctx.get(Things, {})).pi({}, ctx) };
	}, context));
	notes = await realpath(await mkdtemp(join(tmpdir(), "jreb-tools-")));
	await cp(FIXTURES, notes, { recursive: true });
	// In the agents' own session: its agents are Editors of it, so `read` is theirs.
	library = await libraryOf(notes, h.workspace);
});

afterEach(async () => {
	// The harness closes first (a failing close still closes the server); what the server reported is none.
	try {
		await h?.close(context);
	} finally {
		assert.deepEqual(t?.errors ?? [], [], "no failures in the background");
		await t?.close(context);
		await copy?.remove();
		if (notes !== undefined) await rm(notes, { recursive: true, force: true });
	}
});

/** A library of `folder` in `workspace`, made as the plugin's server code; its id. */
function libraryOf(folder: string, workspace: WorkspaceId): Promise<LibraryId> {
	return t.host.root(
		async (ctx) =>
			(
				await makeThing(
					await ctx.get(Things, {}),
					LibraryKind,
					{
						workspace,
						name: "Notes",
						input: { folder, machine: device },
						by: { kind: "plugin", plugin: ids.plugin(jrebPlugin.name) },
					},
					ctx,
				)
			).thing,
		context,
	);
}

/** The model's answer for one script, then the run's end. */
function _script(code: string) {
	h.respond([
		fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" }),
		fauxAssistantMessage([fauxText("Done.")]),
	]);
}

/** Runs `code` as the agent's one script; the result the model got (its text, whether an error). */
async function scriptResult(code: string): Promise<{ readonly isError: boolean; readonly text: string }> {
	h.respond([
		fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" }),
		fauxAssistantMessage([fauxText("Done.")]),
	]);
	assert.equal((await h.ask("Look at the notes.", context)).status, "done");
	const result = h.results().at(-1);
	assert.ok(result !== undefined, "the script answered");
	return result;
}

/** Runs `code` as the agent's one script and answers the object it returned. */
async function run<T>(code: string): Promise<T> {
	const result = await scriptResult(code);
	assert.equal(result.isError, false, result.text);
	return JSON.parse(result.text.slice(result.text.indexOf("{"))) as T;
}

/** The text of a refused script, as the model reads it. */
async function refusedByAgent(code: string): Promise<string> {
	const result = await scriptResult(code);
	assert.equal(result.isError, true, "the script failed");
	return result.text;
}

describe("the library's tools", () => {
	it("are six, named by their verb under the kind, and in the agent's inventory", async () => {
		// The cards' and the tests' key: the verb's installed name (the agent's tool inventory pins it too).
		assert.deepEqual(
			[FILES_TOOL, SEARCH_TOOL, BACKLINKS_TOOL, GRAPH_TOOL, OUTLINE_TOOL, OPEN_TOOL],
			[
				"jreb__md_explorer__library__files",
				"jreb__md_explorer__library__search",
				"jreb__md_explorer__library__backlinks",
				"jreb__md_explorer__library__graph",
				"jreb__md_explorer__library__outline",
				"jreb__md_explorer__library__open",
			],
		);
		// What `api()` shows the model of the namespace: its description and its six tools, each by its installed
		// name with its parameters.
		const shown = (await scriptResult('const ns = await api("jreb__md_explorer__library"); return String(ns);')).text;
		for (const name of [FILES_TOOL, SEARCH_TOOL, BACKLINKS_TOOL, GRAPH_TOOL, OUTLINE_TOOL, OPEN_TOOL]) {
			assert.ok(shown.includes(name), `${name} is in the inventory`);
		}
		// Every id parameter says where it comes from: the things list, a make's answer or an `@` mention, and nowhere
		// else (the coding rail has no item for a library in v0.1).
		assert.match(shown, /`library` from pi__things__workspace__things, a make's answer or an `@` mention of it/);
		assert.doesNotMatch(shown, /coding rail|Open as Markdown library/);
	});
});

describe("a tool's answer", () => {
	it("files: every note, and those matching `q`", async () => {
		const all = await run<{ results: { file: string }[]; truncated: boolean }>(
			`return await tools.${FILES_TOOL}({ library: ${JSON.stringify(library)} });`,
		);
		assert.deepEqual(
			all.results.map(({ file }) => ({ file })),
			[{ file: "math.md" }, { file: "notes/Guide.md" }, { file: "README.md" }],
		);
		assert.equal(all.truncated, false);
		const some = await run<{ results: { file: string }[] }>(
			`return await tools.${FILES_TOOL}({ library: ${JSON.stringify(library)}, q: "guide" });`,
		);
		assert.deepEqual(some.results, [{ file: "notes/Guide.md" }]);
	});

	it("search: the hits with their lines and byte spans, at the catalog's revision", async () => {
		const found = await run<{
			results: { file: string; excerpt: string; start: number; end: number; revision: number }[];
			revision: number;
			truncated: boolean;
		}>(`return await tools.${SEARCH_TOOL}({ library: ${JSON.stringify(library)}, q: "setup" });`);
		const guide = found.results.filter(({ file }) => file === "notes/Guide.md");
		assert.equal(guide.length, 2);
		assert.ok(
			found.results.some(({ file }) => file === "README.md"),
			"the README's hit too",
		);
		// The bytes are the note's: each span slices to the query.
		const bytes = await readFile(join(notes, "notes", "Guide.md"));
		for (const hit of guide) assert.equal(bytes.subarray(hit.start, hit.end).toString("utf8"), "Setup");
		assert.ok(found.results.every(({ revision }) => revision === found.revision));
		assert.equal(found.truncated, false);
	});

	it("backlinks: the notes linking to a file", async () => {
		const links = await run<{ results: { file: string; excerpt: string }[] }>(
			`return await tools.${BACKLINKS_TOOL}({ library: ${JSON.stringify(library)}, file: "notes/Guide.md" });`,
		);
		assert.equal(links.results.length, 1);
		assert.equal(links.results[0].file, "README.md");
		assert.match(links.results[0].excerpt, /the second setup/);
	});

	it("graph: the nodes around a file, with its edges as indexes", async () => {
		const graph = await run<{
			nodes: { file: string; display: string; relation: string; degree: number }[];
			edges: number[][];
			visible_edges: number;
		}>(`return await tools.${GRAPH_TOOL}({ library: ${JSON.stringify(library)}, file: "README.md" });`);
		assert.deepEqual(
			graph.nodes.map(({ file }) => file),
			["README.md", "notes/Guide.md"],
		);
		assert.equal(graph.nodes[0].relation, "current");
		assert.equal(graph.nodes[1].relation, "both");
		assert.deepEqual(graph.edges, [
			[0, 1],
			[1, 0],
		]);
		assert.equal(graph.visible_edges, 2);
	});

	it("graph: a node's place is a number, off the axes once there are three notes", async () => {
		// The core's layout puts the note asked about at the center and the others around it: with a third note a place is
		// no integer, and the answer must still pass the tool's schema (an integer schema refused it on a real Pi).
		const third = await realpath(await mkdtemp(join(tmpdir(), "jreb-graph-")));
		await cp(FIXTURES, third, { recursive: true });
		await writeFile(join(third, "notes", "Third.md"), "# Third\n\nBack [home](../README.md).\n");
		const made = await libraryOf(third, h.workspace);
		const graph = await run<{ nodes: { file: string; x: number; y: number }[] }>(
			`return await tools.${GRAPH_TOOL}({ library: ${JSON.stringify(made)}, file: "README.md" });`,
		);
		assert.deepEqual(
			graph.nodes.map(({ file }) => file),
			["README.md", "notes/Guide.md", "notes/Third.md"],
		);
		assert.ok(
			graph.nodes.some(({ x, y }) => !Number.isInteger(x) || !Number.isInteger(y)),
			"a place off the axes",
		);
		await rm(third, { recursive: true, force: true });
	});

	it("outline: a note's headings with their ids and byte offsets", async () => {
		const outline = await run<{
			file: string;
			revision: number;
			outline: { id: string; text: string; level: number; offset: number }[];
		}>(`return await tools.${OUTLINE_TOOL}({ library: ${JSON.stringify(library)}, file: "notes/Guide.md" });`);
		assert.equal(outline.file, "notes/Guide.md");
		assert.deepEqual(
			outline.outline.map(({ id, level }) => [id, level]),
			[
				["guide", 1],
				["setup", 2],
				["setup-1", 2],
			],
		);
	});

	it("open: where to show a page, at a heading and with a hit", async () => {
		const plain = await run<{
			library: string;
			spot: { kind: string; file: string; heading?: string; hit?: unknown };
		}>(`return await tools.${OPEN_TOOL}({ library: ${JSON.stringify(library)}, file: "notes/Guide.md" });`);
		assert.deepEqual(plain, { library, spot: { kind: "page", file: "notes/Guide.md" } });
		const at = await run<{ spot: { heading?: string; hit?: { start: number } } }>(
			`return await tools.${OPEN_TOOL}({ library: ${JSON.stringify(library)}, file: "notes/Guide.md", heading: "setup-1", hit: { revision: 2, start: 256, end: 261 } });`,
		);
		assert.deepEqual(at.spot, {
			kind: "page",
			file: "notes/Guide.md",
			heading: "setup-1",
			hit: { revision: 2, start: 256, end: 261 },
		});
	});

	it("open: refuses a heading the note lacks, and a note the library lacks", async () => {
		const missing = await refusedByAgent(
			`return await tools.${OPEN_TOOL}({ library: ${JSON.stringify(library)}, file: "notes/Guide.md", heading: "nope" });`,
		);
		assert.match(missing, /has no heading nope/);
		const noNote = await refusedByAgent(
			`return await tools.${OPEN_TOOL}({ library: ${JSON.stringify(library)}, file: "notes/Missing.md" });`,
		);
		assert.match(noNote, /Missing\.md/);
	});
});

describe("an agent without read", () => {
	it("is refused by every tool: the library is one it cannot reach, with where to look", async () => {
		// A library in a place the agents have no role in: nothing of it is theirs (a tick taken back inside a place
		// they reach would refuse with "you may read ... but ...", which no tool of v0.1 asks for).
		const team = await t.host.root(
			async (ctx) =>
				(
					await makeWorkspace(
						await ctx.get(Things, {}),
						Place,
						{
							workspace: pi,
							name: "Team",
							input: {},
							by: { kind: "plugin", plugin: ids.plugin("pi.test-places") },
						},
						ctx,
					)
				).workspace,
			context,
		);
		const elsewhere = await libraryOf(notes, team);
		for (const [tool, args] of [
			[FILES_TOOL, { q: "" }],
			[SEARCH_TOOL, { q: "setup" }],
			[BACKLINKS_TOOL, { file: "README.md" }],
			[GRAPH_TOOL, {}],
			[OUTLINE_TOOL, { file: "README.md" }],
			[OPEN_TOOL, { file: "README.md" }],
		] as const) {
			const text = await run<{ error: string }>(
				`try { await tools.${tool}({ library: ${JSON.stringify(elsewhere)}, ...${JSON.stringify(args)} }); return { error: "none" }; } ` +
					"catch (error) { return { error: String(error) }; }",
			);
			assert.match(text.error, /is no jreb__md_explorer__library you can reach/, `${tool} is refused`);
			assert.match(text.error, /pi__things__workspace__things lists what you can reach/, "with where to look");
		}
	});
});
