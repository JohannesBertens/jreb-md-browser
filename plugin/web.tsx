// The library on the page: the kind's title and icon, its one view (a placeholder showing the folder and what it holds,
// until the reading view replaces it), its make form (a folder on a machine), and its texts.
import { Stack, Text } from "@earendil-works/elanor-react";
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import type { Location } from "@earendil-works/pi-roam/v1/harness";
import {
	FolderIcon,
	type MakeProps,
	RowList,
	type ThingViewProps,
	thingPage,
	useMakeState,
	useMessages,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { LocationPicker } from "@earendil-works/pi-roam/v1/web/sessions";
import { useState } from "react";
import { type LibraryInput, LibraryKind, LibraryView } from "./contract.ts";
import { messages } from "./messages.ts";

/** What the view reads of the library: where it is and what it holds. */
const READ = ["folder", "machine", "revision", "fileCount", "initial", "partial"] as const;

export default defineFacet((_host, self) => {
	thingPage(self, LibraryKind, {
		title: messages.message("kindTitle"),
		icon: FolderIcon,
		make: { component: LibraryMake },
		views: [{ id: LibraryView, title: messages.message("view"), area: "main", component: LibraryScreen, read: READ }],
	});
	self.contribute(Translations, messages.translations);
});

/** The make form: the library's folder on one of the machines the person may use here. */
function LibraryMake({ workspace, onState }: MakeProps<LibraryInput>) {
	const { t } = useMessages(messages);
	const [location, setLocation] = useState<Location | null>(null);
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

/** A library: its folder and what it holds, until the reading view replaces this. */
function LibraryScreen({ held }: ThingViewProps<typeof LibraryKind, typeof READ>) {
	const { folder, fileCount, initial, partial } = held.data; // there: the view renders once its hold is ready
	const { t } = useMessages(messages);
	return (
		<Stack data-library="" gap="small">
			<Text data-library-folder="">{folder}</Text>
			<Text data-library-count="">{partial ? t("partialCount", fileCount) : t("count", fileCount)}</Text>
			{initial === undefined ? null : <Text data-library-initial="">{initial}</Text>}
		</Stack>
	);
}
