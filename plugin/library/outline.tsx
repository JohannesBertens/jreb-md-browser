// The contents (`Outline`): a note's headings as the core outlined them (`page.outline`: an id, text, level and byte), one
// line each, nested by level, the heading in view marked; a press scrolls the article to the heading (`onPick`). Drawn in a
// popover or a sheet by `PickerShell` from the header's Contents button. A note without headings says so.

import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { messages } from "../messages.ts";
import type { PageAnswer } from "./answers.ts";
import styles from "./article.module.css";

/** A heading of the outline. */
export type OutlineHeading = PageAnswer["outline"][number];

/** The contents of `outline`, `current` the heading in view, `onPick` scrolling to one. */
export function Outline({
	outline,
	current,
	onPick,
}: {
	readonly outline: readonly OutlineHeading[];
	readonly current: string | undefined;
	readonly onPick: (id: string) => void;
}) {
	const { t } = useMessages(messages);
	if (outline.length === 0) return <p className={styles.outlineEmpty}>{t("noOutline")}</p>;
	return (
		<ol className={styles.outline} data-jreb-outline-list="">
			{outline.map((heading) => (
				<li className={styles.outlineItem} data-level={heading.level} key={heading.id}>
					<button
						aria-current={current === heading.id ? "true" : undefined}
						className={styles.outlineButton}
						data-jreb-outline={heading.id}
						onClick={() => onPick(heading.id)}
						type="button"
					>
						{heading.text}
					</button>
				</li>
			))}
		</ol>
	);
}
