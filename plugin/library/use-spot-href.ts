// The address of a spot of the view (`useSpotHref`): a link's `href` to the thing's own piece, keeping the app that draws
// it (a pane of the coding app) or naming the view when none does. One function while the links, the drawing app and the
// target stay, so a memoized child given it renders again only then.

import { useLinks } from "@earendil-works/pi-roam/v1/web";
import { useDrawingApp } from "@earendil-works/pi-roam/v1/web/kit";
import { useCallback } from "react";
import { type LibrarySpot, LibraryView } from "../contract.ts";
import { LibraryRoute } from "./library-route.ts";
import type { ArticleTarget } from "./render-node.ts";

/** How a link to a spot of `target` is written: the arrival address with the piece. */
export type SpotHref = (spot: LibrarySpot) => string;

/** The `href` of a link to a spot of the library `target` names, as the page's own link rule writes it. */
export function useSpotHref(target: ArticleTarget): SpotHref {
	const links = useLinks();
	const app = useDrawingApp();
	return useCallback(
		(spot: LibrarySpot) => {
			const piece = LibraryRoute.format(spot);
			return links.href(
				target,
				app === undefined ? { kind: "view", view: LibraryView, piece } : { kind: "piece", piece },
			);
		},
		[links, app, target],
	);
}
