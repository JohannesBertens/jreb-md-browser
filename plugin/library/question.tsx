// A question before the editor acts (`Question`), in Elanor's `Modal`: dropping a changed draft, replacing it by the file's
// text. Rendered while it is asked (the editor's state), a modal scope of its own: Escape, a press outside or Cancel end it
// without the act (`onClose`), the act's button runs `onAct`. The draft stays in sight under it.

import { Button, Modal } from "@earendil-works/elanor-react";
import type { ReactNode } from "react";
import styles from "./edit.module.css";

/** The question: its title, its text, the act's words and what it does, the words of the way out. */
export function Question({
	title,
	text,
	act,
	cancel,
	onAct,
	onClose,
	data,
}: {
	readonly title: string;
	readonly text: ReactNode;
	readonly act: string;
	readonly cancel: string;
	readonly onAct: () => void | Promise<void>;
	readonly onClose: () => void;
	readonly data?: Readonly<Record<`data-${string}`, string>>;
}) {
	return (
		<Modal.Root
			modal
			onOpenChange={(open) => {
				if (!open) onClose();
			}}
			open
		>
			<Modal.Portal>
				<Modal.Backdrop variant="blur" />
				<Modal.Viewport>
					<Modal.Popup className={styles.question} data-jreb-question="" {...data}>
						<Modal.Title className={styles.questionTitle}>{title}</Modal.Title>
						<Modal.Description className={styles.questionText}>{text}</Modal.Description>
						<div className={styles.buttons}>
							<Button data-jreb-question-cancel="" hierarchy="secondary" onClick={onClose}>
								{cancel}
							</Button>
							<Button data-jreb-question-go="" semantic="negative" onClick={() => void onAct()}>
								{act}
							</Button>
						</div>
					</Modal.Popup>
				</Modal.Viewport>
			</Modal.Portal>
		</Modal.Root>
	);
}
