// A library spot as the view's address piece: `LibrarySpot` (contract.ts) written as segments for the view's route,
// and read back. The view's route (C5, the plan's §4) is `["~", ...file]` then `["h", heading]` or
// `["hit", revision, start, end]`; the graph and raw views are the view's own (`~graph`, `~raw`) and not a tool's
// spot. A library's `file` is the core's key: a relative POSIX path below the folder, so its names are one segment
// each (`%` and `\` escaped as the base's `pathSegments` escapes them). Not a typed machine path: never `split("/")`
// on one of those.

/** A spot to show a page at, as `open` answers it (`worker.ts`'s `spot`). */
export type PageSpot = {
	readonly kind: "page";
	readonly file: string;
	readonly heading?: string | undefined;
	readonly hit?: { readonly revision: number; readonly start: number; readonly end: number } | undefined;
};

/** The segments of `spot`: the file's names after `~`, then a heading's or a hit's marker. */
export function spotSegments(spot: PageSpot): readonly string[] {
	const file = ["~", ...spot.file.split("/").map(segmentOf)];
	if (spot.heading !== undefined) return [...file, "h", spot.heading];
	if (spot.hit !== undefined) {
		return [...file, "hit", String(spot.hit.revision), String(spot.hit.start), String(spot.hit.end)];
	}
	return file;
}

/** A name as an address's segment: `%` as `%25`, `\` as `%5C` (the base's own escape, `pathSegments`). */
function segmentOf(name: string): string {
	return name.replaceAll("%", "%25").replaceAll("\\", "%5C");
}
