// The plugin's catalog: every language has every text (the key set is one), so a text is never missing in a language.
// Pi Roam's own `checkCatalog` is the built-ins' helper; a plugin in its own repository checks its catalog itself.
import assert from "node:assert/strict";
import { it } from "node:test";
import { messages } from "../messages.ts";

it("has every text in every language", () => {
	const locales = messages.translations.map(
		(translation) => [translation.locale, Object.keys(translation.messages).sort()] as const,
	);
	assert.deepEqual(
		locales.map(([locale]) => locale),
		["en", "de"],
	);
	const english = locales[0][1];
	for (const [locale, keys] of locales) assert.deepEqual(keys, english, `${locale} has the English texts' keys`);
	for (const { locale, messages: texts } of messages.translations) {
		for (const [key, text] of Object.entries(texts)) {
			assert.ok(typeof text === "string" || typeof text === "function", `${locale}.${key} is a text`);
		}
	}
});
