// The link graph (`GraphView`): the notes around one (`graph` answers them in a scope, filtered by words) as a plot and as a
// list. The plot is an SVG the person zooms by wheel (around the pointer) and by buttons, and pans by drag (pointer events,
// captured once a drag starts): its transform is an SVG attribute, never an inline style; nodes are discs by their degree
// with their names, edges hairlines whatever the zoom, the note asked about selected; a press on a node opens its page.
// Beside the plot the list (the accessible way in: links opening the same notes). The scope, the filter and its words are
// the address's (`route.replace`, in place: Back leaves the graph); the zoom and pan are the view's own, reset for each new
// graph (`Plot` is keyed by what the graph asks).

import { Button, IconButton, Link, SegmentedControl } from "@earendil-works/elanor-react";
import type { Static } from "@earendil-works/pi-roam/v1";
import { ErrorLine, OpenInFullIcon, SearchField, useMessages } from "@earendil-works/pi-roam/v1/web";
import { memo, type PointerEvent, useCallback, useMemo, useRef, useState, type WheelEvent } from "react";
import { messages, type Scope as ScopeSchema } from "../contract.ts";
import { type GraphAnswer, type GraphNodeAnswer, type Read, useGraph } from "./answers.ts";
import styles from "./graph.module.css";
import { pageSpot } from "./library-route.ts";
import type { SpotHref } from "./use-spot-href.ts";

/** A graph's scope: one of the contract's `Scope` literals. */
type ScopeOf = Static<typeof ScopeSchema>;

/** The plot's room around the core's layout (its nodes lie within the unit circle). */
const ROOM = 1.25;
/** What one zoom step multiplies the scale by. */
const ZOOM = 1.5;
const SCALE_RANGE: readonly [number, number] = [0.25, 8];
/** A drag starts this many pixels away from the press (a press that stays is a node's click). */
const DRAG_PX = 3;

/** The zoom and pan of a plot: the content scaled by `scale`, then moved by `x` and `y` (in the plot's units). */
type View = { readonly scale: number; readonly x: number; readonly y: number };
const FIT: View = { scale: 1, x: 0, y: 0 };

/** The graph around `file` in `scope`, filtered by `q`: its controls, its plot and its list; the words of a refusal. */
export function GraphView({
	read,
	file,
	scope,
	q,
	href,
	onScope,
	onQ,
	onOpen,
}: {
	readonly read: Read | undefined;
	readonly file: string | undefined;
	readonly scope: ScopeOf;
	readonly q: string;
	readonly href: SpotHref;
	readonly onScope: (scope: ScopeOf) => void;
	readonly onQ: (q: string) => void;
	/** Opens a note's page (a step). */
	readonly onOpen: (file: string) => void;
}) {
	const { t } = useMessages(messages);
	const graph = useGraph(read, file, scope, q);
	return (
		<div className={styles.graph} data-jreb-graph="">
			{graph.kind === "failed" ? (
				<ErrorLine text={graph.error} />
			) : graph.kind === "loading" ? (
				<p className={styles.plotNote}>{t("loading")}</p>
			) : graph.value.nodes.length === 0 ? (
				<p className={styles.plotNote}>{t("graphEmpty")}</p>
			) : (
				<Plot
					file={file}
					graph={graph.value}
					href={href}
					key={`${file ?? ""}:${scope}:${q}`}
					onOpen={onOpen}
					onQ={onQ}
					onScope={onScope}
					q={q}
					scope={scope}
				/>
			)}
		</div>
	);
}

/** The graph drawn: the controls over the plot beside the list. */
function Plot({
	graph,
	file,
	scope,
	q,
	href,
	onScope,
	onQ,
	onOpen,
}: {
	readonly graph: GraphAnswer;
	readonly file: string | undefined;
	readonly scope: ScopeOf;
	readonly q: string;
	readonly href: SpotHref;
	readonly onScope: (scope: ScopeOf) => void;
	readonly onQ: (q: string) => void;
	readonly onOpen: (file: string) => void;
}) {
	const { t } = useMessages(messages);
	const [view, setView] = useState<View>(FIT);
	const [panning, setPanning] = useState(false);
	const svg = useRef<SVGSVGElement>(null);
	const drag = useRef<
		{ readonly id: number; readonly x: number; readonly y: number; readonly view: View } | undefined
	>(undefined);
	/** The units of a pixel of the plot now (its room across its width). */
	const unit = useCallback(() => (2 * ROOM) / (svg.current?.clientWidth || 1), []);
	const zoomAt = useCallback((factor: number, at: { readonly x: number; readonly y: number }) => {
		setView((now) => {
			const scale = Math.min(SCALE_RANGE[1], Math.max(SCALE_RANGE[0], now.scale * factor));
			if (scale === now.scale) return now;
			// The point under `at` stays there: the content point it shows is `(at - now) / scale`.
			const cx = (at.x - now.x) / now.scale;
			const cy = (at.y - now.y) / now.scale;
			return { scale, x: at.x - cx * scale, y: at.y - cy * scale };
		});
	}, []);
	const centre = useMemo(() => ({ x: 0, y: 0 }), []);
	const onWheel = (event: WheelEvent<SVGSVGElement>) => {
		const element = svg.current;
		const ctm = element?.getScreenCTM();
		if (element === null || element === undefined || ctm === null || ctm === undefined) return;
		const point = element.createSVGPoint();
		point.x = event.clientX;
		point.y = event.clientY;
		const at = point.matrixTransform(ctm.inverse());
		zoomAt(event.deltaY < 0 ? ZOOM : 1 / ZOOM, { x: at.x, y: at.y });
	};
	const onPointerDown = (event: PointerEvent<SVGSVGElement>) => {
		if (event.pointerType === "mouse" && event.button !== 0) return;
		drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, view };
	};
	const onPointerMove = (event: PointerEvent<SVGSVGElement>) => {
		const from = drag.current;
		if (from === undefined) return;
		const dx = (event.clientX - from.x) * unit();
		const dy = (event.clientY - from.y) * unit();
		if (!panning) {
			if (Math.hypot(dx, dy) < DRAG_PX * unit()) return;
			svg.current?.setPointerCapture(event.pointerId);
			setPanning(true);
		}
		setView({ scale: from.view.scale, x: from.view.x + dx, y: from.view.y + dy });
	};
	const onPointerUp = () => {
		drag.current = undefined;
		setPanning(false);
	};
	const scopes = useMemo(
		() =>
			[
				["both", t("scopeBoth")],
				["in", t("scopeIn")],
				["out", t("scopeOut")],
				["folder", t("scopeFolder")],
			] as const satisfies readonly (readonly [ScopeOf, string])[],
		[t],
	);
	const notes = useMemo(
		() =>
			[
				...(graph.hidden > 0 ? [t("graphHidden", graph.hidden)] : []),
				...(graph.skipped > 0 ? [t("skipped", graph.skipped)] : []),
			].join(" "),
		[graph.hidden, graph.skipped, t],
	);
	return (
		<>
			<div className={styles.controls}>
				<SegmentedControl.Root<ScopeOf>
					aria-label={t("graph")}
					density="compact"
					onValueChange={([next]) => {
						if (next !== undefined) onScope(next);
					}}
					value={[scope]}
				>
					{scopes.map(([each, label]) => (
						<SegmentedControl.Item data-jreb-scope={each} key={each} value={each}>
							{label}
						</SegmentedControl.Item>
					))}
				</SegmentedControl.Root>
				<div className={styles.filter}>
					<SearchField
						clearLabel={t("clearSearch")}
						data={{ "data-jreb-graph-filter": "" }}
						onChange={onQ}
						placeholder={t("filterGraph")}
						value={q}
					/>
				</div>
				<div className={styles.zoom}>
					<Button
						aria-label={t("zoomOut")}
						data-jreb-zoom="out"
						density="compact"
						hierarchy="tertiary"
						onClick={() => zoomAt(1 / ZOOM, centre)}
					>
						−
					</Button>
					<Button
						aria-label={t("zoomIn")}
						data-jreb-zoom="in"
						density="compact"
						hierarchy="tertiary"
						onClick={() => zoomAt(ZOOM, centre)}
					>
						+
					</Button>
					<IconButton aria-label={t("fit")} data-jreb-zoom="fit" hierarchy="tertiary" onClick={() => setView(FIT)}>
						<OpenInFullIcon />
					</IconButton>
				</div>
			</div>
			<div className={styles.columns}>
				<div className={styles.plotColumn}>
					<svg
						className={styles.plot}
						data-jreb-panning={panning ? "" : undefined}
						data-jreb-plot=""
						onPointerCancel={onPointerUp}
						onPointerDown={onPointerDown}
						onPointerMove={onPointerMove}
						onPointerUp={onPointerUp}
						onWheel={onWheel}
						ref={svg}
						role="img"
						aria-label={t("plotLabel")}
						viewBox={`${-ROOM} ${-ROOM} ${2 * ROOM} ${2 * ROOM}`}
					>
						<g transform={`translate(${view.x} ${view.y}) scale(${view.scale})`}>
							{graph.edges.map(([from, to]) => (
								<Edge from={graph.nodes[from]} key={`${from}:${to}`} to={graph.nodes[to]} />
							))}
							{graph.nodes.map((node) => (
								<Node current={node.file === file} key={node.file} node={node} onOpen={onOpen} />
							))}
						</g>
					</svg>
					{notes === "" ? null : (
						<p className={styles.plotNote} data-jreb-graph-notes="">
							{notes}
						</p>
					)}
				</div>
				<ul className={styles.list} data-jreb-graph-list="">
					{graph.nodes.map((node) => (
						<li className={styles.listItem} data-current={node.file === file ? "" : undefined} key={node.file}>
							<Link data-jreb-graph-node={node.file} href={href(pageSpot(node.file))}>
								{node.display}
							</Link>
							<span className={styles.listDegree}>{t("degree", node.degree)}</span>
						</li>
					))}
				</ul>
			</div>
		</>
	);
}

/** An edge between two nodes, a hairline whatever the zoom; nothing for an index the answer does not have. */
function Edge({ from, to }: { readonly from: GraphNodeAnswer | undefined; readonly to: GraphNodeAnswer | undefined }) {
	if (from === undefined || to === undefined) return null;
	return <line className={styles.edge} x1={from.x} x2={to.x} y1={from.y} y2={to.y} />;
}

/** A node: a disc by its degree with its name under it, the note asked about selected; a press opens its page. */
const Node = memo(function Node({
	node,
	current,
	onOpen,
}: {
	readonly node: GraphNodeAnswer;
	readonly current: boolean;
	readonly onOpen: (file: string) => void;
}) {
	const r = 0.05 + Math.min(0.04, node.degree * 0.008);
	return (
		<>
			{/* biome-ignore lint/a11y/noStaticElementInteractions: the list beside the plot is the keyboard's way in */}
			<g
				className={styles.node}
				data-current={current ? "" : undefined}
				data-jreb-node={node.file}
				data-relation={node.relation === "" ? undefined : node.relation}
				onClick={() => onOpen(node.file)}
			>
				<circle cx={node.x} cy={node.y} r={r} />
				<text fontSize={0.07} x={node.x} y={node.y + r + 0.08}>
					{node.display}
				</text>
			</g>
		</>
	);
});
