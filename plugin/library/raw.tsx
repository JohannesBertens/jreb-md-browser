// A note's source (`RawView`): the page's text as it is on disk, kept lines scrolling across when long, in the code typeface,
// two columns to a tab; Select all takes it (`data-selectable`). A load still out says so; a refusal its words.

import { ErrorLine, useMessages } from "@earendil-works/pi-roam/v1/web";
import { messages } from "../messages.ts";
import type { Load, PageAnswer } from "./answers.ts";
import styles from "./library.module.css";

/** The source of the page `load` stands for. */
export function RawView({ page }: { readonly page: Load<PageAnswer> }) {
	const { t } = useMessages(messages);
	if (page.kind === "failed") return <ErrorLine text={page.error} />;
	if (page.kind === "loading") return <p className={`${styles.raw} ${styles.faded}`}>{t("loading")}</p>;
	return (
		<pre className={styles.raw} data-jreb-raw="" data-selectable="" tabIndex={-1}>
			{page.value.source}
		</pre>
	);
}
