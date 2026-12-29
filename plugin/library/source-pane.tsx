// The editor's source pane (`SourcePane`): Elanor's `TextArea` in the code typeface, the draft's text as it is kept (LF: a
// pasted CRLF is taken as LF before it reaches the draft or the core), a tab written for Tab, focused as it shows. It tells the editor where the
// person is: the caret's line when the caret moves, the first visible line when it scrolls, so the preview follows. Other
// keys bubble to the editor (Ctrl+S, Esc).

import { TextArea } from "@earendil-works/elanor-react";
import { type KeyboardEvent, type RefObject, useCallback } from "react";

/** `text` with every line ending as LF (a paste from a CRLF file). */
export function toLf(text: string): string {
	return text.replace(/\r\n?/g, "\n");
}

/** The 1-based line `index` (a code unit offset) is on. */
export function lineOf(text: string, index: number): number {
	let line = 1;
	for (let at = 0; at < index && at < text.length; at++) if (text[at] === "\n") line++;
	return line;
}

/** The source pane: the draft's `text`, changed through `onChange`; `onPlace` told the line to show (see the file's head). */
export function SourcePane({
	text,
	label,
	area,
	onChange,
	onPlace,
}: {
	readonly text: string;
	readonly label: string;
	readonly area: RefObject<HTMLTextAreaElement | null>;
	readonly onChange: (text: string) => void;
	readonly onPlace: (line: number) => void;
}) {
	const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
		if (event.key !== "Tab") return;
		// A tab where the caret is, the caret after it.
		event.preventDefault();
		const element = event.currentTarget;
		const { selectionStart, selectionEnd } = element;
		const next = `${text.slice(0, selectionStart)}\t${text.slice(selectionEnd)}`;
		onChange(next);
		requestAnimationFrame(() => element.setSelectionRange(selectionStart + 1, selectionStart + 1));
	};
	// The caret's line: on a move of the caret (selection, click, key).
	const caret = useCallback(() => {
		const element = area.current;
		if (element !== null) onPlace(lineOf(text, element.selectionStart));
	}, [area, onPlace, text]);
	const onScroll = () => {
		const element = area.current;
		if (element === null) return;
		const lineHeight = Number.parseFloat(getComputedStyle(element).lineHeight) || 20;
		onPlace(Math.max(1, Math.floor(element.scrollTop / lineHeight) + 1));
	};
	return (
		<TextArea
			aria-label={label}
			autoFocus
			data-jreb-source=""
			onChange={(event) => onChange(toLf(event.target.value))}
			onClick={caret}
			onKeyDown={onKeyDown}
			onKeyUp={caret}
			onScroll={onScroll}
			onSelect={caret}
			monospace
			ref={area}
			spellCheck={false}
			value={text}
		/>
	);
}
