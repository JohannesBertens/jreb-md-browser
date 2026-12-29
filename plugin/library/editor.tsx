// The editor (`Editor`): a window over the page (Elanor's `Modal`, 80% of the viewport each way; the whole screen on a
// phone, where 80% is no gain) holding a note's draft in the source pane on the left and the live preview on the right at
// 840 px of the window or wider (`Preview only` hides the source; `Split` shows both), one pane at a time below with a
// `Source` / `Preview` switch. The draft is the kept one (`Drafts`, `drafts.ts`) or the file's from the core's `draft`, and
// every change is kept there: a move away from the editor (a link, Back, the index) keeps it, and the view offers it back.
// Save (Ctrl+S, Cmd+S) writes through `save` when the text changed (an unchanged save calls nothing, touching no file) and
// returns to reading the saved page; a refusal keeps the draft open with its words and the ways out: Copy draft, Reload disk
// (asked first), keep editing. Cancel (the button, Esc, the window's × or a press outside) asks before a changed draft is
// dropped (`question.tsx`), and leaves at once otherwise: the modal never closes on its own. A `changed` event is said in a
// line, the draft kept. The source keeps the focus while the preview updates.

import { Button, IconButton, Modal, SegmentedControl } from "@earendil-works/elanor-react";
import {
	CloseIcon,
	ErrorLine,
	NotAvailable,
	useAction,
	useEvents,
	useMessages,
	useNarrowViewport,
} from "@earendil-works/pi-roam/v1/web";
import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import { messages } from "../messages.ts";
import { type Edit, type Read, useDraft } from "./answers.ts";
import type { KeptDraft } from "./drafts.ts";
import styles from "./edit.module.css";
import { Preview } from "./preview.tsx";
import { Question } from "./question.tsx";
import type { ArticleTarget } from "./render-node.tsx";
import { SourcePane } from "./source-pane.tsx";

/** How the editor stands: editing or refused (each with a notice, if any), or a save under way. */
type Standing =
	| { readonly kind: "editing"; readonly notice: "copied" | undefined }
	| { readonly kind: "saving" }
	| { readonly kind: "refused"; readonly error: string; readonly notice: "copied" | undefined };

/** A question asked before the editor acts: dropping a changed draft, or replacing it by the file's text. */
type Asking = "discard" | "reload";

/** What the editor does around the draft: keep it (each change), drop it, leave the editor for the page. */
export type Keep = {
	readonly keep: (file: string, draft: KeptDraft) => void;
	readonly drop: (file: string) => void;
	/** Leaves the editor for the note's page, in place of the editor's entry. */
	readonly leave: () => void;
};

/** The editor of `file`: its kept draft resumed, else the file's text from the core. */
export function Editor({
	file,
	edit,
	read,
	target,
	kept,
	keep,
}: {
	readonly file: string;
	readonly edit: Edit | undefined;
	readonly read: Read | undefined;
	readonly target: ArticleTarget;
	/** The draft kept for the note, if any. */
	readonly kept: KeptDraft | undefined;
	readonly keep: Keep;
}) {
	const { t } = useMessages(messages);
	const { overlap } = useAction(edit);
	const draft = useDraft(edit, kept === undefined ? file : undefined);
	const [standing, setStanding] = useState<Standing>({ kind: "editing", notice: undefined });
	const [pane, setPane] = useState<"source" | "preview">("source");
	const [layout, setLayout] = useState<"split" | "preview">("split");
	const [line, setLine] = useState(1);
	const [changedElsewhere, setChangedElsewhere] = useState(false);
	const [asking, setAsking] = useState<Asking | undefined>(undefined);
	// The window is the whole screen on a phone: 80% of a small viewport is no gain over the page.
	const narrow = useNarrowViewport();
	const area = useRef<HTMLTextAreaElement>(null);
	const { keep: write, drop, leave } = keep;
	// Back on the source pane (the switch below the split's width), the field takes the focus again.
	useEffect(() => {
		if (pane === "source") area.current?.focus();
	}, [pane]);
	// A draft not kept begins with the file's text, kept once the core answered it.
	useEffect(() => {
		if (draft.kind === "ready")
			write(file, { text: draft.value.text, base: draft.value.text, tag: draft.value.tag, crlf: draft.value.crlf });
	}, [draft, file, write]);
	useEvents(read?.changed, () => setChangedElsewhere(true));
	const change = (text: string) => {
		if (kept === undefined) return;
		write(file, { ...kept, text });
		if (standing.kind === "refused") setStanding({ kind: "editing", notice: undefined });
	};
	const unchanged = kept === undefined || kept.text === kept.base;
	// Save: nothing asked while the text is the file's; `save` otherwise, the editor left for the saved page on success.
	const save = async () => {
		if (kept === undefined || edit === undefined || asking !== undefined || standing.kind === "saving") return;
		if (unchanged) {
			drop(file);
			leave();
			return;
		}
		setStanding({ kind: "saving" });
		const result = await overlap((ctx) => edit.save({ file, tag: kept.tag, text: kept.text }, ctx));
		if (result.kind === "done") {
			drop(file);
			leave();
		} else if (result.kind === "failed") setStanding({ kind: "refused", error: result.error, notice: undefined });
		else setStanding({ kind: "editing", notice: undefined });
	};
	const cancel = () => {
		if (asking !== undefined) return;
		if (unchanged) {
			drop(file);
			leave();
		} else {
			// After the key's dispatch: a modal opened during the Escape's own dispatch would be closed by it (it listens
			// for Escape on the document once mounted).
			window.setTimeout(() => setAsking("discard"), 0);
		}
	};
	const copy = async () => {
		await navigator.clipboard.writeText(kept?.text ?? "");
		// The ways out stay: a copied draft is still to be reconciled or reloaded.
		setStanding((now) =>
			now.kind === "refused" ? { ...now, notice: "copied" } : { kind: "editing", notice: "copied" },
		);
	};
	const reload = async () => {
		if (edit === undefined) return;
		const fresh = await overlap((ctx) => edit.draft({ file }, ctx));
		if (fresh.kind !== "done") return;
		write(file, {
			text: fresh.value.text,
			base: fresh.value.text,
			tag: fresh.value.tag,
			crlf: fresh.value.crlf,
		});
		setChangedElsewhere(false);
		setStanding({ kind: "editing", notice: undefined });
	};
	// Ctrl+S / Cmd+S in the window; Escape is the modal's, and its closing requests all come through `cancel`.
	const onKeyDown = (event: KeyboardEvent) => {
		if (asking !== undefined) return;
		if ((event.ctrlKey || event.metaKey) && event.key === "s") {
			event.preventDefault();
			void save();
		}
	};
	if (edit === undefined) return <NotAvailable />;
	return (
		<Modal.Root
			modal
			onOpenChange={(open) => {
				if (!open) cancel();
			}}
			open
		>
			<Modal.Portal>
				<Modal.Backdrop variant="blur" />
				<Modal.Viewport className={narrow ? styles.viewportNarrow : styles.viewport}>
					<Modal.Popup
						aria-label={file}
						className={styles.modal}
						data-jreb-editor=""
						data-narrow-pane={pane}
						data-wide-layout={layout}
						onKeyDown={onKeyDown}
					>
						<div className={styles.toolbar}>
							<Modal.Title className={styles.title}>{file}</Modal.Title>
							<Button
								data-jreb-save=""
								disabled={unchanged || standing.kind === "saving"}
								hierarchy="primary"
								onClick={() => void save()}
							>
								{t("save")}
							</Button>
							<Button data-jreb-cancel="" hierarchy="secondary" onClick={cancel}>
								{t("cancel")}
							</Button>
							<div className={styles.wideToggle}>
								<SegmentedControl.Root
									aria-label={t("layout")}
									density="compact"
									onValueChange={([next]) => {
										if (next === "split" || next === "preview") setLayout(next);
									}}
									value={[layout]}
								>
									<SegmentedControl.Item data-jreb-layout="split" value="split">
										{t("split")}
									</SegmentedControl.Item>
									<SegmentedControl.Item data-jreb-layout="preview" value="preview">
										{t("previewOnly")}
									</SegmentedControl.Item>
								</SegmentedControl.Root>
							</div>
							<div className={styles.narrowSwitch}>
								<SegmentedControl.Root
									aria-label={t("pane")}
									density="compact"
									onValueChange={([next]) => {
										if (next === "source" || next === "preview") setPane(next);
									}}
									value={[pane]}
								>
									<SegmentedControl.Item data-jreb-pane="source" value="source">
										{t("source")}
									</SegmentedControl.Item>
									<SegmentedControl.Item data-jreb-pane="preview" value="preview">
										{t("preview")}
									</SegmentedControl.Item>
								</SegmentedControl.Root>
							</div>
							<StandingLine
								changedElsewhere={changedElsewhere}
								crlf={kept?.crlf ?? false}
								standing={standing}
								unchanged={unchanged}
							/>
							<IconButton aria-label={t("cancel")} data-jreb-close="" hierarchy="tertiary" onClick={cancel}>
								<CloseIcon />
							</IconButton>
						</div>
						{standing.kind === "refused" ? (
							<div className={styles.refusal} data-jreb-refusal="">
								<ErrorLine text={standing.error} />
								<div className={styles.ways}>
									<Button data-jreb-copy="" hierarchy="secondary" onClick={() => void copy()}>
										{t("copyDraft")}
									</Button>
									<Button data-jreb-reload="" hierarchy="secondary" onClick={() => setAsking("reload")}>
										{t("reloadDisk")}
									</Button>
									<Button
										data-jreb-keep-editing=""
										hierarchy="tertiary"
										onClick={() => setStanding({ kind: "editing", notice: undefined })}
									>
										{t("keepEditing")}
									</Button>
								</div>
							</div>
						) : null}
						<div className={styles.panes}>
							<div className={styles.source}>
								{kept === undefined ? (
									draft.kind === "failed" ? (
										<div className={styles.failed}>
											<ErrorLine text={draft.error} />
											<Button data-jreb-back="" hierarchy="secondary" onClick={leave}>
												{t("back")}
											</Button>
										</div>
									) : (
										<p className={styles.standing} data-jreb-draft-loading="">
											{t("loading")}
										</p>
									)
								) : (
									<SourcePane
										area={area}
										label={t("source")}
										onChange={change}
										onPlace={setLine}
										text={kept.text}
									/>
								)}
							</div>
							<div className={styles.preview}>
								{kept === undefined ? null : (
									<Preview edit={edit} file={file} line={line} read={read} target={target} text={kept.text} />
								)}
							</div>
						</div>
						{asking === undefined ? null : (
							<Question
								act={asking === "discard" ? t("discard") : t("reload")}
								cancel={t("keepEditing")}
								data={{ "data-jreb-asking": asking }}
								onAct={() => {
									if (asking === "discard") {
										drop(file);
										leave();
									} else void reload();
								}}
								onClose={() => setAsking(undefined)}
								text={asking === "discard" ? t("discardText", file) : t("reloadText")}
								title={asking === "discard" ? t("discardTitle") : t("reloadTitle")}
							/>
						)}
					</Modal.Popup>
				</Modal.Viewport>
			</Modal.Portal>
		</Modal.Root>
	);
}

/** The toolbar's line: how the editor stands, the file's line endings, and whether the library changed meanwhile. */
function StandingLine({
	standing,
	unchanged,
	crlf,
	changedElsewhere,
}: {
	readonly standing: Standing;
	readonly unchanged: boolean;
	readonly crlf: boolean;
	readonly changedElsewhere: boolean;
}) {
	const { t } = useMessages(messages);
	const words = standing.kind === "saving" ? t("saving") : standing.notice === "copied" ? t("copied") : t("editing");
	return (
		<p
			className={styles.standing}
			data-jreb-edit-state={standing.kind}
			data-jreb-unchanged={unchanged ? "" : undefined}
		>
			{words}
			{crlf ? ` ${t("crlfKept")}` : ""}
			{changedElsewhere ? ` ${t("libraryChanged")}` : ""}
		</p>
	);
}
