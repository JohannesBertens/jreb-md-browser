// A note as a row that links to it (`NoteLink`): the note's path, its folder in the small type and its name after, under
// it an excerpt (a search hit's words, a backlink's line) in the small type. What the search results, the backlinks and the
// graph's list show a note as.

import { Link } from "@earendil-works/elanor-react";
import { lastName, lastSeparator } from "@earendil-works/pi-roam/v1";
import styles from "./library.module.css";

/** The note `file` linking to `href`, its excerpt under it when given; `data` the row's test hooks. */
export function NoteLink({
	file,
	href,
	excerpt,
	...data
}: {
	readonly file: string;
	readonly href: string;
	readonly excerpt?: string | undefined;
	readonly "data-jreb-row"?: string;
}) {
	// The core names a note below the library's folder by `/`; its folder is what lies before its last name.
	const separator = lastSeparator(file, "/");
	const folder = separator < 0 ? "" : file.slice(0, separator + 1);
	return (
		<li className={styles.row}>
			<Link className={styles.rowPath} data-jreb-note={file} href={href} {...data}>
				{folder === "" ? null : <span data-jreb-row-folder="">{folder}</span>}
				{lastName(file)}
			</Link>
			{excerpt === undefined ? null : <p className={styles.rowExcerpt}>{excerpt}</p>}
		</li>
	);
}
