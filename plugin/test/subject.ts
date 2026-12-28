// The plugin as a test server builds it: a copy of the folder without its `node_modules` and its tests. Built in place,
// the plugin would find the API's published contract files (`/v1/<plugin>`) under its own `node_modules`, where the
// build takes no source file from; a copy beside it takes them from the running Pi Roam, as a Pi does that installs the
// plugin. The copy goes only after the server built from it closed.
import { cp, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

/** The plugin's folder. */
export const PLUGIN = fileURLToPath(new URL("../", import.meta.url));

/** What a made subject answers: its folder, and its removal (after the server that built it closed). */
export type Subject = {
	readonly dir: string;
	remove(): Promise<void>;
};

/** Copies the plugin into a folder of its own, without `node_modules` and `test/`: named for the plugin, as a root names it by its folder. */
export async function subject(): Promise<Subject> {
	const root = await mkdtemp(join(tmpdir(), "jreb-subject-"));
	const dir = join(root, "md-explorer");
	await cp(PLUGIN, dir, {
		recursive: true,
		filter: (source) => {
			const path = relative(PLUGIN, source);
			return (
				path === "" ||
				(!path.startsWith("node_modules") && !path.startsWith("test") && path !== "package-lock.json")
			);
		},
	});
	return { dir, remove: () => rm(root, { recursive: true, force: true }) };
}
