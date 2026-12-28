// The plugin as a test server builds it: a copy of the folder without its `node_modules` and its tests. Built in place,
// the plugin would find the API's published contract files (`/v1/<plugin>`) under its own `node_modules`, where the
// build takes no source file from; a copy beside it takes them from the running Pi Roam, as a Pi does that installs the
// plugin. The copy goes only after the server built from it closed.
import { cp, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

/** The plugin's folder. */
export const PLUGIN = fileURLToPath(new URL("../", import.meta.url));

/** What a made subject answers: its folder, and its removal (after the server that built it closed). */
export type Subject = {
	readonly dir: string;
	remove(): Promise<void>;
};

/** Copies the plugin into a folder of its own, without what the copy leaves out: named for the plugin, as a root names it by its folder. */
async function copying(leftOut: readonly string[]): Promise<Subject> {
	const root = await mkdtemp(join(tmpdir(), "jreb-subject-"));
	const dir = join(root, "md-explorer");
	await cp(PLUGIN, dir, {
		recursive: true,
		filter: (source) => {
			const path = relative(PLUGIN, source);
			return (
				path === "" || (!path.startsWith("node_modules") && leftOut.every((name) => path.split(sep)[0] !== name))
			);
		},
	});
	return { dir, remove: () => rm(root, { recursive: true, force: true }) };
}

/** What a copy leaves out beside `node_modules`: its lock file, and (a server's or a worker's copy) its tests. */
const LOCK = ["package-lock.json"];

/** The plugin as a test server builds it: its tests left out too (they are no facet's). */
export async function subject(): Promise<Subject> {
	return copying([...LOCK, "test"]);
}

/**
 * The plugin with its page tests, for the page-test launcher (`page.ts`): a component test's server and page load the
 * plugin its test file is in, by the file's folder, so that folder must be a copy of this kind.
 */
export async function pageSubject(): Promise<Subject> {
	return copying(LOCK);
}
