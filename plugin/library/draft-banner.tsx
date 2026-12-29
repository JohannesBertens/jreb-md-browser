// The kept drafts a person can return to (`DraftBanner`): while reading, a line under the title row for each draft kept for
// the library ("Unsaved draft of <note>") with Resume (the editor at the note) and Discard (asked first). A move away from
// the editor keeps the draft (`drafts.ts`); this is where the view says so.

import { Button, Text } from "@earendil-works/elanor-react";
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import { messages } from "../messages.ts";
import type { KeptDraft } from "./drafts.ts";
import styles from "./library.module.css";
import { Question } from "./question.tsx";

/** Every kept draft, each with its way back and its way out. */
export function DraftBanner({
	drafts,
	onResume,
	onDiscard,
}: {
	readonly drafts: Readonly<Record<string, KeptDraft>>;
	readonly onResume: (file: string) => void;
	readonly onDiscard: (file: string) => void;
}) {
	const { t } = useMessages(messages);
	const [discarding, setDiscarding] = useState<string | undefined>(undefined);
	const files = Object.keys(drafts);
	if (files.length === 0) return null;
	return (
		<div className={styles.drafts} data-jreb-drafts="">
			{files.map((file) => (
				<div className={styles.draft} data-jreb-draft={file} key={file}>
					<Text className={styles.draftText}>{t("draftKept", file)}</Text>
					<Button data-jreb-resume="" density="compact" hierarchy="secondary" onClick={() => onResume(file)}>
						{t("resume")}
					</Button>
					<Button data-jreb-discard="" density="compact" hierarchy="tertiary" onClick={() => setDiscarding(file)}>
						{t("discard")}
					</Button>
				</div>
			))}
			{discarding === undefined ? null : (
				<Question
					act={t("discard")}
					cancel={t("keepEditing")}
					data={{ "data-jreb-asking": "discard-kept" }}
					onAct={() => onDiscard(discarding)}
					onClose={() => setDiscarding(undefined)}
					text={t("discardText", discarding)}
					title={t("discardTitle")}
				/>
			)}
		</div>
	);
}
