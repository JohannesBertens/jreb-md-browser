// The server's own: the Markdown core's wasm behind the plugin's vendored module, and the readers that hold a library
// in it. `Engine` is the module compiled once per server generation; a `Reader` is one instance of it, a library's
// catalog and texts in the core's memory; `Readers` is the object per library that owns its reader, lists the folder on
// the machine, feeds the core and answers its methods. Not the plugin's API (contract.ts is), so no other plugin
// imports it.
//
// The memory protocol is `crates/md-wasm/tools/smoke.mjs`'s: a call's method and arguments are written with `mdx_alloc`
// and freed after; the answer is JSON with a trailing NUL, its length through a cell of the host's, freed with that
// NUL-inclusive length. The memory is read again after every call: it may have grown. On wasm32 a panic in the core is
// a trap (`WebAssembly.RuntimeError`) that takes the handle it ran on, so a reader that trapped is dropped and the
// readers object opens a fresh one for the next call.
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { pluginFile } from "@earendil-works/chord/plugins";
import {
	appendedPath,
	bool,
	ChordError,
	type ComposeContext,
	type Context,
	type Ctx,
	contribute,
	type FacetHost,
	FolderPath,
	int,
	invalid,
	type JsonValue,
	lastName,
	method,
	nullable,
	obj,
	opt,
	type PiRoamPrincipal,
	type Reference,
	type RegistryTable,
	type Static,
	str,
	unknown,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { type ExecutionEnv, type FileError, Things } from "@earendil-works/pi-roam/v1/server";
import {
	MachineConnections,
	type MachineHost,
	type MachineKeep,
	reachMachine,
} from "@earendil-works/pi-roam/v1/server/environments";
import { LibraryId, LibraryKind } from "./contract.ts";
import { messages } from "./messages.ts";
import { jrebPlugin } from "./plugin.ts";

/** The plugin's vendored module, relative to its folder. */
const WASM = "vendor/md_wasm.wasm";

/** The largest note read whole (the core's own limit): past it a file is failed, not read. */
const NOTE_MAX = 32 * 1024 * 1024;

/** The bytes of text one library holds at most (the core's budget): past it the catalog is `partial`. */
const BUDGET = 64 * 1024 * 1024;

/** How many folders are listed, or notes read, at once on a machine. */
const CONCURRENCY = 8;

/** How long a listing is taken as current: a call past it lists and reloads first. */
const FRESH_MS = 30_000;

/** How long a library's reader outlives its last holder before it is dropped. */
const IDLE_MS = 10 * 60_000;

const ENCODER = new TextEncoder();
const DECODER = new TextDecoder("utf-8", { fatal: true });

// ---------------------------------------------------------------------------------------------
// The engine and a reader

/** What the core answers for a fault, as the ABI names it. */
export type FaultKind = "not_found" | "need_text" | "invalid" | "unsupported" | "panic";

/** A fault the core answered, or a trap: `kind` as the ABI names it, `message` for logs and agents. */
export class Fault extends Error {
	readonly kind: FaultKind;
	constructor(kind: FaultKind, message: string) {
		super(message);
		this.name = "Fault";
		this.kind = kind;
	}
}

/** The module's exports, as its ABI declares them. */
type Exports = {
	memory: WebAssembly.Memory;
	mdx_alloc(len: number): number;
	mdx_free(ptr: number, len: number): void;
	mdx_open(): number;
	mdx_drop(handle: number): void;
	mdx_call(
		handle: number,
		methodPtr: number,
		methodLen: number,
		argsPtr: number,
		argsLen: number,
		outLen: number,
	): number;
};

/** The Markdown core compiled: one per server generation, every reader an instance of it. */
export class Engine {
	readonly #module: WebAssembly.Module;

	constructor(module: WebAssembly.Module) {
		this.#module = module;
	}

	/** The plugin's vendored module, read from its folder and compiled. */
	static vendored(): Engine {
		return new Engine(new WebAssembly.Module(readFileSync(pluginFile(WASM))));
	}

	/** A new reader: its own instance of the module, holding one library. */
	open(): Reader {
		return new Reader(new WebAssembly.Instance(this.#module, {}));
	}
}

/** One library in the core: an instance and its handle, through the ABI's memory protocol. */
export class Reader {
	readonly #exports: Exports;
	readonly #handle: number;
	/** The host's cell for an answer's length, allocated once. */
	readonly #outLen: number;
	#dropped = false;

	constructor(instance: WebAssembly.Instance) {
		// The module is the core's, whose exports are these (lib.rs).
		this.#exports = instance.exports as Exports;
		this.#handle = this.#exports.mdx_open();
		this.#outLen = this.#exports.mdx_alloc(4);
	}

	/** The handle the core knows this reader by. */
	get handle(): number {
		return this.#handle;
	}

	/**
	 * The core's answer to `method` with `args`, as the caller's type: the ABI's shapes are the caller's to name
	 * (lib.rs's table). Throws a `Fault` for `{"error": …}` and for a trap.
	 */
	call<T = JsonValue>(method: string, args: object): T {
		const e = this.#exports;
		const [methodPtr, methodLen] = this.#put(method);
		const [argsPtr, argsLen] = this.#put(JSON.stringify(args));
		let ptr: number;
		try {
			ptr = e.mdx_call(this.#handle, methodPtr, methodLen, argsPtr, argsLen, this.#outLen);
		} catch (error) {
			// wasm32 has no unwinding: a panic in the core is a trap, and it took this reader's handle with it.
			if (error instanceof WebAssembly.RuntimeError) throw new Fault("panic", error.message);
			throw error;
		} finally {
			e.mdx_free(methodPtr, methodLen);
			e.mdx_free(argsPtr, argsLen);
		}
		const len = new Uint32Array(e.memory.buffer, this.#outLen, 1)[0];
		// The trailing NUL is not text.
		const text = DECODER.decode(new Uint8Array(e.memory.buffer, ptr, len - 1));
		e.mdx_free(ptr, len);
		const answer: unknown = JSON.parse(text);
		if (isFault(answer)) throw new Fault(answer.error.kind, answer.error.message);
		return answer as T;
	}

	/** Lets the core forget this reader; its memory goes with it. Safe to repeat. */
	drop(): void {
		if (this.#dropped) return;
		this.#dropped = true;
		const e = this.#exports;
		e.mdx_free(this.#outLen, 4);
		e.mdx_drop(this.#handle);
	}

	/** `text` written into the core's memory: its pointer and length. */
	#put(text: string): [number, number] {
		const bytes = ENCODER.encode(text);
		const ptr = this.#exports.mdx_alloc(bytes.length);
		new Uint8Array(this.#exports.memory.buffer, ptr, bytes.length).set(bytes);
		return [ptr, bytes.length];
	}
}

/** Whether `answer` is the ABI's error shape. */
function isFault(answer: unknown): answer is { error: { kind: FaultKind; message: string } } {
	return (
		typeof answer === "object" &&
		answer !== null &&
		"error" in answer &&
		typeof answer.error === "object" &&
		answer.error !== null &&
		typeof Reflect.get(answer.error, "kind") === "string" &&
		typeof Reflect.get(answer.error, "message") === "string"
	);
}

// ---------------------------------------------------------------------------------------------
// The listing and the texts

/** One entry of a library's listing as the core takes it: `dir` is "" at the root, `len` its bytes, `modified` ms since the epoch. */
type Entry = {
	readonly dir: string;
	readonly name: string;
	readonly kind: "dir" | "file" | "symlink";
	readonly len: number;
	readonly modified?: number;
};

/** What the core's `load` answers. */
type LoadAnswer = {
	revision: number;
	files: string[];
	media: string[];
	initial: string | null;
	need: string[];
	needBytes: number;
	partial: boolean;
};

/** What the core's `catalog` answers. */
export type CatalogAnswer = {
	revision: number;
	files: string[];
	media: string[];
	initial: string | null;
	partial: boolean;
	missing: string[];
};

/** What the core's `check_save` answers. */
export type CheckAnswer = { ok: true } | { ok: false; reason: string };

/** A file of a listing by path: its size and modification time as listed. */
type Listed = ReadonlyMap<string, { readonly len: number; readonly modified: number | undefined }>;

/**
 * Lists `folder` on `env`: every entry below it, depth first, going into no hidden or `node_modules` folder (the core
 * lists no note below one, `resolve.rs`'s `valid`; it filters the entries it is given itself). A folder the machine can't
 * list is skipped, as the core's own walk skips it; the library's folder itself failing refuses.
 */
async function listLibrary(env: ExecutionEnv, folder: FolderPath, ctx: Context): Promise<Entry[]> {
	const out: Entry[] = [];
	const pending: string[] = [""];
	await inParallel(async () => {
		for (let dir = pending.pop(); dir !== undefined; dir = pending.pop()) {
			const listed = await env.listDir(dir === "" ? folder : joined(folder, dir), ctx);
			if (!listed.ok) {
				if (dir === "") throw unreadableFolder(folder, listed.error);
				continue;
			}
			for (const info of listed.value) {
				if (info.kind === "directory" && !descended(info.name)) continue;
				out.push({
					dir,
					name: info.name,
					kind: info.kind === "directory" ? "dir" : info.kind,
					len: info.size,
					modified: Number.isFinite(info.mtimeMs) ? Math.trunc(info.mtimeMs) : undefined,
				});
				if (info.kind === "directory") pending.push(dir === "" ? info.name : `${dir}/${info.name}`);
			}
		}
	});
	return out;
}

/** Whether the walk goes into a folder named `name` (see `listLibrary`). */
function descended(name: string): boolean {
	return (
		name !== "" && !name.startsWith(".") && !name.includes("\\") && !name.includes("\0") && name !== "node_modules"
	);
}

/** Runs `work` on `CONCURRENCY` workers at once, each pulling from the queue they share. */
async function inParallel(work: () => Promise<void>): Promise<void> {
	await Promise.all(Array.from({ length: CONCURRENCY }, () => work()));
}

/** Full path `path` below placed folder `folder`, by the machine's own rules: a placed folder is full, so it has rules to join by. */
function joined(folder: FolderPath, path: string): string {
	return appendedPath(folder, path)!;
}

/** The path of a listing's entry, relative to the library's folder. */
function pathOf(entry: { readonly dir: string; readonly name: string }): string {
	return entry.dir === "" ? entry.name : `${entry.dir}/${entry.name}`;
}

/** The files of a listing by path. */
function listedOf(entries: readonly Entry[]): Listed {
	const out = new Map<string, { len: number; modified: number | undefined }>();
	for (const entry of entries) {
		if (entry.kind === "file") out.set(pathOf(entry), { len: entry.len, modified: entry.modified });
	}
	return out;
}

/**
 * The files of `entries` whose size or modification time differs from `listed`: their held text is stale. A file new to
 * the listing is not among them: the core asks for it (`load`'s `need`).
 */
function changedSince(listed: Listed | undefined, entries: readonly Entry[]): Set<string> {
	const out = new Set<string>();
	if (listed === undefined) return out;
	for (const entry of entries) {
		if (entry.kind !== "file") continue;
		const before = listed.get(pathOf(entry));
		if (before !== undefined && (before.len !== entry.len || before.modified !== entry.modified))
			out.add(pathOf(entry));
	}
	return out;
}

/** What reading a batch of notes yielded: their texts, the ones failed (not to be asked for again until they change), and the ones left unread for the budget. */
type Read = {
	readonly files: { readonly file: string; readonly text: string }[];
	readonly failed: string[];
	readonly unread: string[];
};

/**
 * Reads the notes `files` (paths relative to `folder`) on `env`, `CONCURRENCY` at once and in order: one past
 * `NOTE_MAX` (`sizes` says, else its read length), unreadable or not UTF-8 is failed; one whose bytes would pass
 * `budget` is left unread.
 */
async function readTexts(
	env: ExecutionEnv,
	folder: FolderPath,
	files: readonly string[],
	sizes: Listed,
	budget: number,
	ctx: Context,
): Promise<Read> {
	const texts: { file: string; text: string }[] = [];
	const failed: string[] = [];
	const unread: string[] = [];
	let used = 0;
	let next = 0;
	await inParallel(async () => {
		for (let at = next++; at < files.length; at = next++) {
			const file = files[at];
			const size = sizes.get(file)?.len ?? 0;
			if (used + size > budget) {
				unread.push(file);
				continue;
			}
			if (size > NOTE_MAX) {
				failed.push(file);
				continue;
			}
			const read = await env.readBinaryFile(joined(folder, file), ctx);
			if (!read.ok || read.value.byteLength > NOTE_MAX) {
				failed.push(file);
				continue;
			}
			try {
				texts.push({ file, text: DECODER.decode(read.value) });
			} catch {
				// Not UTF-8.
				failed.push(file);
				continue;
			}
			used += read.value.byteLength;
		}
	});
	return { files: texts, failed, unread };
}

/** A picture's type by its extension, as the core catalogs media (`resolve.rs`'s `media`): the one table the ABI does not hand over. */
const MEDIA: Readonly<Record<string, string>> = {
	png: "image/png",
	jpg: "image/jpeg",
	jpeg: "image/jpeg",
	gif: "image/gif",
	webp: "image/webp",
	avif: "image/avif",
	svg: "image/svg+xml",
	bmp: "image/bmp",
	ico: "image/x-icon",
};

/** The type of the picture `path` names, or `undefined` for a name the core does not catalog as media. */
export function mimeOf(path: string): string | undefined {
	const dot = path.lastIndexOf(".");
	return MEDIA[(dot < 0 ? "" : path.slice(dot + 1)).toLowerCase()];
}

// ---------------------------------------------------------------------------------------------
// The readers

/** What a library's reader holds of it: the catalog as the core last answered it, and whether anything was loaded. */
export const ReadersState = obj({
	revision: int(),
	fileCount: int(),
	initial: nullable(str()),
	partial: bool(),
	loaded: bool(),
});
export type ReadersState = Static<typeof ReadersState>;

/** Nothing loaded yet. */
const UNLOADED: ReadersState = { revision: 0, fileCount: 0, initial: null, partial: false, loaded: false };

/** A library's readers: one object per library, holding its reader in the core. It checks no caller (the kind's methods do). */
export const Readers = jrebPlugin.local("readers", {
	version: 1,
	params: { library: LibraryId },
	members: {
		/** The core's `method` with `args` on the library's reader, listed and loaded first when the listing is stale. */
		call: method(obj({ workspace: WorkspaceId, method: str(), args: unknown() }), unknown()),
		/** Lists the folder anew and reloads what changed; answers what the reader holds. */
		refresh: method(obj({ workspace: WorkspaceId }), ReadersState),
		/** The catalog as held. */
		catalog: ReadersState,
	},
});

/** The readers of one library as the kind's object uses them: typed over the local's JSON answers. */
export type ReadersApi = {
	/** The core's `method` with `args`, the library loaded first when stale. */
	call<T>(workspace: WorkspaceId, method: string, args: object, ctx: Ctx<PiRoamPrincipal>): Promise<T>;
	/** Lists and loads the library anew; answers what it holds. */
	refresh(workspace: WorkspaceId, ctx: Ctx<PiRoamPrincipal>): Promise<ReadersState>;
	/** The catalog as held. */
	state(): ReadersState;
};

/** `ref` as the kind's object uses it. */
export function readersOf(ref: Reference<typeof Readers>): ReadersApi {
	return {
		call: async <T>(workspace: WorkspaceId, method: string, args: object, ctx: Ctx<PiRoamPrincipal>) => {
			const answer = await ref.call({ workspace, method, args }, ctx);
			// The ABI's shapes are the caller's to name (lib.rs's table); the kind's methods name them.
			return answer as T;
		},
		refresh: (workspace, ctx) => ref.refresh({ workspace }, ctx),
		state: () => ref.catalog.value,
	};
}

/** A library's reader as its readers object holds it, with what it listed last, when it loaded, and the load under way. */
class Held {
	reader: Reader;
	listed: Listed | undefined;
	loadedAt = 0;
	/** The load callers of the moment share, so two asks of a stale reader list the folder once. */
	loading: Promise<ReadersState> | undefined;

	constructor(engine: Engine) {
		this.reader = engine.open();
	}

	/** The reader goes: the core forgets the library. */
	drop(): void {
		this.reader.drop();
	}

	/** After a panic: the trapped reader is gone; a fresh one holds nothing. */
	renew(engine: Engine): void {
		this.drop();
		this.reader = engine.open();
		this.listed = undefined;
		this.loadedAt = 0;
		this.loading = undefined;
	}

	/** Whether the last listing is younger than `FRESH_MS`. */
	get fresh(): boolean {
		return this.listed !== undefined && Date.now() - this.loadedAt < FRESH_MS;
	}
}

/** What a readers object works with, made per call: the server's handles and the library's placed folder. */
type Deps = {
	readonly things: Reference<typeof Things>;
	readonly keep: MachineKeep;
	readonly engine: Engine;
	readonly held: Held;
	readonly status: { set(state: ReadersState): void };
	readonly workspace: WorkspaceId;
	readonly machine: MachineId;
	readonly folder: FolderPath;
};

/** The wasm engine of this server generation: what the engine object publishes and every reader is opened from; none until the engine object is live. */
export const Engines = jrebPlugin.registry<Engine, Engine | undefined>("engines", { version: 1 });

/** The engine's object: compiles the vendored module and holds it for the plugin's life. */
export const EngineObject = jrebPlugin.local("engine", { version: 1, params: {}, members: {} });

/** A library's record: where it is, written by its `making` and retired with it. Nothing until then. */
export const LibraryRecord = obj({ folder: opt(FolderPath), machine: opt(MachineId) });
export const Record = jrebPlugin.thingValue(LibraryKind, "record", {
	version: 1,
	schema: LibraryRecord,
	empty: {},
});

/** The library's folder and machine as its record keeps them. */
export type Placed = { readonly folder: FolderPath; readonly machine: MachineId };

/** The record's folder and machine: a library anyone holds was placed by its `making`, so a record without them is not live yet. */
export function placedOf(record: Static<typeof LibraryRecord>): Placed {
	if (record.folder === undefined || record.machine === undefined) {
		throw new ChordError({ code: "not_ready", message: "jreb.md-explorer: the library is not placed yet" });
	}
	return { folder: record.folder, machine: record.machine };
}

/** Serves the engine (compiled once, held for the plugin's life) on `host`. */
export function serveEngine(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(Engines, { compose: theEngine });
	host.serve(EngineObject, (_params, self) => {
		self.contribute(Engines, Engine.vendored());
		return {};
	});
	// Held for the plugin's life, so the module is compiled once per generation.
	contribute(host, jrebPlugin.id("engine-held"), (self) => void self.get(EngineObject, {}));
}

/** The registry's value: the engine the engine object contributed (none before that; a second is reported). */
function theEngine(table: RegistryTable<Engine>, { report }: ComposeContext): Engine | undefined {
	const [first, ...more] = table;
	if (more.length > 0) {
		report({ message: "only the engine object gives the engine", plugins: table.map(({ plugin }) => plugin) });
	}
	return first?.value;
}

/** Serves the readers on `host`: one object per library, kept `IDLE_MS` past its last holder. */
export function serveReaders(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		Readers,
		({ library }, self) => {
			const things = self.get(Things, {});
			const keep = self.registry(MachineConnections);
			const engines = self.registry(Engines);
			const record = Record.at(self, library);
			const status = self.writable<ReadersState>(UNLOADED);
			self.retryOn(engines);
			const engine = (): Engine => {
				// The engine object contributes it at the load; a reader asked before that waits for the next value.
				const found = engines.value;
				if (found === undefined) throw new Error("jreb.md-explorer: the engine is not compiled yet");
				return found;
			};
			const held = self.open(
				async () => new Held(engine()),
				(opened) => opened.drop(),
			);
			const deps = (workspace: WorkspaceId): Deps => ({
				things,
				keep: keep.value,
				engine: engine(),
				held: held.value,
				status,
				workspace,
				...placedOf(record.value.value),
			});
			return {
				catalog: self.derive([status], ([state]) => state),
				call: ({ workspace, method, args }, ctx) => call(deps(workspace), method, args, ctx),
				refresh: ({ workspace }, ctx) => reload(deps(workspace), ctx),
			};
		},
		{ linger: IDLE_MS },
	);
}

/** The core's `method` on the library's reader: loaded first when stale; a page the core lacks text for is read and asked again; a panicked reader is replaced. */
async function call(deps: Deps, method: string, args: unknown, ctx: Ctx<PiRoamPrincipal>): Promise<JsonValue> {
	// The core takes an object; anything else is the empty arguments.
	const object: object = typeof args === "object" && args !== null ? args : {};
	if (method !== "version" && !deps.held.fresh) await reload(deps, ctx);
	try {
		return deps.held.reader.call(method, object);
	} catch (error) {
		if (!(error instanceof Fault)) throw error;
		if (error.kind === "panic") {
			deps.held.renew(deps.engine);
			deps.status.set(UNLOADED);
			throw invalid("args", `jreb.md-explorer: ${method}: the core panicked: ${error.message}`, {
				message: messages.message("panicked"),
			});
		}
		if (error.kind === "need_text" && "file" in object && typeof object.file === "string") {
			// A note beyond the budget, asked for by its page: read it alone, then ask again.
			await supply(deps, object.file, ctx);
			try {
				return deps.held.reader.call(method, object);
			} catch (again) {
				if (again instanceof Fault) throw refused(method, object, again);
				throw again;
			}
		}
		throw refused(method, object, error);
	}
}

/** Loads the library, as the load under way already does for every caller asking in the meantime. */
async function reload(deps: Deps, ctx: Ctx<PiRoamPrincipal>): Promise<ReadersState> {
	if (deps.held.loading === undefined) {
		deps.held.loading = load(deps, ctx).finally(() => {
			deps.held.loading = undefined;
		});
	}
	return deps.held.loading;
}

/** Lists the folder, loads the listing into the core, reads what is new or changed, and tells the state. */
async function load(deps: Deps, ctx: Ctx<PiRoamPrincipal>): Promise<ReadersState> {
	const at = await reached(deps, ctx);
	const entries = await listLibrary(at.env, deps.folder, ctx);
	const changed = changedSince(deps.held.listed, entries);
	const loaded = deps.held.reader.call<LoadAnswer>("load", {
		entries,
		folder: lastName(deps.folder),
		writable: true,
	});
	const sizes = listedOf(entries);
	// What changed is read first: its old text would be served otherwise; then what is new, as the core asks for it.
	const wanted = [...changed, ...loaded.need.filter((file) => !changed.has(file))];
	const read = await readTexts(at.env, deps.folder, wanted, sizes, BUDGET, ctx);
	// A changed file past the budget fails rather than serves its old text; a new one is asked for by its page.
	const failed = [...read.failed, ...read.unread.filter((file) => changed.has(file))];
	deps.held.reader.call("texts", { files: read.files, failed });
	const catalog = deps.held.reader.call<CatalogAnswer>("catalog", {});
	deps.held.listed = sizes;
	deps.held.loadedAt = Date.now();
	const state = stateOf(catalog);
	deps.status.set(state);
	return state;
}

/** Reads the note `file` alone and hands the core its text. */
async function supply(deps: Deps, file: string, ctx: Ctx<PiRoamPrincipal>): Promise<void> {
	const at = await reached(deps, ctx);
	const read = await readTexts(at.env, deps.folder, [file], new Map(), Number.MAX_SAFE_INTEGER, ctx);
	deps.held.reader.call("texts", { files: read.files, failed: read.failed });
}

/** The catalog as the state shows it. */
function stateOf(catalog: CatalogAnswer): ReadersState {
	const { revision, files, initial, partial } = catalog;
	return { revision, fileCount: files.length, initial, partial, loaded: true };
}

/** The library's machine, reached as the server: what lists, reads and writes go through. Refused in words when it is not there or can't be reached. */
export async function reachedMachine(
	things: Reference<typeof Things>,
	keep: MachineKeep,
	workspace: WorkspaceId,
	machine: MachineId,
	ctx: Context,
): Promise<MachineHost> {
	let at: MachineHost | undefined;
	try {
		at = await reachMachine(things, keep, workspace, machine, ctx);
	} catch (error) {
		ctx.abortSignal?.throwIfAborted();
		throw unreachable(machine, error);
	}
	if (at === undefined) throw unreachable(machine, undefined);
	return at;
}

/** `deps`' machine, reached as the server. */
function reached(deps: Deps, ctx: Context): Promise<MachineHost> {
	return reachedMachine(deps.things, deps.keep, deps.workspace, deps.machine, ctx);
}

/** A fault of the core as the caller reads it: English for logs and agents, a message for people. */
function refused(method: string, args: object, fault: Fault): ReturnType<typeof invalid> {
	const text = `jreb.md-explorer: ${method}: ${fault.message}`;
	const file: unknown = Reflect.get(args, "file");
	switch (fault.kind) {
		case "not_found":
			// The core names no file in its fault: the call's own says which note is missing.
			return typeof file === "string"
				? invalid("args", `${text} (${file})`, { message: messages.message("noNote", file) })
				: invalid("args", text, { message: messages.message("couldNotRead", fault.message) });
		case "unsupported":
			return invalid("args", text, { message: messages.message("readOnly") });
		default:
			return invalid("args", text, { message: messages.message("couldNotRead", fault.message) });
	}
}

/** The refusal of a machine that can't be reached (`error`: why its connect failed). */
function unreachable(machine: MachineId, error: unknown): ReturnType<typeof invalid> {
	const why = error instanceof Error ? `: ${error.message}` : "";
	return invalid("args", `jreb.md-explorer: machine ${machine} can't be reached${why}`, {
		message: messages.message("machineUnreachable"),
	});
}

/** The refusal of a folder that can't be listed. */
function unreadableFolder(folder: FolderPath, error: FileError): ReturnType<typeof invalid> {
	return invalid("args", `jreb.md-explorer: ${folder}: ${error.message}`, {
		message: messages.message("folderUnreadable", folder, error.message),
	});
}

/**
 * Writes `text` to note `file` of the library at `at` atomically: a temporary file in the folder
 * (`.<name>.md-explorer-<random>.tmp`), written and flushed, renamed over the note, the folder flushed. A failure before
 * the rename removes the temporary file and refuses; the note is as it was.
 */
export async function writeText(
	at: MachineHost,
	folder: FolderPath,
	file: string,
	text: string,
	ctx: Context,
): Promise<void> {
	const { env } = at;
	const temporary = joined(folder, `.${lastName(file)}.md-explorer-${randomBytes(6).toString("hex")}.tmp`);
	const note = joined(folder, file);
	const written = await env.writeFile(temporary, ENCODER.encode(text), ctx);
	if (!written.ok) throw saveFailed(written.error);
	try {
		const flushed = await env.flushFile(temporary, ctx);
		if (!flushed.ok) throw saveFailed(flushed.error);
		const renamed = await env.renameFile(temporary, note, ctx);
		if (!renamed.ok) throw saveFailed(renamed.error);
	} catch (error) {
		// The note is as it was; the temporary file goes.
		await env.remove(temporary, { force: true }, ctx);
		throw error;
	}
	const dir = await env.flushDir(folder, ctx);
	if (!dir.ok) throw saveFailed(dir.error);
}

/** The refusal of a save that could not write. */
function saveFailed(error: FileError): ReturnType<typeof invalid> {
	return invalid("args", `jreb.md-explorer: save: ${error.message}`, {
		message: messages.message("saveFailed", error.message),
	});
}
