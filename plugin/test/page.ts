// The page tests' launcher (`npm run test:page`): runs the component tests of a copy of the plugin, as a Pi that
// installs it would have it. A component test's server and page load the plugin its test file is in, by the file's
// folder; built in place, the plugin's server facet finds the API under its own `node_modules`, where the build refuses
// to take a source file (`subject.ts`). So the tests run from `pageSubject()`'s copy, with its tests and without its
// `node_modules`: what the page bundles for a test file of its own (`@testing-library/dom`, not a host package) is
// linked into the copy for the run; what the test process loads from the copy finds the API through the plugin's
// install (`page-hooks.ts`); and the copy's tests find the repository by the environment (`JREB_PAGE_COPY`,
// `JREB_PAGE_SOURCE`). The copy goes only after the run ended. Needs Chrome or Chromium (`CHROMIUM_BIN` names one it
// doesn't find by itself).
import { spawn } from "node:child_process";
import { mkdir, readdir, rm, symlink } from "node:fs/promises";
import { join } from "node:path";
import { PLUGIN, pageSubject, type Subject } from "./subject.ts";

/** The plugin's page tests: its `test/*.test.tsx`, in the copy. */
async function testsOf(copy: Subject): Promise<readonly string[]> {
	const folder = join(copy.dir, "test");
	return (await readdir(folder)).filter((name) => name.endsWith(".test.tsx")).map((name) => join(folder, name));
}

/** Links `@testing-library/dom` where the page's bundle of a test file resolves it: the plugin's own install. */
async function linkTestLibrary(copy: Subject): Promise<() => Promise<void>> {
	const at = join(copy.dir, "node_modules", "@testing-library");
	await mkdir(at, { recursive: true });
	await symlink(join(PLUGIN, "node_modules", "@testing-library", "dom"), join(at, "dom"), "dir");
	return () => rm(join(copy.dir, "node_modules"), { recursive: true, force: true });
}

const copy = await pageSubject();
try {
	const tests = await testsOf(copy);
	if (tests.length === 0) throw new Error(`${copy.dir}: no page tests (*.test.tsx) in its test folder`);
	const unlink = await linkTestLibrary(copy);
	// The register is the testing one the server tests run under too; a child that hangs is made to exit at the end.
	const child = spawn(
		process.execPath,
		[
			"--disable-warning=ExperimentalWarning",
			"--import=@earendil-works/pi-roam/v1/testing/register",
			// What the test process loads from the copy finds the API through the plugin's install (`page-hooks.ts`).
			"--import=./test/page-hooks.ts",
			"--test",
			"--test-timeout=120000",
			"--test-force-exit",
			...tests,
		],
		{ stdio: "inherit", cwd: PLUGIN, env: { ...process.env, JREB_PAGE_COPY: copy.dir, JREB_PAGE_SOURCE: PLUGIN } },
	);
	const code = await new Promise<number | null>((done) => child.on("exit", done));
	await unlink();
	if (code !== 0) process.exitCode = code ?? 1;
} finally {
	await copy.remove();
}
