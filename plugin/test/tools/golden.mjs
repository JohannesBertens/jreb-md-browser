// The golden answers the view's tests draw from (`test/golden/`): the core's `document`, `search`, `backlinks` and `graph`
// answers for `fixtures/`, generated from the vendored module through the plugin's `Engine`/`Reader` (`own.server.ts`), as
// the server answers them. Run from `plugin/`: `node test/tools/golden.mjs`; commit what it writes.

import { mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { Engine } from "../../own.server.ts";

const FIXTURES = new URL("../../../fixtures/", import.meta.url);
const OUT = new URL("../golden/", import.meta.url);

/** The fixture folder's entries as the core's `load` takes them: `dir` "" at the root, a path without a trailing `/` below it. */
async function entries(dir = "") {
	const at = dir === "" ? FIXTURES : new URL(`${dir}/`, FIXTURES);
	const listed = [];
	for (const name of (await readdir(at)).sort()) {
		const path = dir === "" ? name : `${dir}/${name}`;
		const info = await stat(new URL(path, FIXTURES));
		listed.push(
			info.isDirectory()
				? { dir, name, kind: "dir" }
				: { dir, name, kind: "file", len: info.size, modified: Math.floor(info.mtimeMs) },
		);
		if (info.isDirectory()) listed.push(...(await entries(path)));
	}
	return listed;
}

const engine = new Engine(
	await WebAssembly.compile(await readFile(new URL("../../vendor/md_wasm.wasm", import.meta.url))),
);
const reader = engine.open();
const listed = await entries();
const loaded = reader.call("load", { entries: listed, folder: "fixtures", writable: false });
const files = [];
for (const file of loaded.need) {
	files.push({ file, text: await readFile(new URL(file, FIXTURES), "utf8") });
}
reader.call("texts", { files, failed: [] });
const document = {};
for (const file of reader.call("catalog", {}).files) document[file] = reader.call("document", { file });
const answers = {
	document,
	search: reader.call("search", { q: "a special phrase" }),
	backlinks: reader.call("search", { q: "", backlinks: "notes/Guide.md" }),
	graph: reader.call("graph", { file: "README.md", scope: "both", q: "" }),
};
await mkdir(OUT, { recursive: true });
for (const [name, answer] of Object.entries(answers)) {
	await writeFile(new URL(`${name}.json`, OUT), `${JSON.stringify(answer, null, "\t")}\n`);
	console.log(`${name}.json`);
}
reader.drop();
