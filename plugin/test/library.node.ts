// What the view's cases need only Node for (`library.node.ts`, run in the test's process): a library's folder made for a case
// from the shared fixtures (`fixtures.node.ts`), the plugin's own test notes (`test/notes/`) and a picture, and its removal.

import { cp, mkdir, mkdtemp, readFile, realpath, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fixturesFolder } from "./fixtures.node.ts";

/** A 1×1 PNG, the picture the library holds. */
const PNG = Buffer.from(
	"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
	"base64",
);

/** A folder holding the shared fixtures, the plugin's test notes and a picture: what the view's cases read. */
export async function libraryFolder(): Promise<string> {
	const source = process.env.JREB_PAGE_SOURCE;
	if (source === undefined)
		throw new Error("library.node.ts: JREB_PAGE_SOURCE names the plugin's folder (page.ts sets it)");
	const folder = await realpath(await mkdtemp(join(tmpdir(), "jreb-view-")));
	await cp(await fixturesFolder(), folder, { recursive: true });
	await cp(resolve(source, "test", "notes"), folder, { recursive: true });
	await mkdir(join(folder, "pictures"));
	await writeFile(join(folder, "pictures", "pixel.png"), PNG);
	return folder;
}

/** Removes a folder `libraryFolder` made. */
export async function removeFolder(folder: string): Promise<void> {
	await rm(folder, { recursive: true, force: true });
}

/** The note `file` of the library folder `folder` as it is on disk: its text and its modification time (ms). */
export async function noteOnDisk(folder: string, file: string): Promise<{ text: string; mtimeMs: number }> {
	const at = join(folder, file);
	const [text, info] = await Promise.all([readFile(at, "utf8"), stat(at)]);
	return { text, mtimeMs: info.mtimeMs };
}

/** Writes `text` to the note `file` of the library folder `folder`, as another writer would. */
export async function writeNote(folder: string, file: string, text: string): Promise<void> {
	await writeFile(join(folder, file), text);
}

/** Removes a note while the library is closed. */
export async function removeNote(folder: string, file: string): Promise<void> {
	await rm(join(folder, file));
}
