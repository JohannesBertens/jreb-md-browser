// The search above the index (`SearchPanel`): the kit's search field (`SearchField`: each keystroke's words), and under it
// for words the notes whose path matches (the tree filters to them too) and the hits across the notes' text (`search`), each
// a row (`NoteLink`) to the note, a hit at its bytes; what was cut, unread or not yet read said below. Asked as the person
// types (`overlap`: the latest words' answer alone shows).

import { ErrorLine, SearchField, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useRef } from "react";
import { messages } from "../messages.ts";
import { type FilesAnswer, type Read, useSearch } from "./answers.ts";
import styles from "./library.module.css";
import { pageSpot } from "./library-route.ts";
import { NoteLink } from "./note-link.tsx";
import type { SpotHref } from "./use-spot-href.ts";

/** The search for `q`, changed through `onQ`; `focus` a number the header's Find raises to focus the field; `files` the notes whose path matches (the tree's load, shared). */
export function SearchPanel({
	read,
	q,
	onQ,
	focus,
	files,
	href,
}: {
	readonly read: Read | undefined;
	readonly q: string;
	readonly onQ: (q: string) => void;
	readonly focus: number;
	readonly files: FilesAnswer | undefined;
	readonly href: SpotHref;
}) {
	const { t } = useMessages(messages);
	const field = useRef<HTMLDivElement>(null);
	const hits = useSearch(read, q);
	useEffect(() => {
		if (focus > 0) field.current?.querySelector("input")?.focus();
	}, [focus]);
	const notes = files?.results ?? [];
	const found = hits.kind === "ready" ? hits.value.results : [];
	return (
		<div className={styles.search} data-jreb-search="" ref={field}>
			<SearchField
				clearLabel={t("clearSearch")}
				data={{ "data-jreb-search-field": "" }}
				onChange={onQ}
				placeholder={t("searchNotes")}
				value={q}
			/>
			{q === "" ? null : (
				<div className={styles.results} data-jreb-search-results="">
					{notes.length === 0 && found.length === 0 && hits.kind !== "loading" && files !== undefined ? (
						<p className={styles.indexNote} data-jreb-search-empty="">
							{t("noMatches")}
						</p>
					) : null}
					{notes.length === 0 ? null : (
						<ul className={styles.rows} data-jreb-file-rows="">
							{notes.map((note) => (
								<NoteLink file={note.file} href={href(pageSpot(note.file))} key={note.file} />
							))}
						</ul>
					)}
					{found.length === 0 ? null : (
						<>
							<p className={styles.rowsTitle}>{t("hits")}</p>
							<ul className={styles.rows} data-jreb-hit-rows="">
								{found.map((hit, at) => (
									// The place in the answer tells two hits apart that share a file and a start.
									<NoteLink
										excerpt={hit.excerpt}
										file={hit.file}
										href={href(
											pageSpot(hit.file, {
												kind: "hit",
												revision: hit.revision,
												start: hit.start,
												end: hit.end,
											}),
										)}
										key={`${at}:${hit.file}:${hit.start}`}
									/>
								))}
							</ul>
						</>
					)}
					{hits.kind === "ready" && hits.value.truncated ? (
						<p className={styles.indexNote}>{t("moreHits")}</p>
					) : null}
					{hits.kind === "ready" && hits.value.partial ? <p className={styles.indexNote}>{t("partial")}</p> : null}
					{hits.kind === "ready" && hits.value.skipped.length > 0 ? (
						<p className={styles.indexNote}>{t("skipped", hits.value.skipped.length)}</p>
					) : null}
					{hits.kind === "failed" ? <ErrorLine text={hits.error} /> : null}
				</div>
			)}
		</div>
	);
}
