// Where a link leads (`RefNode`): a `Ref` of the core's tree by the destination the core resolved for it. A link to a note of
// the library (at a heading when its fragment names one) is a link to the view's own piece: a history step, keeping the app
// that draws or naming the view when none does. A link to the web opens a new tab with neither this page nor its address.
// A picture of the library loads through the asset route (`asset-url.ts`); one elsewhere or missing shows its description
// and says why (the page's CSP keeps remote pictures out). A short wiki link naming several notes opens them to pick from,
// in a popover or on a phone a sheet (`PickerShell`), each a link. A link the core could not place draws as its text,
// marked unresolved.

import { Link } from "@earendil-works/elanor-react";
import { PickerShell, useMessages } from "@earendil-works/pi-roam/v1/web";
import type { ReactNode } from "react";
import type { LibrarySpot } from "../contract.ts";
import { messages } from "../messages.ts";
import { usePicture } from "./answers.ts";
import styles from "./article.module.css";
import { pageSpot } from "./library-route.ts";
import { Picture } from "./picture.tsx";
import type { Drawing } from "./render-node.ts";
import type { RefKind } from "./tree.ts";
import { useSpotHref } from "./use-spot-href.ts";

/** How a link elsewhere opens: a new tab, which gets neither this page nor its address. */
const ELSEWHERE = { target: "_blank", rel: "noreferrer noopener" } as const;

/** A `Ref` of the tree: its `label` what it says (a picture's description), `children` its text drawn, by where it leads. */
export function RefNode({
	ref,
	label,
	children,
	drawing,
}: {
	readonly ref: RefKind;
	readonly label: string;
	readonly children: ReactNode;
	readonly drawing: Drawing;
}): ReactNode {
	const to = useSpotHref(drawing.target);
	const { t } = useMessages(messages);
	const { dest } = ref;
	// A preview shows where a link would lead as its text: following it is reading's.
	if (drawing.links === "inert") return children;
	const title = ref.title === "" ? undefined : ref.title;
	if (ref.image && dest.kind !== "Asset") {
		// A picture from elsewhere (the web, a note, nowhere): the page's CSP or the core keeps it out, so its description
		// shows with the reason.
		// In a paragraph's line: a span, never a block.
		return (
			<span className={styles.missingPicture} data-jreb-picture={dest.kind === "Missing" ? "missing" : "elsewhere"}>
				{t("pictureMissing", label)}
			</span>
		);
	}
	switch (dest.kind) {
		case "External":
			return (
				<Link {...ELSEWHERE} data-jreb-link="external" href={dest.url} title={title}>
					{children}
				</Link>
			);
		case "Asset":
			// A picture of the library through the asset route, by its signed address; a link to one opens it in a tab.
			return ref.image ? (
				<Picture
					label={label}
					path={dest.path}
					read={drawing.read}
					width={ref.width === null ? undefined : ref.width}
				/>
			) : (
				<LinkedPicture label={label} path={dest.path} read={drawing.read} title={title}>
					{children}
				</LinkedPicture>
			);
		case "Local":
			return (
				<Link
					data-jreb-file={dest.file}
					data-jreb-link="local"
					href={to(atHeading(dest.file, dest.fragment))}
					title={title}
				>
					{children}
				</Link>
			);
		case "Choices":
			return (
				<PickerShell
					data={{ "data-jreb-choices": "" }}
					title={t("choices")}
					trigger={
						<button className={styles.choice} data-jreb-link="choices" type="button">
							{children}
						</button>
					}
				>
					{(close) => (
						<ul className={styles.choices}>
							{dest.candidates.map((file) => (
								<li key={file}>
									<Link data-jreb-candidate={file} href={to(atHeading(file, dest.fragment))} onClick={close}>
										{file}
									</Link>
								</li>
							))}
						</ul>
					)}
				</PickerShell>
			);
		case "Missing":
			return (
				<span className={styles.unresolved} data-jreb-link="unresolved" title={t("unresolved")}>
					{children}
				</span>
			);
		default:
			return children;
	}
}

/** A link to a picture of the library: to the signed address once it is in, its text meanwhile, the reason on a refusal. */
function LinkedPicture({
	read,
	path,
	label,
	title,
	children,
}: {
	readonly read: Drawing["read"];
	readonly path: string;
	readonly label: string;
	readonly title: string | undefined;
	readonly children: ReactNode;
}) {
	const { t } = useMessages(messages);
	const picture = usePicture(read, path);
	if (picture.kind === "ready")
		return (
			<Link {...ELSEWHERE} data-jreb-link="asset" href={picture.value.url} title={title}>
				{children}
			</Link>
		);
	if (picture.kind === "failed")
		return (
			<span className={styles.unresolved} data-jreb-link="asset" title={t("pictureMissing", label)}>
				{children}
			</span>
		);
	return children;
}

/** The spot of note `file`, at the heading its fragment names when it names one. */
function atHeading(file: string, fragment: string): LibrarySpot {
	return pageSpot(file, fragment === "" ? undefined : { kind: "heading", id: fragment });
}
