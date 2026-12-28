// The plugin's own names its facets share: a note's text by UTF-8 byte offsets, the offsets the core's spans are in
// (the page draws UTF-16). Not the plugin's API (contract.ts is), so no other plugin imports it.

const ENCODER = new TextEncoder();
const DECODER = new TextDecoder();

/**
 * A note's text with its UTF-8 bytes. The core's spans (`start`, `end`, a node's `span`, `definitions`) count bytes of
 * the file; a page's strings count UTF-16 code units. One `NoteText` maps between the two for one text.
 */
export class NoteText {
	readonly source: string;
	readonly bytes: Uint8Array;
	/** `byteOfChar[i]`: the byte where the code unit `i` starts, built at the first ask. */
	#byteOfChar: Int32Array | undefined;

	constructor(source: string) {
		this.source = source;
		this.bytes = ENCODER.encode(source);
	}

	/** The text from byte `start` to byte `end` (a span the core answered): the bytes decoded as UTF-8. */
	slice(start: number, end: number): string {
		return DECODER.decode(this.bytes.subarray(start, end));
	}

	/**
	 * The code unit where the character starting at or before byte `byte` begins: a span's start, rounded down to a
	 * character when the byte is inside one. The text's length past its end.
	 */
	charAt(byte: number): number {
		const offsets = this.byteOfChar();
		// The last `i` whose byte is at most `byte`.
		let low = 0;
		let high = offsets.length - 1;
		while (low < high) {
			const mid = Math.ceil((low + high) / 2);
			if (offsets[mid] <= byte) low = mid;
			else high = mid - 1;
		}
		return low;
	}

	/** The byte where code unit `at` starts (the text's end past its last unit). */
	byteAt(at: number): number {
		const offsets = this.byteOfChar();
		return at < offsets.length ? offsets[at] : this.bytes.length;
	}

	/** The offsets of every code unit, in bytes: a unit of a surrogate pair starts where the pair does. */
	byteOfChar(): Int32Array {
		if (this.#byteOfChar === undefined) {
			const offsets = new Int32Array(this.source.length + 1);
			let byte = 0;
			let unit = 0;
			while (unit < this.source.length) {
				const point = this.source.codePointAt(unit);
				if (point === undefined) break;
				offsets[unit] = byte;
				const units = point > 0xffff ? 2 : 1;
				if (units === 2) offsets[unit + 1] = byte;
				byte += point < 0x80 ? 1 : point < 0x800 ? 2 : point < 0x10000 ? 3 : 4;
				unit += units;
			}
			offsets[this.source.length] = byte;
			this.#byteOfChar = offsets;
		}
		return this.#byteOfChar;
	}
}

/** The text from byte `start` to byte `end` of `source` (a span the core answered). */
export function sliceBytes(source: string, start: number, end: number): string {
	return new NoteText(source).slice(start, end);
}

/** The length of `text` in UTF-8 bytes. */
export function byteLength(text: string): number {
	return ENCODER.encode(text).length;
}
