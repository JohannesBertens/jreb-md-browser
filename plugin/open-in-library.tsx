// "Open in library": a card's row for a page of a library, with Open going to the library's view at a spot. The library
// is located as the transcript's `ThingItem` locates a thing: where it lives (`ThingPlace`, then `Locate` there), else
// from the session; a reader not let in on it sees "Not available" and no Open, and a hidden row never counts. The move
// is the link's by ids: the thing's target with the view and its piece (`library-spot.ts`), so it goes through the
// nearest view host (the session's area) as any link of the page's.

import { FileCard, IconButton, Tooltip } from "@earendil-works/elanor-react";
import { type ManagedRow, type ThingId, ThingPlace, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import {
	ErrorLine,
	locatedThing,
	NotAvailable,
	OpenInFullIcon,
	useHeld,
	useKindIcon,
	useLinks,
	useLocate,
	useMessages,
	useNames,
} from "@earendil-works/pi-roam/v1/web";
import { LibraryKind, LibraryView } from "./contract.ts";
import { type PageSpot, spotSegments } from "./library-spot.ts";
import { messages } from "./messages.ts";

/** What the opener reads of the library's place: where it lives. */
const PLACE = ["workspace"] as const;

/** A library to open a page of, and where the reader is (the transcript's session). */
export type LibraryAt = {
	readonly session: WorkspaceId;
	readonly library: ThingId;
};

/** A thing as a link's target names it. */
type At = { readonly workspace: WorkspaceId; readonly thing: ThingId };

/** The library, located as the reader: where to move from for its view; or why not. */
export type Located =
	| { readonly kind: "loading" }
	| { readonly kind: "unavailable" }
	| { readonly kind: "failed"; readonly error: string }
	| { readonly kind: "ready"; readonly at: At };

/** Locates `at`'s library as the reader: its home's usable row, else the session's (as `ThingItem` does). */
export function useLocated(at: LibraryAt): Located {
	const place = useHeld(ThingPlace, { thing: at.library }, PLACE);
	// The frame that denies carries no place (`""`): never asked as one.
	const home = place.kind === "ready" && place.held.data.workspace !== "" ? place.held.data.workspace : undefined;
	const fromHome = useLocate(home === undefined ? undefined : { kind: "thing", workspace: home, thing: at.library });
	const refused =
		place.kind === "unavailable" ||
		(place.kind === "ready" &&
			(home === undefined ||
				(fromHome.kind !== "loading" && fromHome.kind !== "failed" && !usable(locatedThing(fromHome)))));
	const fromSession = useLocate(refused ? { kind: "thing", workspace: at.session, thing: at.library } : undefined);
	// In this order, as the transcript's item locates: a `Locate` asked nothing stays loading, so each is read only
	// once the step before it settled without a usable row.
	if (place.kind === "loading") return LOADING;
	if (place.kind === "failed") return place;
	if (home !== undefined) {
		if (fromHome.kind === "loading") return LOADING;
		if (fromHome.kind === "failed") return fromHome;
		if (usable(locatedThing(fromHome))) return { kind: "ready", at: { workspace: home, thing: at.library } };
	}
	if (fromSession.kind === "loading") return LOADING;
	if (fromSession.kind === "failed") return fromSession;
	return usable(locatedThing(fromSession))
		? { kind: "ready", at: { workspace: at.session, thing: at.library } }
		: UNAVAILABLE;
}

const LOADING: Located = { kind: "loading" };

const UNAVAILABLE: Located = { kind: "unavailable" };

/** Whether `row` lets the reader open the library where it was located: let in there, and not hidden there. */
function usable(row: ManagedRow | undefined): row is ManagedRow {
	return row?.letIn === true && !row.hidden;
}

/**
 * A card's row for a page of the library at `spot`: the library's icon and name (its press opens the view there) and
 * Open in library, saying `line` under the name. `mark` tells the tests' `data-jreb-open` apart. "Not available" for
 * a reader not let in on the library; nothing while it is located.
 */
export function OpenInLibrary({
	at,
	spot,
	line,
	mark,
}: {
	readonly at: LibraryAt;
	readonly spot: PageSpot;
	/** The card's second line: the file, with its heading. */
	readonly line: string;
	/** What the call opened, for the tests: the tool's verb. */
	readonly mark: "open" | "backlinks" | "graph";
}) {
	const { t } = useMessages(messages);
	const title = useNames().thing(LibraryKind.name, undefined);
	const Icon = useKindIcon()(LibraryKind.name);
	const links = useLinks();
	const seen = useLocated(at);
	if (seen.kind === "unavailable") return <NotAvailable />;
	if (seen.kind === "failed") return <ErrorLine text={seen.error} />;
	if (seen.kind === "loading") return null;
	const target = { kind: "thing", ...seen.at } as const;
	const to = { kind: "view", view: LibraryView, piece: spotSegments(spot) } as const;
	// The title is a link (the page's listener follows a plain press, and Ctrl and Cmd clicks stay the browser's); the
	// button is a move through the nearest view host.
	const href = links.href(target, to);
	return (
		<FileCard.Root data-jreb-open={mark} data-jreb-file={spot.file}>
			<FileCard.Icon>
				<Icon />
			</FileCard.Icon>
			{/* biome-ignore lint/a11y/useAnchorContent: Elanor's FileCard.Title renders the card's name inside it. */}
			<FileCard.Title render={<a href={href} />}>{title}</FileCard.Title>
			<FileCard.Description data-jreb-line="">{line}</FileCard.Description>
			<FileCard.Actions>
				<Tooltip.Root>
					<Tooltip.Trigger
						render={
							<IconButton
								aria-label={t("openInLibrary")}
								data-jreb-open-button=""
								hierarchy="tertiary"
								onClick={() => links.open(target, to)}
							>
								<OpenInFullIcon />
							</IconButton>
						}
					/>
					<Tooltip.Portal>
						<Tooltip.Positioner>
							<Tooltip.Popup>{t("openInLibrary")}</Tooltip.Popup>
						</Tooltip.Positioner>
					</Tooltip.Portal>
				</Tooltip.Root>
			</FileCard.Actions>
		</FileCard.Root>
	);
}

/** The line of a page at a spot: the file, then its heading's anchor. */
export function spotLine(spot: PageSpot): string {
	return spot.heading === undefined ? spot.file : `${spot.file} › ${spot.heading}`;
}

export type { PageSpot };
