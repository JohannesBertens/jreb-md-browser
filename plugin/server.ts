// The plugin on the server: the library kind (`thingServer`) over its readers, and the asset route. A library's `making`
// places its folder on its machine, checks the machine rule for the maker, and loads the folder once, so a folder without
// a note is refused before the thing exists. Every method first checks what its caller reaches of the machine at the place
// (Use: anywhere; Read alone: the place's folders only, as `pi.files` decides it), then asks the core through the readers.
// Nothing here checks a caller inside `implement` beyond that: the things layer admits the rest.
import {
	appendedPath,
	BACKGROUND_CONTEXT,
	type Caller,
	type Context,
	type Ctx,
	checkValue,
	contribute,
	defineFacet,
	type FacetHost,
	type FolderPath,
	forbidden,
	invalid,
	isChordError,
	type PiRoamPrincipal,
	type Reference,
	type Static,
	ThingId,
	WorkspaceId,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import {
	abortWhenLost,
	callerOf,
	callerOfPrincipal,
	type ExecutionEnv,
	Http,
	type HttpRequest,
	type HttpResponse,
	OneThing,
	Things,
	thingServer,
} from "@earendil-works/pi-roam/v1/server";
import {
	checkMachine,
	MachineConnections,
	type MachineKeep,
	machineAnswer,
	placedLocation,
} from "@earendil-works/pi-roam/v1/server/environments";
import { placeReachNow, reachablePath } from "@earendil-works/pi-roam/v1/server/files";
import { SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import { type Draft, type LibraryId, LibraryKind } from "./contract.ts";
import { messages } from "./messages.ts";
import {
	type Attachment,
	type CatalogAnswer,
	type CheckAnswer,
	type Placed,
	placedOf,
	Readers,
	Record,
	reachedMachine,
	readersOf,
	serveEngine,
	serveReaders,
	writeText,
} from "./own.server.ts";
import { ASSET_PATH, assetPath } from "./own.ts";
import { explorerPlugin } from "./plugin.ts";

/** A file opened for positional reads on a machine. */
type BinaryReader = Extract<Awaited<ReturnType<ExecutionEnv["openBinaryReader"]>>, { ok: true }>["value"];

/** What the `changed` event carries. */
type Changed = { revision: number; fileCount: number; partial: boolean };

export default defineFacet((host) => {
	serveEngine(host);
	serveReaders(host);
	thingServer(host, LibraryKind, {
		values: [Record],
		implement: ({ thing, workspace, caller, self }) => {
			const things = self.get(Things, {});
			const signIns = self.get(SignIns, {});
			const keep = self.registry(MachineConnections);
			const record = Record.at(self, thing);
			const held = self.get(Readers, { library: thing });
			const readers = readersOf(held);
			const changed = self.events<Changed>();
			/** Where the library is, read at each use. */
			const where = (): Placed => placedOf(record.value.value);
			/** Checks what the caller reaches of the library's folder, then asks the core. */
			const ask = async <T>(method: string, args: object, ctx: Ctx<PiRoamPrincipal>): Promise<T> => {
				await checkReach(things, keep.value, workspace, where(), caller, ctx);
				return readers.call<T>(workspace, method, args, ctx);
			};
			// `changed` after a load that moved the revision; the first value is where the holder came in.
			let revision: number | undefined;
			self.on(held.catalog, (call) => {
				if (revision !== undefined && call.value.revision !== revision) {
					const { revision: now, fileCount, partial } = call.value;
					changed.emit({ revision: now, fileCount, partial });
				}
				revision = call.value.revision;
			});
			return {
				folder: () => self.derive([record.value], ([where]) => placedOf(where).folder),
				machine: () => self.derive([record.value], ([where]) => placedOf(where).machine),
				revision: () => self.derive([held.catalog], ([state]) => state.revision),
				fileCount: () => self.derive([held.catalog], ([state]) => state.fileCount),
				initial: () => self.derive([held.catalog], ([state]) => state.initial),
				partial: () => self.derive([held.catalog], ([state]) => state.partial),
				changed: () => changed,
				files: ({ q }, ctx) => ask("files", { q }, ctx),
				search: ({ q, backlinks }, ctx) => ask("search", { q, backlinks }, ctx),
				graph: ({ file, scope, q, expand }, ctx) => ask("graph", { file, scope, q, expand }, ctx),
				page: ({ file }, ctx) => ask("document", { file }, ctx),
				resolve: ({ file, raw }, ctx) => ask("resolve", { file, raw }, ctx),
				asset: async ({ path }, ctx) => {
					const found = await pictureOf(things, keep.value, workspace, thing, where(), path, caller, ctx);
					// Only what the core cataloged is the library's to serve, with the type the core gives it: a file
					// beside the notes that is no attachment is not.
					if (found === undefined) throw invalidAsset(path);
					// The page sets no cookie (a reader is signed in by a token its link carries), so a picture loads by an address
					// signed for the reader's sign-in, as Files' downloads and the HTML widgets' frames do.
					const { principal } = ctx;
					if (principal?.kind !== "person" || principal.signIn === undefined) {
						throw forbidden("md-explorer: a picture needs a sign-in", {
							message: messages.message("noSignIn"),
						});
					}
					const { url } = await signIns.urlToken(
						{ signIn: principal.signIn, path: assetPath(workspace, thing, path), lasts: "hour" },
						ctx,
					);
					return { url, mime: found.mime };
				},
				refresh: async (_args, ctx) => {
					await checkReach(things, keep.value, workspace, where(), caller, ctx);
					const state = await readers.refresh(workspace, ctx);
					return { revision: state.revision, fileCount: state.fileCount, partial: state.partial };
				},
				draft: ({ file }, ctx) => ask("draft", { file }, ctx),
				preview: ({ file, text }, ctx) => ask("preview", { file, text }, ctx),
				save: async ({ file, tag, text }, ctx) => {
					const place = where();
					await checkReach(things, keep.value, workspace, place, caller, ctx);
					// Listed anew first, so a change on disk since the draft is one the core sees (the note's text is
					// asked for again, and the tag no longer names the file): the save is refused, writing nothing.
					await readers.refresh(workspace, ctx);
					const check = await readers.call<CheckAnswer>(workspace, "check_save", { file, tag, text }, ctx);
					// The core's refusal is an answer with its reason, the person's to read: a change on disk keeps the draft
					// open with its ways out; any other reason (a CR in the text, the limits, a control character) is said.
					if (!check.ok) {
						throw invalid("args", `md-explorer: ${file}: ${check.reason}`, {
							message:
								check.reason === "File changed on disk"
									? messages.message("changedOnDisk")
									: messages.message("saveFailed", check.reason),
						});
					}
					// The file's own text saved back writes nothing: the file stays as it is, its time too.
					const now = await readers.call<Static<typeof Draft>>(workspace, "draft", { file }, ctx);
					if (now.text !== text) {
						const at = await reachedMachine(things, keep.value, workspace, place.machine, ctx);
						await writeText(at, place.folder, file, now.crlf ? text.replaceAll("\n", "\r\n") : text, ctx);
						// Listed anew again: the core reads the saved note from the disk, the truth of it.
						await readers.refresh(workspace, ctx);
					}
					return { saved: true };
				},
			};
		},
		/**
		 * Places the folder on its machine (refused when it is missing or no folder), checks the machine rule for the
		 * maker (the server may name any machine), and loads the folder once: one with no note is refused, and nothing
		 * is made.
		 */
		making: async ({ thing, workspace, input, by }, ctx) => {
			const machine = input.machine ?? (await thisDevice(ctx));
			const caller = callerOf(by);
			const things = await ctx.get(Things, {});
			if (caller.kind !== "server") {
				checkMachine(machine, caller, await machineAnswer(things, workspace, machine, caller, ctx));
			}
			const { folder } = await placedLocation(workspace, { machine, folder: input.folder }, ctx);
			// Written before the commit, as the readers read where the library is from it; a make refused after it
			// leaves a value its thing never reads.
			await Record.start(thing, { folder, machine }, ctx);
			const state = await (await ctx.get(Readers, { library: thing })).refresh({ workspace }, ctx);
			if (state.fileCount === 0) {
				throw invalid("args", `md-explorer: ${folder} holds no Markdown notes`, {
					message: messages.message("noNotes"),
				});
			}
		},
	});
	serveAssets(host);
});

/**
 * The attachment `path` names of library `thing` at `workspace`, after checking what `caller` reaches of the library's
 * folder: the `asset` method's admission and lookup, and the route's (without the signing: a request comes by an address
 * signed already, and a second would be kept an hour for nothing). The machine's work runs in `working` (a route's is
 * cut by the loss of its hold). `undefined` for what the core did not catalog.
 */
async function pictureOf(
	things: Reference<typeof Things>,
	keep: MachineKeep,
	workspace: WorkspaceId,
	thing: LibraryId,
	where: Placed,
	path: string,
	caller: Caller,
	ctx: Ctx,
	working: Context = ctx,
): Promise<Attachment | undefined> {
	const readers = readersOf(await ctx.get(Readers, { library: thing }));
	await checkReach(things, keep, workspace, where, caller, ctx, working);
	const catalog = await readers.call<CatalogAnswer>(workspace, "catalog", {}, working);
	return catalog.media.find((one) => one.file === path);
}

/** What `caller` reaches of the library's folder on its machine at `workspace`: Use anywhere; Read alone only inside the place's folders (links followed, then checked). Refused with the machine rule's words, or Files' for a folder outside them. */
async function checkReach(
	things: Reference<typeof Things>,
	keep: MachineKeep,
	workspace: WorkspaceId,
	where: { readonly folder: FolderPath; readonly machine: MachineId },
	caller: Caller,
	ctx: Ctx,
	/** The machine's work runs in it: a route's is cut by the loss of its hold. */
	working: Context = ctx,
): Promise<void> {
	const reach = await placeReachNow(things, { workspace, machine: where.machine }, caller, ctx);
	if (reach.kind === "none") throw forbidden(reach.denial.text, { message: reach.denial.message });
	const host = await reachedMachine(things, keep, workspace, where.machine, working);
	await reachablePath(host, reach, workspace, where.folder, working);
}

/** The refusal of a path that is not a picture of the library. */
function invalidAsset(path: string): ReturnType<typeof invalid> {
	return invalid("args", `md-explorer: ${path} is not a picture of the library`, {
		message: messages.message("notMedia"),
	});
}

/** This device's machine (Pi's `pi.environments.this-device`), refused when there is none to put a library on. */
async function thisDevice(ctx: Ctx<PiRoamPrincipal>): Promise<MachineId> {
	const device = (await ctx.get(OneThing, { kind: ThisDevice.name })).thing.value;
	if (device === "") {
		throw forbidden("md-explorer: no machine for the library", { message: messages.message("noMachine") });
	}
	// This device's one thing implements the machine interface.
	return device as MachineId;
}

// ---------------------------------------------------------------------------------------------
// The asset route

/** A picture's own CSP: nothing in it loads from anywhere (an inline answer's adds `sandbox`, so nothing in it runs). */
const ASSET_CSP = "default-src 'none'";

/** Serves the asset route on `host`: `GET` (and `HEAD`) of a picture. */
function serveAssets(host: FacetHost<PiRoamPrincipal>): void {
	contribute(host, explorerPlugin.id("assets"), (self) => {
		const things = self.get(Things, {});
		const keep = self.registry(MachineConnections);
		self.contribute(Http, {
			routes: {
				[`GET ${ASSET_PATH}/:workspace/:thing/*`]: {
					handler: (request, ctx) => asset(request, things, keep.value, ctx),
				},
			},
		});
	});
}

/**
 * The answer to a request for a picture: its bytes with ranges, shown inline. The library is held as the person the
 * request is signed in as (a signed address, or a token the request carries; admission applies; 403 without `read`),
 * then `asset`'s own admission and lookup decide the path and name its type (404 for what is not the library's), and
 * the file is the library's folder joined with the path (the hold's `folder`, placed as the machine spells it), reached
 * as the server and opened without following its last component. The hold's loss ends the reads; the request's end
 * closes the file and lets go of the hold.
 */
async function asset(
	request: HttpRequest,
	things: Reference<typeof Things>,
	keep: MachineKeep,
	ctx: Ctx,
): Promise<HttpResponse> {
	const { workspace: namedWorkspace, thing: named, "*": names } = request.params;
	// The address is the trust boundary: each id checked against its brand's schema before it is one.
	if (checkValue(ThingId, named) !== undefined || checkValue(WorkspaceId, namedWorkspace) !== undefined)
		return { kind: "error", status: 400 };
	// Each checked against its brand's schema just above; the thing, held below as the library kind, is a library's.
	const at = { workspace: namedWorkspace as WorkspaceId, thing: named as LibraryId };
	let library: Reference<typeof LibraryKind.contract>;
	try {
		library = await ctx.get(LibraryKind.contract, at);
	} catch (error) {
		if (isChordError(error) && error.code === "forbidden") return { kind: "error", status: 403 };
		throw error;
	}
	const ended = new AbortController();
	abortWhenLost(library, "asset", ended, ctx);
	let released = false;
	const release = () => {
		if (released) return;
		released = true;
		ended.abort();
		library.release();
	};
	const working = withAbortSignal(ended.signal, ctx);
	try {
		// Without `read` there is no `asset` on the hold: 403, as a member withheld.
		const machineOf = library.machine;
		const folder = library.folder?.value;
		if (library.asset === undefined || machineOf === undefined || folder === undefined) {
			release();
			return { kind: "error", status: 403 };
		}
		const path = names ?? "";
		// Without `read` there is no picture either: the method's admission, by the same check and lookup.
		// Pi Roam's server signs requests in as its principals only.
		const caller = callerOfPrincipal(ctx.principal as PiRoamPrincipal);
		const found = await pictureOf(
			things,
			keep,
			at.workspace,
			at.thing,
			{ folder, machine: machineOf.value },
			path,
			caller,
			ctx,
			working,
		);
		if (found === undefined) {
			release();
			return { kind: "error", status: 404 };
		}
		const { mime } = found;
		// The file is where the hold says the library is.
		const real = appendedPath(folder, path);
		if (real === undefined) {
			release();
			return { kind: "error", status: 404 };
		}
		const machine = await reachedMachine(things, keep, at.workspace, machineOf.value, working);
		const opened = await machine.env.openBinaryReader(real, { noFollow: true }, working);
		if (!opened.ok) {
			release();
			return { kind: "error", status: opened.error.code === "not_found" ? 404 : 403 };
		}
		const reader = opened.value;
		const info = await reader.info(working);
		if (!info.ok) {
			await reader.close(BACKGROUND_CONTEXT);
			release();
			return { kind: "error", status: 404 };
		}
		// The close runs past the request's scope; the hold goes with the request.
		onEnd(ctx, () => {
			void reader.close(BACKGROUND_CONTEXT);
			release();
		});
		return {
			kind: "bytes",
			mime,
			size: info.value.size,
			ranges: true,
			inline: true,
			read: (offset, length, readCtx) => readPiece(reader, offset, length, withAbortSignal(ended.signal, readCtx)),
			headers: { "Content-Security-Policy": ASSET_CSP },
		};
	} catch (error) {
		release();
		if (isChordError(error) && error.code === "forbidden") return { kind: "error", status: 403 };
		if (isChordError(error) && error.code === "invalid") return { kind: "error", status: 404 };
		throw error;
	}
}

/** `length` bytes of `reader` from `offset`, as a route's `read` answers them. */
async function readPiece(reader: BinaryReader, offset: number, length: number, ctx: Context): Promise<Uint8Array> {
	const read = await reader.read(offset, length, ctx);
	if (!read.ok) throw new Error(`md-explorer: asset: ${read.error.message}`);
	return read.value;
}

/** Calls `end` once when the request's scope (`ctx`) ends; at once when it ended already. */
function onEnd(ctx: Context, end: () => void): void {
	const signal = ctx.abortSignal;
	if (signal === undefined || signal.aborted) {
		end();
		return;
	}
	signal.addEventListener("abort", end, { once: true });
}
