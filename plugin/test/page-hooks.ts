// The page tests' imports of the API in the test process, from the copy they run in (`page.ts`): resolved as from the
// plugin's own folder, where its install is. The copy has no `node_modules` (a server would refuse to build it with
// one), so a module of the copy's that Node loads directly (a `.node.ts` module, the test file itself) would find
// neither the API nor its own imports' packages without this. The page's bundle and the server's build resolve theirs
// their own way and never come here. Loaded by the launcher with `--import`.
import { registerHooks } from "node:module";

/** The copy's folder, as the launcher hands it over. */
const copy = process.env.JREB_PAGE_COPY;

/** The plugin's own folder, this file's: where its install is. */
const plugin = new URL("../", import.meta.url).href;

registerHooks({
	resolve(specifier, context, nextResolve) {
		if (
			copy !== undefined &&
			specifier.startsWith("@earendil-works/") &&
			context.parentURL?.startsWith(`file://${copy}/`) === true
		) {
			return nextResolve(specifier, { ...context, parentURL: plugin });
		}
		return nextResolve(specifier, context);
	},
});
