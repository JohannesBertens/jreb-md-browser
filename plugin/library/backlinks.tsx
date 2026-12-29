// The backlinks after the article (`Backlinks`): the notes linking to the one shown, as `search { q: "", backlinks }` answers
// them, each a row (`NoteLink`) to the note at the hit's bytes. Shown once the page is (the section's place is there from
// the first draw, for the header's button to scroll to); the words of a refusal on the kit's error line.

import { Heading } from "@earendil-works/elanor-react";
import { ErrorLine, useMessages } from "@earendil-works/pi-roam/v1/web";
import { messages } from "../messages.ts";
import { type Read, useBacklinks } from "./answers.ts";
import styles from "./article.module.css";
import stylesLibrary from "./library.module.css";
import { pageSpot } from "./library-route.ts";
import { NoteLink } from "./note-link.tsx";
import type { SpotHref } from "./use-spot-href.ts";

/** The notes linking to `file`. */
export function Backlinks({
	read,
	file,
	href,
}: {
	readonly read: Read | undefined;
	readonly file: string;
	readonly href: SpotHref;
}) {
	const { t } = useMessages(messages);
	const links = useBacklinks(read, file);
	return (
		<section className={styles.backlinks} data-jreb-backlinks="">
			<Heading className={styles.backlinksTitle} level={2} size={4}>
				{t("linkedFrom")}
			</Heading>
			{links.kind === "ready" ? (
				links.value.results.length === 0 ? (
					<p className={styles.note} data-jreb-backlinks-empty="">
						{t("noBacklinks")}
					</p>
				) : (
					<ul className={stylesLibrary.rows} data-jreb-backlink-rows="">
						{links.value.results.map((hit, at) => (
							// The place in the answer tells two hits apart that share a file and a start.
							<NoteLink
								excerpt={hit.excerpt}
								file={hit.file}
								href={href(
									pageSpot(hit.file, { kind: "hit", revision: hit.revision, start: hit.start, end: hit.end }),
								)}
								key={`${at}:${hit.file}:${hit.start}`}
							/>
						))}
					</ul>
				)
			) : links.kind === "failed" ? (
				<ErrorLine text={links.error} />
			) : null}
		</section>
	);
}
