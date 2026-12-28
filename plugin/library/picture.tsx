// A picture of the library (`Picture`): its address asked of the kind (`asset`: the route's address signed for the reader,
// for an hour, so an `<img>` loads it with no cookie), its description the alt text, its width as written. Until the
// address is in, the description shows; a refusal shows it with the reason (the reader may not be signed in, the picture
// is not the library's), never a broken image.

import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { messages } from "../messages.ts";
import { type Read, usePicture } from "./answers.ts";
import styles from "./article.module.css";

/** The picture `path` of the library, described by `label`. */
export function Picture({
	read,
	path,
	label,
	width,
}: {
	readonly read: Read | undefined;
	readonly path: string;
	readonly label: string;
	readonly width: number | undefined;
}) {
	const { t } = useMessages(messages);
	const picture = usePicture(read, path);
	if (picture.kind === "ready")
		return (
			<img
				alt={label}
				data-jreb-asset={path}
				data-jreb-picture="asset"
				loading="lazy"
				src={picture.value.url}
				width={width}
			/>
		);
	// In a paragraph's line: a span, never a block.
	return (
		<span
			className={styles.missingPicture}
			data-jreb-picture={picture.kind === "failed" ? "refused" : "loading"}
			title={picture.kind === "failed" ? picture.error : undefined}
		>
			{picture.kind === "failed" ? t("pictureMissing", label) : label}
		</span>
	);
}
