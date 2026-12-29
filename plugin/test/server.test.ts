// A library on a real server, This device its machine (`testServer`): made of a folder of notes it loads and answers
// pages, searches, backlinks, the graph and files in the core's shapes; its pictures come through the asset route with
// their type and by ranges; a change on disk moves the revision and the changed note is served anew; a draft is saved and
// a save over a stale draft refused; a folder without notes or a missing folder makes nothing; and the machine rule
// holds: one with Read alone reaches the library only through a place whose folders hold it, never its pictures.
import assert from "node:assert/strict";
import { cp, mkdir, mkdtemp, readFile, realpath, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type PiRoamPrincipal,
	type Reference,
	ThingsList,
	until,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { makeThing, makeWorkspace, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	ids,
	owner,
	type PagePerson,
	Place,
	person,
	refused,
	TEST_PLACES,
	type TestServer,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { type LibraryId, LibraryKind } from "../contract.ts";
import { explorerPlugin } from "../plugin.ts";
import { PLUGIN, type Subject, subject } from "./subject.ts";

const FIXTURES = join(PLUGIN, "..", "fixtures");

/** A 1×1 PNG, the picture the folder holds. */
const PNG = Buffer.from(
	"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
	"base64",
);

/** The plugin's copy the server builds. */
let copy: Subject;
let t: TestServer;
let device: MachineId;
let pi: WorkspaceId;
/** The owner: Use on This device everywhere. */
let ann: PagePerson;
/** The case's folder: the fixtures, and a picture. */
let notes: string;
/** An empty folder, beside it. */
let empty: string;

beforeEach(async () => {
	copy = await subject();
	t = await testServer({ plugins: [copy.dir, TEST_PLACES] }, context);
	({ device, pi } = await t.host.root(async (ctx) => {
		const one = await ctx.get(OneThing, { kind: ThisDevice.name });
		// This device's one thing implements the machine interface.
		const machine = (await until(one.thing, (thing) => thing !== "", within("This device", ctx))) as MachineId;
		return { device: machine, pi: await (await ctx.get(Things, {})).pi({}, ctx) };
	}, context));
	ann = await owner(t, context);
	notes = await realpath(await mkdtemp(join(tmpdir(), "jreb-library-")));
	await cp(FIXTURES, notes, { recursive: true });
	await mkdir(join(notes, "pictures"));
	await writeFile(join(notes, "pictures", "pixel.png"), PNG);
	empty = await realpath(await mkdtemp(join(tmpdir(), "jreb-library-empty-")));
});

afterEach(async () => {
	// What the server reported in the background: a case ends with none.
	assert.deepEqual(t?.errors ?? [], [], "no failures in the background");
	await t?.close(context);
	await copy?.remove();
	await rm(notes, { recursive: true, force: true });
	await rm(empty, { recursive: true, force: true });
});

/** A library of `folder` in `workspace`, made as server code; its id, or the refusal. */
function libraryOf(folder: string, workspace: WorkspaceId = pi): Promise<LibraryId> {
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
						by: { kind: "plugin", plugin: ids.plugin(explorerPlugin.name) },
					},
					ctx,
				)
			).thing,
		context,
	);
}

/** What a hold on a library gets. */
type Held = Reference<typeof LibraryKind.contract>;

/** Holds library `library` as `who` from `workspace` and runs `read` on it. */
function hold<T>(
	who: PiRoamPrincipal,
	library: LibraryId,
	read: (ref: Held, ctx: Ctx) => Promise<T>,
	workspace: WorkspaceId = pi,
): Promise<T> {
	return t.host.root(
		async (ctx) => read(await ctx.get(LibraryKind.contract, { workspace, thing: library }), ctx),
		context,
		{
			principal: who,
		},
	);
}

/** `method` of library `library` as `who` calls it from `workspace`. */
function call<T>(
	who: PiRoamPrincipal,
	library: LibraryId,
	method: string,
	args: object,
	workspace: WorkspaceId = pi,
): Promise<T> {
	return hold(
		who,
		library,
		async (ref, ctx) => {
			const member = Reflect.get(ref, method) as ((args: object, ctx: Ctx) => Promise<T>) | undefined;
			assert.ok(member !== undefined, `${method} is granted`);
			return member(args, ctx);
		},
		workspace,
	);
}

/** A request to the asset route for `path` of library `library` as `who`'s token (the page asks by a signed address instead: `signed`). */
function asset(
	who: PiRoamPrincipal,
	library: LibraryId,
	path: string,
	init: RequestInit = {},
	workspace: WorkspaceId = pi,
): Promise<Response> {
	const url = `http://127.0.0.1:${t.port}/x/md-explorer/asset/${workspace}/${library}/${path}`;
	return fetch(url, { ...init, headers: { authorization: `Bearer ${t.token(who)}`, ...init.headers } });
}

/** `who` with a sign-in of their own, as the sign-in plugin issues a browser's: the page's principal, whose URL tokens load pictures (a test's bearer token has an id of the test's own, which the sign-in plugin keeps no row of). */
function signedIn(who: PagePerson): Promise<PiRoamPrincipal> {
	return t.host.root(async (ctx) => {
		const { signIn } = await (await ctx.get(SignIns, {})).issue(
			{
				person: who.person,
				name: who.name,
				provider: "test",
				subject: `test-${who.person}`,
				label: "A test's browser",
				kind: "browser",
			},
			ctx,
		);
		return { kind: "person", person: who.person, name: who.name, signIn };
	}, context);
}

/** The signed address `asset` answers for `who` for `path` of `library`, on the test server's origin. */
async function signed(who: PagePerson, library: LibraryId, path: string, workspace: WorkspaceId = pi) {
	const answer = await call<{ url: string; mime: string }>(await signedIn(who), library, "asset", { path }, workspace);
	return { ...answer, url: new URL(answer.url, `http://127.0.0.1:${t.port}`) };
}

describe("a library", () => {
	it("loads its folder: the state follows the catalog, and a refresh answers it", async () => {
		const library = await libraryOf(notes);
		await hold(ann, library, async (ref, ctx) => {
			await until(ref.revision!, (revision) => revision > 0, within("the revision", ctx));
			assert.equal(ref.fileCount!.value, 3);
			assert.equal(ref.initial!.value, "README.md");
			assert.equal(ref.partial!.value, false);
			assert.ok(ref.folder!.value === notes, "the folder as the machine spells it");
		});
		const revision = await hold(ann, library, async (ref) => ref.revision!.value);
		assert.deepEqual(await call<unknown>(ann, library, "refresh", {}), { revision, fileCount: 3, partial: false });
	});

	it("answers a page with its outline ids, its tree's kinds and its source", async () => {
		const library = await libraryOf(notes);
		const page = await call<{
			file: string;
			source: string;
			outline: { id: string }[];
			tree: unknown;
			definitions: number[][];
			length: number;
		}>(ann, library, "page", { file: "notes/Guide.md" });
		assert.equal(page.file, "notes/Guide.md");
		assert.equal(page.source, await readFile(join(notes, "notes", "Guide.md"), "utf8"));
		assert.equal(page.length, Buffer.byteLength(page.source));
		assert.deepEqual(
			page.outline.map((h) => h.id),
			["guide", "setup", "setup-1"],
		);
		assert.deepEqual(page.definitions, []);
		const tree = JSON.stringify(page.tree);
		for (const kind of ["Properties", "Heading", "Fence", "Text", "Paragraph", "Ref"]) {
			assert.ok(
				tree.includes(`"kind":"${kind}"`) || tree.includes(`"kind":{"kind":"${kind}"`),
				`the tree holds a ${kind}`,
			);
		}
		// The formula is a `Math` node inside the paragraph that holds it.
		const math = await call<{ tree: { children: { children: { kind: { kind: string; display: boolean } }[] }[] } }>(
			ann,
			library,
			"page",
			{ file: "math.md" },
		);
		assert.equal(math.tree.children[2]?.children[0]?.kind.kind, "Math");
		assert.equal(math.tree.children[2]?.children[0]?.kind.display, true);
	});

	it("searches with byte ranges into the file, and answers backlinks", async () => {
		const library = await libraryOf(notes);
		const source = await readFile(join(notes, "notes", "Guide.md"), "utf8");
		const bytes = Buffer.from(source, "utf8");
		for (const [q, original] of [
			["a special phrase", "a **special** phrase"],
			["at&t", "AT&amp;T"],
			["東京", "東京"],
		]) {
			const found = await call<{ results: { file: string; start: number; end: number }[]; truncated: boolean }>(
				ann,
				library,
				"search",
				{ q },
			);
			const hit = found.results[0];
			assert.ok(hit !== undefined, `${q} has a hit`);
			assert.equal(hit.file, "notes/Guide.md");
			assert.equal(bytes.subarray(hit.start, hit.end).toString("utf8"), original);
		}
		const backlinks = await call<{ results: { file: string; excerpt: string }[] }>(ann, library, "search", {
			q: "",
			backlinks: "notes/Guide.md",
		});
		assert.equal(backlinks.results.length, 1);
		assert.equal(backlinks.results[0].file, "README.md");
		assert.match(backlinks.results[0].excerpt, /the second setup/);
	});

	it("answers the graph of a file with two nodes, and lists files by name", async () => {
		const library = await libraryOf(notes);
		const graph = await call<{
			nodes: { file: string; display: string }[];
			edges: number[][];
			visible_edges: number;
		}>(ann, library, "graph", {
			file: "README.md",
		});
		assert.equal(graph.nodes.length, 2);
		assert.deepEqual(graph.edges, [
			[0, 1],
			[1, 0],
		]);
		assert.equal(graph.visible_edges, 2);
		const files = await call<{ results: { file: string }[]; truncated: boolean }>(ann, library, "files", {
			q: "guide",
		});
		assert.deepEqual(
			files.results.map((r) => r.file),
			["notes/Guide.md"],
		);
		assert.equal(files.truncated, false);
	});

	it("serves a picture through the asset route by a signed address, with its type, by ranges, and to HEAD", async () => {
		const library = await libraryOf(notes);
		// The page sets no cookie: `asset` answers the route's address signed for the reader, which loads with no token of its own.
		const picture = await signed(ann, library, "pictures/pixel.png");
		assert.equal(picture.mime, "image/png");
		assert.match(picture.url.pathname, /^\/x\/md-explorer\/asset\/[^/]+\/[^/]+\/pictures\/pixel\.png$/);
		assert.ok(picture.url.searchParams.has("pi-roam-token"), "signed");
		const whole = await fetch(picture.url);
		assert.equal(whole.status, 200);
		assert.equal(whole.headers.get("content-type"), "image/png");
		assert.equal(whole.headers.get("content-security-policy"), "default-src 'none'; sandbox");
		assert.deepEqual(Buffer.from(await whole.arrayBuffer()), PNG);
		const part = await fetch(picture.url, { headers: { range: "bytes=0-7" } });
		assert.equal(part.status, 206);
		assert.deepEqual(Buffer.from(await part.arrayBuffer()), PNG.subarray(0, 8));
		const head = await fetch(picture.url, { method: "HEAD" });
		assert.equal(head.status, 200);
		assert.equal(head.headers.get("content-length"), String(PNG.length));
		// The same address without its token is nobody's: the page's sign-in is a token its link carries, never a cookie.
		const unsigned = new URL(picture.url);
		unsigned.searchParams.delete("pi-roam-token");
		assert.equal((await fetch(unsigned)).status, 401);
		// A request by a token of its own reaches the route too, as an agent's or a test's would.
		const bearer = await asset(ann, library, "pictures/pixel.png");
		assert.equal(bearer.status, 200);
		assert.equal(bearer.headers.get("content-type"), "image/png");
		// What the core did not catalog is not the library's; dot segments resolve before the route sees them.
		assert.equal((await asset(ann, library, "expected.json")).status, 404);
		assert.equal((await asset(ann, library, "../README.md")).status, 403);
		// A file beside the notes that is no picture is not signed either.
		await refused(call(ann, library, "asset", { path: "expected.json" }), "invalid", "notMedia");
	});

	it("refreshes after a change: the revision rises, a new note is there and a changed one is served anew", async () => {
		const library = await libraryOf(notes);
		const before = await call<{ revision: number }>(ann, library, "refresh", {});
		await writeFile(join(notes, "Later.md"), "# Later\n\nA new note.\n");
		await writeFile(join(notes, "README.md"), `${await readFile(join(notes, "README.md"), "utf8")}\nAppended.\n`);
		const after = await call<{ revision: number; fileCount: number }>(ann, library, "refresh", {});
		assert.ok(after.revision > before.revision, "the revision rose");
		assert.equal(after.fileCount, 4);
		assert.match((await call<{ source: string }>(ann, library, "page", { file: "README.md" })).source, /Appended\./);
		assert.equal(
			(await call<{ source: string }>(ann, library, "page", { file: "Later.md" })).source,
			"# Later\n\nA new note.\n",
		);
		await hold(ann, library, async (ref, ctx) => {
			await until(ref.revision!, (revision) => revision === after.revision, within("the new revision", ctx));
		});
	});

	it("tells its holders `changed` after a refresh that moved the revision", async () => {
		const library = await libraryOf(notes);
		await call<unknown>(ann, library, "refresh", {});
		await writeFile(join(notes, "Later.md"), "# Later\n");
		await hold(ann, library, async (ref, ctx) => {
			const heard = Promise.withResolvers<number>();
			await ref.changed!.on(({ value }) => heard.resolve(value.revision), ctx);
			await ref.refresh!({}, ctx);
			assert.ok((await heard.promise) > 1, "the revision moved");
		});
	});

	it("saves a draft, then refuses a save over the draft taken before it", async () => {
		const library = await libraryOf(notes);
		const draft = await call<{ text: string; tag: string; crlf: boolean }>(ann, library, "draft", {
			file: "math.md",
		});
		assert.equal(draft.crlf, false);
		const text = `${draft.text}\nSaved by the test.\n`;
		const preview = await call<{ source: string; outline: unknown[] }>(ann, library, "preview", {
			file: "math.md",
			text,
		});
		assert.equal(preview.source, text);
		assert.deepEqual(await call<unknown>(ann, library, "save", { file: "math.md", tag: draft.tag, text }), {
			saved: true,
		});
		assert.equal(await readFile(join(notes, "math.md"), "utf8"), text);
		assert.match(
			(await call<{ source: string }>(ann, library, "page", { file: "math.md" })).source,
			/Saved by the test\./,
		);
		// The tag names the file as it was: a second save over it is refused, writing nothing.
		await refused(
			call(ann, library, "save", { file: "math.md", tag: draft.tag, text: "# Other\n" }),
			"invalid",
			"changedOnDisk",
		);
		assert.equal(await readFile(join(notes, "math.md"), "utf8"), text);
	});

	it("preserves CRLF on disk when saving a changed LF draft", async () => {
		const file = "math.md";
		const path = join(notes, file);
		await writeFile(path, "# Math\r\nFirst line\r\n");
		const library = await libraryOf(notes);
		const draft = await call<{ text: string; tag: string; crlf: boolean }>(ann, library, "draft", { file });
		assert.equal(draft.crlf, true);
		assert.equal(draft.text, "# Math\nFirst line\n");
		await call(ann, library, "save", { file, tag: draft.tag, text: `${draft.text}Last line` });
		assert.deepEqual(await readFile(path), Buffer.from("# Math\r\nFirst line\r\nLast line"));
	});

	it("refuses a save over a draft taken before a change on disk, writing nothing", async () => {
		const library = await libraryOf(notes);
		const draft = await call<{ tag: string }>(ann, library, "draft", { file: "math.md" });
		// Changed on disk meanwhile, by someone else.
		const changed = "# Formulas, changed\n";
		await writeFile(join(notes, "math.md"), changed);
		await refused(
			call(ann, library, "save", { file: "math.md", tag: draft.tag, text: "# Over it\n" }),
			"invalid",
			"changedOnDisk",
		);
		assert.equal(await readFile(join(notes, "math.md"), "utf8"), changed);
		assert.equal((await call<{ source: string }>(ann, library, "page", { file: "math.md" })).source, changed);
	});

	it("refuses a draft with a CR by its reason, and leaves the file alone on an unchanged save", async () => {
		const library = await libraryOf(notes);
		const draft = await call<{ text: string; tag: string }>(ann, library, "draft", { file: "math.md" });
		// The core's own reason, for the person: a CR in the draft (the view sends LF).
		const refusedSave = call(ann, library, "save", {
			file: "math.md",
			tag: draft.tag,
			text: `${draft.text}\r\nMore.\r\n`,
		});
		await refused(refusedSave, "invalid", "saveFailed");
		await assert.rejects(refusedSave, /Use LF in drafts/);
		// Unchanged: the core sees the text is the file's, nothing is written, and the answer is the same.
		const before = await stat(join(notes, "math.md"));
		await new Promise((resolve) => setTimeout(resolve, 20));
		assert.deepEqual(
			await call<unknown>(ann, library, "save", { file: "math.md", tag: draft.tag, text: draft.text }),
			{
				saved: true,
			},
		);
		const after = await stat(join(notes, "math.md"));
		assert.equal(after.mtimeMs, before.mtimeMs, "untouched");
	});

	it("refuses a folder without notes, a missing folder and a file, making nothing", async () => {
		await refused(libraryOf(empty), "invalid", "noNotes");
		await refused(libraryOf(join(notes, "missing")), "invalid", "folderMissing");
		await refused(libraryOf(join(notes, "README.md")), "invalid", "notAFolder");
		const made = await t.host.root(async (ctx) => {
			const list = await ctx.get(ThingsList, { workspace: pi, kind: LibraryKind.name, from: "" });
			const watched = await list.list.watch(ctx);
			const { rows } = watched.value;
			await watched.stop();
			return rows.length;
		}, context);
		assert.equal(made, 0);
	});
});

describe("the machine rule", () => {
	it("lets a person with Use read a library anywhere on the machine", async () => {
		// The owner is an Editor of Pi: Use on This device, whatever the place's folders are.
		const library = await libraryOf(notes);
		assert.equal(
			(await call<{ source: string }>(ann, library, "page", { file: "README.md" })).source.includes("Field guide"),
			true,
		);
		assert.equal((await asset(ann, library, "pictures/pixel.png")).status, 200);
	});

	it("refuses a Viewer from outside the place's folders the pages, the searches and the pictures", async () => {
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
		const ben = await person(t, { name: "Ben", in: [team], role: "viewer" }, context);
		const library = await libraryOf(notes, team);
		// Ben holds the library (its Viewer) but reaches This device by Read alone, and `notes` is no folder of Team's.
		await refused(call(ben, library, "page", { file: "README.md" }, team), "forbidden", "outsideFolders");
		await refused(call(ben, library, "search", { q: "guide" }, team), "forbidden", "outsideFolders");
		assert.equal((await asset(ben, library, "pictures/pixel.png", {}, team)).status, 403);
		await refused(call(ben, library, "asset", { path: "pictures/pixel.png" }, team), "forbidden", "outsideFolders");
		// The state is the kind's own: he sees where the library is.
		await hold(
			ben,
			library,
			async (ref, ctx) => {
				await until(ref.revision!, (revision) => revision > 0, within("the revision", ctx));
			},
			team,
		);
	});

	it("lets a Viewer read a library inside the place's folders, its pictures too", async () => {
		// A session's folders are where it works: a library of that folder is one Ben, its Viewer, reaches.
		const session = await t.host.root(
			async (ctx) =>
				(
					await makeWorkspace(
						await ctx.get(Things, {}),
						SessionWorkspace,
						{
							workspace: pi,
							name: "Session",
							input: { location: { kind: "folder", location: { machine: device, folder: notes } } },
							by: { kind: "plugin", plugin: ids.plugin("pi.test-places") },
						},
						ctx,
					)
				).workspace,
			context,
		);
		const ben = await person(t, { name: "Ben", in: [session], role: "viewer" }, context);
		const library = await libraryOf(notes, session);
		assert.match(
			(await call<{ source: string }>(ben, library, "page", { file: "README.md" }, session)).source,
			/Field guide/,
		);
		assert.equal((await asset(ben, library, "pictures/pixel.png", {}, session)).status, 200);
		assert.equal((await fetch((await signed(ben, library, "pictures/pixel.png", session)).url)).status, 200);
	});
});
