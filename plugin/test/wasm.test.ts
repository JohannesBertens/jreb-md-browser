// The vendored md_wasm.wasm against fixtures/, through the plugin's `Engine` and `Reader` (own.server.ts): the version
// equals wasm.json's; a load asks for every note and texts index them; a page answers in the ABI's shape with byte
// spans into the source; a search's ranges slice to the file's bytes; and a panic traps its reader alone (the next call
// on it is `not_found`, another reader keeps working), which is what the readers object rebuilds on.
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { Engine, Fault, type Reader } from "../own.server.ts";
import { NoteText } from "../own.ts";

const PLUGIN = fileURLToPath(new URL("../", import.meta.url));
const FIXTURES = join(PLUGIN, "..", "fixtures");

type Entry = { dir: string; name: string; kind: "dir" | "file"; len: number; modified?: number };

/** The notes of `folder` as a host lists and reads them: their entries (the folders on their paths too) and their texts. */
function hostOf(folder: string): { entries: Entry[]; texts: { file: string; text: string }[] } {
	const texts: { file: string; text: string }[] = [];
	const walk = (dir: string, prefix: string) => {
		for (const name of readdirSync(dir).sort()) {
			const full = join(dir, name);
			const relative = prefix === "" ? name : `${prefix}/${name}`;
			if (statSync(full).isDirectory()) {
				walk(full, relative);
				continue;
			}
			texts.push({ file: relative, text: readFileSync(full, "utf8") });
		}
	};
	walk(folder, "");
	const dirs = new Set(texts.flatMap((f) => f.file.split("/").slice(0, -1)));
	const entries: Entry[] = [
		...texts.map((f) => {
			const parts = f.file.split("/");
			return {
				dir: parts.slice(0, -1).join("/"),
				name: parts.at(-1) ?? "",
				kind: "file" as const,
				len: Buffer.byteLength(f.text),
			};
		}),
		...[...dirs].map((dir) => {
			const parts = dir.split("/");
			return { dir: parts.slice(0, -1).join("/"), name: parts.at(-1) ?? "", kind: "dir" as const, len: 0 };
		}),
	];
	return { entries, texts };
}

/** A reader with fixtures/ loaded and indexed, as the readers object leaves one after a load. */
function loaded(engine: Engine): { reader: Reader; notes: ReturnType<typeof hostOf> } {
	const notes = hostOf(FIXTURES);
	const reader = engine.open();
	reader.call("load", { entries: notes.entries, folder: "fixtures", writable: true });
	reader.call("texts", { files: notes.texts.filter((f) => /\.md$/.test(f.file)) });
	return { reader, notes };
}

describe("the vendored module through the engine", () => {
	const bytes = readFileSync(new URL("../vendor/md_wasm.wasm", import.meta.url));
	const wasm = JSON.parse(readFileSync(new URL("../vendor/wasm.json", import.meta.url), "utf8")) as {
		core: string;
		abi: number;
		bytes: number;
	};
	const engine = new Engine(new WebAssembly.Module(bytes));

	it("answers the version wasm.json records, for the file it names", () => {
		assert.equal(bytes.byteLength, wasm.bytes);
		const reader = engine.open();
		assert.deepEqual(reader.call("version", {}), { core: wasm.core, abi: wasm.abi });
		reader.drop();
	});

	it("asks for every note at a load, and indexes them at texts", () => {
		const { reader, notes } = loaded(engine);
		const again = reader.call<{ need: string[]; files: string[]; revision: number; partial: boolean }>("load", {
			entries: notes.entries,
			folder: "fixtures",
			writable: true,
		});
		// The texts are held across a load: nothing is asked for again.
		assert.deepEqual(again.need, []);
		assert.deepEqual(again.files, ["math.md", "notes/Guide.md", "README.md"]);
		assert.equal(again.partial, false);
		const catalog = reader.call<{ missing: string[]; media: string[] }>("catalog", {});
		assert.deepEqual(catalog.missing, []);
		reader.drop();
	});

	it("answers a page with its outline ids, its tree's kinds and byte spans into the source", () => {
		const { reader, notes } = loaded(engine);
		const page = reader.call<{
			revision: number;
			file: string;
			source: string;
			outline: { id: string; level: number; offset: number }[];
			tree: unknown;
			definitions: number[][];
			length: number;
		}>("document", { file: "notes/Guide.md" });
		const source = notes.texts.find((f) => f.file === "notes/Guide.md")?.text ?? "";
		assert.equal(page.file, "notes/Guide.md");
		assert.equal(page.source, source);
		assert.equal(page.length, Buffer.byteLength(source));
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
		// Spans are bytes: the heading's text is at its byte offset.
		const text = new NoteText(source);
		assert.equal(text.slice(page.outline[0].offset, page.outline[0].offset + 7), "# Guide");
		assert.equal(text.charAt(page.outline[1].offset), source.indexOf("## Setup"));
		reader.drop();
	});

	it("answers searches with byte ranges that slice to the file's bytes", () => {
		const { reader, notes } = loaded(engine);
		const source = notes.texts.find((f) => f.file === "notes/Guide.md")?.text ?? "";
		const bytesOf = Buffer.from(source, "utf8");
		for (const [q, original] of [
			["a special phrase", "a **special** phrase"],
			["at&t", "AT&amp;T"],
			["東京", "東京"],
		]) {
			const hit = reader.call<{ results: { file: string; start: number; end: number }[] }>("search", { q })
				.results[0];
			assert.ok(hit !== undefined, `${q} has a hit`);
			assert.equal(hit.file, "notes/Guide.md");
			assert.equal(bytesOf.subarray(hit.start, hit.end).toString("utf8"), original);
			assert.equal(new NoteText(source).slice(hit.start, hit.end), original);
		}
		const backlinks = reader.call<{ results: { file: string }[] }>("search", { q: "", backlinks: "notes/Guide.md" });
		assert.deepEqual(
			backlinks.results.map((r) => r.file),
			["README.md"],
		);
		reader.drop();
	});

	it("catalogs an attachment with its type, and asks again for a note whose listing entry changed", () => {
		const { reader, notes } = loaded(engine);
		const entries = [...notes.entries, { dir: "", name: "pixel.png", kind: "file" as const, len: 67 }];
		reader.call("load", { entries, folder: "fixtures", writable: true });
		const catalog = reader.call<{ media: { file: string; mime: string }[]; need?: string[] }>("catalog", {});
		assert.deepEqual(catalog.media, [{ file: "pixel.png", mime: "image/png" }]);
		// The note changed on disk since its text was given: the core lets go of that text and asks for it again.
		const changed = entries.map((entry) =>
			entry.name === "README.md" ? { ...entry, len: entry.len + 1, modified: 1_700_000_000_000 } : entry,
		);
		const again = reader.call<{ need: string[] }>("load", { entries: changed, folder: "fixtures", writable: true });
		assert.deepEqual(again.need, ["README.md"]);
		assert.throws(
			() => reader.call("document", { file: "README.md" }),
			(error: unknown) => error instanceof Fault && error.kind === "need_text",
		);
		reader.call("texts", { files: notes.texts.filter((f) => f.file === "README.md") });
		assert.equal(reader.call<{ file: string }>("document", { file: "README.md" }).file, "README.md");
		reader.drop();
	});

	it("answers the graph of a file and a link's destination", () => {
		const { reader } = loaded(engine);
		const graph = reader.call<{ nodes: { display: string }[]; edges: number[][] }>("graph", { file: "README.md" });
		assert.equal(graph.nodes.length, 2);
		assert.deepEqual(graph.edges, [
			[0, 1],
			[1, 0],
		]);
		assert.deepEqual(reader.call("resolve", { file: "README.md", raw: "notes/Guide#Setup-1", wiki: true }), {
			kind: "Local",
			file: "notes/Guide.md",
			fragment: "setup-1",
		});
		reader.drop();
	});

	it("refuses a draft on a read-only reader and answers one on a writable load", () => {
		const { reader, notes } = loaded(engine);
		const draft = reader.call<{ text: string; tag: string; crlf: boolean }>("draft", { file: "README.md" });
		assert.equal(draft.crlf, false);
		assert.equal(draft.text, hostOf(FIXTURES).texts.find((f) => f.file === "README.md")?.text);
		const stale = engine.open();
		stale.call("load", { entries: notes.entries, folder: "fixtures" });
		stale.call("texts", { files: notes.texts });
		assert.throws(
			() => stale.call("draft", { file: "README.md" }),
			(error: unknown) => error instanceof Fault && error.kind === "unsupported",
		);
		reader.drop();
		stale.drop();
	});

	it("traps on a panic: that reader is gone, another keeps working, and a fresh one loads", () => {
		const { reader } = loaded(engine);
		const other = loaded(engine).reader;
		assert.throws(
			() => reader.call("__panic", {}),
			(error: unknown) => error instanceof Fault && error.kind === "panic",
		);
		// The handle it ran on is gone: not_found, never a stale answer.
		assert.throws(
			() => reader.call("version", {}),
			(error: unknown) => error instanceof Fault && error.kind === "not_found",
		);
		assert.equal(other.call<{ abi: number }>("version", {}).abi, 1);
		reader.drop();
		other.drop();
		// What the readers object does next: a fresh reader, loaded anew.
		const fresh = loaded(engine).reader;
		assert.deepEqual(fresh.call<{ files: string[] }>("catalog", {}).files, [
			"math.md",
			"notes/Guide.md",
			"README.md",
		]);
		fresh.drop();
	});
});
