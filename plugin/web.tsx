// The library on the page: the kind's title and icon, its one view (the reading view of `library/`: the index, the article,
// the graph and the source, at its piece of the address), its make form (a folder on a machine), and its texts.
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import type { Location } from "@earendil-works/pi-roam/v1/harness";
import {
	FolderIcon,
	type MakeProps,
	RowList,
	thingPage,
	useMakeState,
	useMessages,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { LocationPicker } from "@earendil-works/pi-roam/v1/web/sessions";
import { useState } from "react";
import { type LibraryInput, LibraryKind, LibraryView } from "./contract.ts";
import { LibraryRoute } from "./library/library-route.ts";
import { LibraryScreen, READ } from "./library/library-screen.tsx";
import { messages } from "./messages.ts";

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
