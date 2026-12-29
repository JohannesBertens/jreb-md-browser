// The library view (`LibraryScreen`): what a person reads of a Markdown library at its piece of the address
// (`LibraryRoute`): a title row (the note's path as the title, the library's folder beside it, the view's buttons), then
// the index beside the article (a drawer on a phone, `useSheet`), or the graph, or the source. The buttons: the index on a
// phone, Find (the index's search, focused), Contents (the outline in a popover, the heading in view marked), Graph and Raw
// (the note's other looks, a step each), Backlinks (scrolled to under the article), Open in Files (inside a session: the
// note beside the conversation, in the File pane), and Edit beside Raw for a Participant (the editor of `editor.tsx` at its
// own piece; a draft kept across moves in `drafts.ts`, offered back by the banner while reading). A note's page is loaded
// per note and catalog revision (`answers.ts`); the article's scroller is the same element at every entry, so the chrome
// keeps its place on Back.

import { IconButton } from "@earendil-works/elanor-react";
import { appendedPath } from "@earendil-works/pi-roam/v1";
import {
	CodeIcon,
	EditIcon,
	ErrorLine,
	FolderOpenIcon,
	LanIcon,
	MenuBookIcon,
	MenuIcon,
	PickerShell,
	ReplyIcon,
	SearchIcon,
	SheetFrame,
	type ThingViewProps,
	TitleRow,
	useMessages,
	useNarrowViewport,
	usePageSlot,
	useSheet,
} from "@earendil-works/pi-roam/v1/web";
import { FilePane } from "@earendil-works/pi-roam/v1/web/files";
import { useDrawingApp } from "@earendil-works/pi-roam/v1/web/kit";
import { useSessionSide } from "@earendil-works/pi-roam/v1/web/transcript";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { LibraryKind, LibrarySpot } from "../contract.ts";
import { messages } from "../messages.ts";
import { type Load, type PageAnswer, type Read, useFiles, usePage } from "./answers.ts";
import stylesArticle from "./article.module.css";
import { Article } from "./article.tsx";
import { Backlinks } from "./backlinks.tsx";
import { DraftBanner } from "./draft-banner.tsx";
import { Drafts, type KeptDraft } from "./drafts.ts";
import { Editor, type Keep } from "./editor.tsx";
import { GraphView } from "./graph.tsx";
import { Index } from "./index-tree.tsx";
import styles from "./library.module.css";
import { editSpot, graphSpot, type PageAt, pageSpot, rawSpot, scopeOf } from "./library-route.ts";
import { Outline } from "./outline.tsx";
import { RawView } from "./raw.tsx";
import type { ArticleTarget } from "./render-node.ts";
import { type SpotHref, useSpotHref } from "./use-spot-href.ts";

/** A hit as the address names it: the catalog revision it was found at, and its bytes. */
type HitSpan = NonNullable<LibrarySpot["hit"]>;

/** What the view reads of the library: where it is (its folder and machine), the catalog as the server holds it, and the note it opens at. */
export const READ = ["folder", "machine", "revision", "fileCount", "initial", "partial"] as const;

/** The phone's index drawer, by its sheet id. */
const INDEX = "index";

/** A library at its spot. */
export function LibraryScreen({
	workspace,
	thing,
	held,
	route,
}: ThingViewProps<typeof LibraryKind, typeof READ, LibrarySpot>) {
	const { folder, machine, revision, fileCount, initial, partial } = held.data;
	const read = held.can.read;
	const edit = held.can.edit;
	const { t } = useMessages(messages);
	const spot = route.value;
	const { go, replace } = route;
	const narrow = useNarrowViewport();
	const sheet = useSheet();
	const side = useSessionSide();
	const level = useDrawingApp() === undefined ? 1 : 2;
	const screen = useRef<HTMLDivElement>(null);
	const [q, setQ] = useState("");
	const [focus, setFocus] = useState(0);
	const [current, setCurrent] = useState<string | undefined>(undefined);
	// The note the spot is about: the graph's is asked of the core when left out; a page's or source's is the library's first.
	const file = spot.file ?? (spot.kind === "graph" ? undefined : (initial ?? undefined));
	const page = usePage(read, spot.kind === "graph" || spot.kind === "edit" ? undefined : file, revision);
	const files = useFiles(read, q);
	// The drafts kept for the library (per thing), each change of the editor's written here, read back on any return.
	const [drafts, setDrafts] = usePageSlot(Drafts, thing);
	const keep = useMemo<Keep>(
		() => ({
			keep: (file: string, draft: KeptDraft) => setDrafts((now) => ({ ...now, [file]: draft })),
			drop: (file: string) =>
				setDrafts((now) => Object.fromEntries(Object.entries(now).filter(([name]) => name !== file))),
			leave: () => {
				if (file !== undefined) replace(pageSpot(file));
			},
		}),
		[file, replace, setDrafts],
	);
	const target = useMemo<ArticleTarget>(() => ({ kind: "thing", workspace, thing }), [workspace, thing]);
	const href = useSpotHref(target);
	// The drawer is a phone's: closed when the viewport widens, so no invisible sheet keeps a history entry.
	const isOpen = sheet.isOpen(INDEX);
	const close = sheet.close;
	useEffect(() => {
		if (!narrow && isOpen) close();
	}, [narrow, isOpen, close]);
	const openIndex = useCallback(() => {
		setFocus((count) => count + 1);
		if (narrow) sheet.open(INDEX);
	}, [narrow, sheet]);
	const at: PageAt | undefined =
		spot.kind !== "page"
			? undefined
			: spot.heading !== undefined
				? { kind: "heading", id: spot.heading }
				: spot.hit === undefined
					? undefined
					: { kind: "hit", ...spot.hit };
	const hit = at?.kind === "hit" ? at : undefined;
	const title = file ?? t("kindTitle");
	const outline = page.kind === "ready" ? page.value.outline : [];
	const actions = useMemo(
		() => (
			<>
				{narrow ? (
					<IconButton
						aria-label={t("index")}
						data-jreb-action="index"
						hierarchy="tertiary"
						onClick={() => sheet.open(INDEX)}
					>
						<MenuIcon />
					</IconButton>
				) : null}
				<IconButton aria-label={t("find")} data-jreb-action="find" hierarchy="tertiary" onClick={openIndex}>
					<SearchIcon />
				</IconButton>
				{spot.kind === "page" && page.kind === "ready" ? (
					<PickerShell
						data={{ "data-jreb-contents": "" }}
						title={t("contents")}
						trigger={
							<IconButton aria-label={t("contents")} data-jreb-action="contents" hierarchy="tertiary">
								<MenuBookIcon />
							</IconButton>
						}
					>
						{(close) => (
							<Outline
								current={current}
								onPick={(id) => {
									// Within the note: scrolled to where the heading is, the address as it is (a link to the
									// heading is what changes it, a step).
									close();
									screen.current
										?.querySelector(`[data-jreb-heading="${CSS.escape(id)}"]`)
										?.scrollIntoView({ block: "start" });
								}}
								outline={outline}
							/>
						)}
					</PickerShell>
				) : null}
				<IconButton
					aria-label={t("backlinks")}
					data-jreb-action="backlinks"
					disabled={spot.kind !== "page"}
					hierarchy="tertiary"
					onClick={() =>
						screen.current?.querySelector("[data-jreb-backlinks]")?.scrollIntoView({ block: "start" })
					}
				>
					<ReplyIcon />
				</IconButton>
				<IconButton
					aria-label={t("graph")}
					aria-pressed={spot.kind === "graph"}
					data-jreb-action="graph"
					hierarchy="tertiary"
					onClick={() => go(spot.kind === "graph" ? pageSpot(file) : graphSpot(file, "both", ""))}
				>
					<LanIcon />
				</IconButton>
				<IconButton
					aria-label={t("raw")}
					aria-pressed={spot.kind === "raw"}
					data-jreb-action="raw"
					disabled={file === undefined}
					hierarchy="tertiary"
					onClick={() => go(spot.kind === "raw" ? pageSpot(file) : rawSpot(file ?? ""))}
				>
					<CodeIcon />
				</IconButton>
				{edit?.draft === undefined || file === undefined ? null : (
					<IconButton
						aria-label={t("edit")}
						aria-pressed={spot.kind === "edit"}
						data-jreb-action="edit"
						hierarchy="tertiary"
						onClick={() => go(spot.kind === "edit" ? pageSpot(file) : editSpot(file))}
					>
						<EditIcon />
					</IconButton>
				)}
				{side === undefined || file === undefined ? null : (
					<IconButton
						aria-label={t("openInFiles")}
						data-jreb-action="files"
						hierarchy="tertiary"
						onClick={() => {
							const path = appendedPath(folder, file);
							if (path !== undefined) side.open(FilePane, { machine, path });
						}}
					>
						<FolderOpenIcon />
					</IconButton>
				)}
			</>
		),
		[narrow, spot.kind, page.kind, file, folder, machine, side, edit, t, sheet, openIndex, current, outline, go],
	);
	return (
		<div className={styles.screen} data-jreb-library="" data-jreb-spot={spot.kind} ref={screen}>
			<div className={styles.header}>
				<TitleRow
					actions={actions}
					data={{ "data-jreb-title": "" }}
					level={level}
					line={
						<span className={styles.folder} data-jreb-folder="">
							{folder}
						</span>
					}
					name={title}
				/>
			</div>
			{spot.kind === "edit" ? null : (
				<DraftBanner
					drafts={drafts}
					onDiscard={(file) => keep.drop(file)}
					onResume={(file) => go(editSpot(file))}
				/>
			)}
			<div className={styles.body}>
				{narrow ? null : (
					<Index
						current={file}
						fileCount={fileCount}
						files={files.kind === "ready" ? files.value : undefined}
						focus={focus}
						href={href}
						inSheet={false}
						onQ={setQ}
						partial={partial}
						q={q}
						read={read}
					/>
				)}
				{spot.kind === "graph" ? (
					<GraphView
						file={file}
						href={href}
						onOpen={(next) => go(pageSpot(next))}
						onQ={(words) => replace(graphSpot(spot.file, scopeOf(spot), words))}
						onScope={(scope) => replace(graphSpot(spot.file, scope, spot.q ?? ""))}
						q={spot.q ?? ""}
						read={read}
						scope={scopeOf(spot)}
					/>
				) : spot.kind === "raw" ? (
					<RawView page={page} />
				) : spot.kind === "edit" && file !== undefined ? (
					<Editor edit={edit} file={file} keep={keep} kept={drafts[file]} read={read} target={target} />
				) : (
					<PageSpot
						at={at}
						file={file}
						href={href}
						hit={hit}
						onCurrent={setCurrent}
						page={page}
						read={read}
						target={target}
					/>
				)}
			</div>
			{narrow && isOpen ? (
				<SheetFrame onClose={close} title={t("index")}>
					<Index
						current={file}
						fileCount={fileCount}
						files={files.kind === "ready" ? files.value : undefined}
						focus={focus}
						href={href}
						inSheet
						onQ={setQ}
						partial={partial}
						q={q}
						read={read}
					/>
				</SheetFrame>
			) : null}
		</div>
	);
}

/** The page at its spot: the article's scroller from the first frame (its place kept per entry), what it says while the page loads or fails, then the note and its backlinks. */
function PageSpot({
	page,
	file,
	at,
	hit,
	target,
	read,
	href,
	onCurrent,
}: {
	readonly page: Load<PageAnswer>;
	readonly file: string | undefined;
	readonly at: PageAt | undefined;
	readonly hit: HitSpan | undefined;
	readonly target: ArticleTarget;
	readonly read: Read | undefined;
	readonly href: SpotHref;
	readonly onCurrent: (id: string | undefined) => void;
}) {
	const { t } = useMessages(messages);
	if (page.kind === "ready" && file !== undefined)
		return (
			<Article at={at} hit={hit} onCurrent={onCurrent} page={page.value} read={read} target={target}>
				<Backlinks file={file} href={href} read={read} />
			</Article>
		);
	return (
		<div className={stylesArticle.article} data-jreb-article="" data-selectable="" tabIndex={-1}>
			<div className={stylesArticle.measure}>
				{page.kind === "failed" ? (
					<ErrorLine text={page.error} />
				) : file === undefined ? (
					<p className={styles.faded}>{t("noPage")}</p>
				) : (
					<p className={styles.faded} data-jreb-loading="">
						{t("loading")}
					</p>
				)}
			</div>
		</div>
	);
}
