import { resolve } from "node:path";

// The page tests' one lookup in the test's process: where the repository's `fixtures/` are, for a library a case makes
// of them (read only: nothing writes there). A page can't read the disk, and this file runs from a copy of the plugin
// beside the repository (`page.ts`), which names it in the environment (`JREB_PAGE_SOURCE`).
export async function fixturesFolder(): Promise<string> {
	const source = process.env.JREB_PAGE_SOURCE;
	if (source === undefined)
		throw new Error("fixtures.node.ts: JREB_PAGE_SOURCE names the plugin's folder (page.ts sets it)");
	return resolve(source, "..", "fixtures");
}
