// The drafts a person keeps while editing a library's notes (`Drafts`): a page slot per library (its thing), kept for the
// page's life across plugin reloads and in the browser's storage per person and device (the kit's "a draft" record: the
// last a full storage gives up), so a draft survives a move away from the editor, a reload or an apply. Nothing of it
// reaches a note until Save; the editor (`editor.tsx`) writes it at each change and the view offers it back (`library-screen.tsx`).
// Data only: the page slot's value.

import { bool, map, obj, type Static, str } from "@earendil-works/pi-roam/v1";
import { plugin } from "@earendil-works/pi-roam/v1/web";

/** The plugin's names on the page. */
const explorerWeb = plugin("md-explorer");

/** A note's draft as the editor keeps it: the text being edited (LF), the file's text when the draft began (`base`, the
 * core's draft), the tag a save hands back, and whether the file uses CRLF (the core writes the saved text back so). */
export const KeptDraft = obj({ text: str(), base: str(), tag: str(), crlf: bool() });
export type KeptDraft = Static<typeof KeptDraft>;

/** Every draft kept for a library, by the note's path. */
export const Drafts = explorerWeb.pageSlot<Record<string, KeptDraft>>("drafts", {
	initial: {},
	stored: { version: 1, schema: map(KeptDraft), evict: "last" },
});
