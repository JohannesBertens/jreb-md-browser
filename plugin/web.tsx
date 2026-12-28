// The library on the page: the kind's title and icon, its one view (the reading view of `library/`: the index, the article,
// the graph and the source, at its piece of the address), its make form (a folder on a machine, the place's own offered
// first), its things as `@` mentions, its tools' cards in the transcript, a library among what a project's "+ New" offers,
// and its texts.

import { defineFacet, Translations, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import type { Location } from "@earendil-works/pi-roam/v1/harness";
import {
	FolderIcon,
	type MakeProps,
	Recommended,
	RowList,
	thingPage,
	useMakeState,
	useMessages,
	useNames,
	useWorkspace,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { thingMention } from "@earendil-works/pi-roam/v1/web/mentions";
import { LocationPicker, type LocationPreset, useNearestDefaults } from "@earendil-works/pi-roam/v1/web/sessions";
import { useMemo, useState } from "react";
import { type LibraryInput, LibraryKind, LibraryView } from "./contract.ts";
import { LibraryRoute } from "./library/library-route.ts";
import { LibraryScreen, READ } from "./library/library-screen.tsx";
import { messages } from "./messages.ts";
import { libraryToolCards } from "./tool-cards.tsx";

export default defineFacet((_host, self) => {
	thingPage(self, LibraryKind, {
		title: messages.message("kindTitle"),
		icon: FolderIcon,
		make: { component: LibraryMake },
		views: [
			{
				id: LibraryView,
				title: messages.message("view"),
				area: "main",
				component: LibraryScreen,
				route: LibraryRoute,
				read: READ,
			},
		],
	});
	// Its things in the composer's "Things here", with the kind's title and icon; the worker expands a mention.
	thingMention(self, LibraryKind, { title: messages.message("kindTitle"), icon: FolderIcon });
	// What a project offers first among what it makes: a library of its notes.
	self.contribute(Recommended, [{ place: Project, kinds: [LibraryKind] }]);
	libraryToolCards(self);
	self.contribute(Translations, messages.translations);
});

/** The make form: the library's folder on one of the machines the person may use here, the place's own folder offered first. */
export function LibraryMake({ workspace, onState }: MakeProps<LibraryInput>) {
	const { t } = useMessages(messages);
	const [location, setLocation] = useState<Location | null>(null);
	// A library made at a project (its "+ New" offers one first) is most often one of that project's own notes.
	const preset = usePlaceFolder(workspace, setLocation);
	useMakeState(
		onState,
		() =>
			location === null
				? { kind: "missing", line: t("chooseFolder") }
				: { kind: "ready", input: { folder: location.folder, machine: location.machine } },
		[location, t],
	);
	return (
		<div data-library-make="">
			<RowList>
				<ValueRow
					control={
						<LocationPicker
							empty={messages.message("chooseFolder")}
							look="row"
							onChange={setLocation}
							preset={preset}
							value={location}
							workspace={workspace}
						/>
					}
					data={{ "data-library-folder": "" }}
					label={t("folder")}
				/>
			</RowList>
		</div>
	);
}

/**
 * The place's own folder, offered first by the make form's picker: the nearest session defaults' folder at or above
 * `workspace` (a project's own; none at a place whose sessions start elsewhere), titled by the place it lives at; a
 * pick makes it the library's folder. None while they load, or without a folder.
 */
function usePlaceFolder(workspace: WorkspaceId, pick: (location: Location) => void): LocationPreset | undefined {
	const nearest = useNearestDefaults(workspace);
	const ready = nearest.kind === "ready" ? nearest : undefined;
	const place = useWorkspace(ready?.home, INFO);
	const names = useNames();
	const choice = ready?.defaults?.location;
	return useMemo(() => {
		const info = place.kind === "ready" ? place.held.data.info : undefined;
		if (info === undefined || choice === undefined || choice === null || choice.kind !== "folder") return undefined;
		const { location } = choice;
		return {
			title: messages.message("placeFolder", names.place(info.kind, info.name)),
			value: choice,
			onPick: () => pick(location),
		};
	}, [place, choice, names, pick]);
}

/** What the preset reads of the place the defaults live at: its name. */
const INFO = ["info"] as const;
