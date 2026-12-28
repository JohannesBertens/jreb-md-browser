// The asset route by hand: a Pi of the test server's on a port of its own, a library of a copy of fixtures/ with a
// picture, and a Viewer of a place whose folders do not hold it. Prints the `curl` commands to fetch the picture as the
// owner (200, a range 206, HEAD, what is not the library's 404) and as that Viewer (403), each with a live token, then
// keeps the server up for `--seconds N` (120 by default). Not a test: run it with
// `node --import @earendil-works/pi-roam/v1/testing/register test/asset-route.ts [--seconds 60]`.
import { cp, mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BACKGROUND_CONTEXT as context, until, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { makeThing, makeWorkspace, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import {
	ids,
	owner,
	type PagePerson,
	Place,
	person,
	TEST_PLACES,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { LibraryKind } from "../contract.ts";
import { PLUGIN, subject } from "./subject.ts";

const PNG = Buffer.from(
	"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
	"base64",
);
const FIXTURES = join(PLUGIN, "..", "fixtures");

const seconds = Number(process.argv[process.argv.indexOf("--seconds") + 1] ?? 120);
const copy = await subject();
const root = await realpath(await mkdtemp(join(tmpdir(), "jreb-asset-route-")));
const notes = join(root, "fixtures");
await cp(FIXTURES, notes, { recursive: true });
await mkdir(join(notes, "pictures"));
await writeFile(join(notes, "pictures", "pixel.png"), PNG);
const t = await testServer({ plugins: [copy.dir, TEST_PLACES] }, context);
/** A signal ends the wait, so a stopped run still closes its server and removes its folders. */
const stopped = Promise.withResolvers<void>();
process.once("SIGTERM", () => stopped.resolve());
process.once("SIGINT", () => stopped.resolve());

/** A library of `notes` in `workspace`, as the owner makes it. */
const libraryIn = (workspace: WorkspaceId, by: PagePerson, folder: string, machine: MachineId) =>
	t.host.root(
		async (ctx) =>
			(
				await makeThing(
					await ctx.get(Things, {}),
					LibraryKind,
					{
						workspace,
						name: "Notes",
						input: { folder, machine },
						by: { kind: "person", person: by.person },
					},
					ctx,
				)
			).thing,
		context,
	);

const ann = await owner(t, context);
const { device, pi } = await t.host.root(async (ctx) => {
	const one = await ctx.get(OneThing, { kind: ThisDevice.name });
	// This device's one thing implements the machine interface.
	const machine = (await until(one.thing, (value) => value !== "", within("This device", ctx))) as MachineId;
	return { device: machine, pi: await (await ctx.get(Things, {})).pi({}, ctx) };
}, context);
const library = await libraryIn(pi, ann, notes, device);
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
// Made by the owner: a Viewer has no Use on the machine, so Ben could not make it (the machine rule refuses him).
const teamLibrary = await libraryIn(team, ann, notes, device);
const head = await fetch(
	`http://127.0.0.1:${t.port}/x/jreb.md-explorer/asset/${library}/pictures/pixel.png?workspace=${pi}`,
	{
		method: "HEAD",
		headers: { authorization: `Bearer ${t.token(ann)}` },
	},
);
const length = head.headers.get("content-length");
const type = head.headers.get("content-type");

const base = `http://127.0.0.1:${t.port}/x/jreb.md-explorer/asset`;
const ownerToken = t.token(ann);
const viewerToken = t.token(ben);
const says = [
	`A Pi of the test server's listens on 127.0.0.1:${t.port} for ${seconds} s; the picture is ${length} bytes of ${type}.`,
	`The library ${library} (its folder ${notes}) is in Pi ${pi}; Team ${team} holds ${teamLibrary}, of the same folder, and Ben is Team's Viewer.`,
	"",
	"As the owner (Use on This device): the picture whole, a range, its head, and what is not the library's.",
	`curl -sS -D - -o /tmp/pixel.png -H 'Authorization: Bearer ${ownerToken}' '${base}/${library}/pictures/pixel.png?workspace=${pi}'`,
	`curl -sS -D - -o /dev/null -H 'Authorization: Bearer ${ownerToken}' -H 'Range: bytes=0-7' '${base}/${library}/pictures/pixel.png?workspace=${pi}'`,
	`curl -sS -I -H 'Authorization: Bearer ${ownerToken}' '${base}/${library}/pictures/pixel.png?workspace=${pi}'`,
	`curl -sS -o /dev/null -w '%{http_code}\\n' -H 'Authorization: Bearer ${ownerToken}' '${base}/${library}/expected.json?workspace=${pi}'`,
	"",
	"As Ben (Read alone, the folder not one of Team's): refused.",
	`curl -sS -o /dev/null -w '%{http_code}\\n' -H 'Authorization: Bearer ${viewerToken}' '${base}/${teamLibrary}/pictures/pixel.png?workspace=${team}'`,
	"",
	"On a running Pi the token is the page's: DevTools → Application → Local Storage → `pi.sign-in` (the value is the token), after signing in through the owner link.",
];
console.log(says.join("\n"));

try {
	await Promise.race([new Promise((resolve) => setTimeout(resolve, seconds * 1000)), stopped.promise]);
} finally {
	// A server stopped by a signal may not close: the folders go anyway, and the process with them.
	await Promise.race([
		t.close(context).catch((error) => console.error(`${String(error)} closing the server`)),
		new Promise((resolve) => setTimeout(resolve, 30_000)),
	]);
	await copy.remove();
	await rm(root, { recursive: true, force: true });
	process.exit(0);
}
