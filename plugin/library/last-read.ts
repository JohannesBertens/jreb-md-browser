// A bookmark per library, kept in this person's browser. An explicit address always wins. On a bare arrival,
// replace the entry with its resolved address so Back never consults a newer bookmark for that same entry.

import { nullable, obj, type Static, str, type ThingId } from "@earendil-works/pi-roam/v1";
import { plugin, slotOf, useHost, useScreenId, type ViewRoute } from "@earendil-works/pi-roam/v1/web";
import { usePaneShown } from "@earendil-works/pi-roam/v1/web/layout";
import { useCallback, useLayoutEffect, useMemo, useState, useSyncExternalStore } from "react";
import type { LibrarySpot } from "../contract.ts";
import { type Read, useFiles, usePage } from "./answers.ts";
import { type PageAt, pageSpot } from "./library-route.ts";

const web = plugin("md-explorer");
const Bookmark = nullable(obj({ file: str(), heading: nullable(str()) }));
const LastRead = web.pageSlot<Static<typeof Bookmark>>("last-read", {
	initial: null,
	stored: { version: 1, schema: Bookmark },
});
// Back to a note when the host doesn't restore its scroller. Only for this page's life, not browser storage.
const EntryHeading = web.pageSlot<string | null | undefined>("entry-heading", { initial: undefined });

export function useReading(
	thing: ThingId,
	route: ViewRoute<LibrarySpot>,
	read: Read | undefined,
	initial: string | null,
	revision: number,
	q: string,
) {
	const { value: spot, replace } = route;
	const host = useHost();
	const shown = usePaneShown();
	const screen = useScreenId();
	const last = slotOf(host, LastRead, thing);
	const ready = useSyncExternalStore(last.subscribe, last.ready);
	const bare = spot.kind === "page" && spot.file === undefined;
	const saved = bare && ready ? last.read() : null;
	const files = useFiles(read, q, revision);
	// Only a complete listing proves a note has gone. A failed page request alone could be a connection failure.
	const missing =
		saved &&
		!q &&
		files.kind === "ready" &&
		!files.value.truncated &&
		!files.value.results.some(({ file }) => file === saved.file);
	const resume = missing ? null : saved;
	const file = bare ? (ready ? (resume?.file ?? initial ?? undefined) : undefined) : spot.file;
	const page = usePage(read, spot.kind === "graph" || spot.kind === "edit" ? undefined : file, revision);
	const heading = resume?.heading;
	const restore =
		heading && page.kind === "ready" && page.value.outline.some(({ id }) => id === heading) ? heading : undefined;
	const loaded = page.kind === "ready";
	useLayoutEffect(() => {
		if (shown && bare && loaded && file !== undefined) {
			replace(pageSpot(file, restore === undefined ? undefined : { kind: "heading", id: restore }));
		}
	}, [shown, bare, loaded, file, restore, replace]);

	// Snapshot on arrival, not on each render: measuring a new heading must never pull the reader to it.
	const entry = slotOf(host, EntryHeading, JSON.stringify([thing, screen, file, spot.heading, spot.hit]));
	const back = useMemo(() => entry.read(), [entry]);
	const id = bare ? restore : back === undefined ? spot.heading : back;
	const at: PageAt | undefined =
		spot.hit && back === undefined ? { kind: "hit", ...spot.hit } : id ? { kind: "heading", id } : undefined;
	const [current, setCurrent] = useState<string>();
	const onCurrent = useCallback(
		(heading: string | undefined) => {
			setCurrent(heading);
			if (!shown || bare || !ready || file === undefined) return;
			if (entry.read() !== (heading ?? null)) entry.set(heading ?? null);
			const before = last.read();
			if (before?.file !== file || before.heading !== (heading ?? null))
				last.set({ file, heading: heading ?? null });
		},
		[shown, bare, ready, file, entry, last],
	);
	return { file, page, files, at, current, onCurrent, waiting: bare && !ready };
}
