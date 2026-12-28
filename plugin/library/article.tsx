// The article (`Article`): one note drawn from its page (`render-node.tsx`) in a scroller of its own, its place kept per
// history entry by the chrome; opened at the heading or the search hit the address names once the page is in (unless the
// chrome is putting the scroller back where the person left it); following the person's reading, so the contents mark the
// heading in view; the backlinks after the text (`backlinks.tsx`). The text is drawn once per page (`ArticleBody`,
// memoized: scrolling and the contents' mark render the scroller alone). Select all takes the article (`data-selectable`).

import { MarkdownRoot } from "@earendil-works/elanor-markdown/react";
import { memo, type ReactNode, useCallback, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { NoteText } from "../own.ts";
import type { PageAnswer, Read } from "./answers.ts";
import styles from "./article.module.css";
import type { PageAt } from "./library-route.ts";
import { type ArticleTarget, type Drawing, RenderNode } from "./render-node.tsx";
import type { HitSpan } from "./slice.ts";
import { type TreeNode, treeOf } from "./tree.ts";

/** The key `opened` is written with before a heading's id. */
const HEADING = "h:";
/** How long the content must stay as it is for the place to be the person's now (as the chrome's main area waits). */
const QUIET_MS = 500;
/** A person's act on the scroller ends the placing. */
const ACT = ["wheel", "pointerdown", "touchstart", "keydown"] as const;

/** A note's page drawn in `Article`'s scroller, `backlinks` after it. */
export function Article({
	page,
	target,
	read,
	at,
	hit,
	onCurrent,
	children,
}: {
	readonly page: PageAnswer;
	readonly target: ArticleTarget;
	readonly read: Read | undefined;
	/** Where the address opens the page: a heading, or a search hit. */
	readonly at: PageAt | undefined;
	/** The hit to mark, the one the address names when it names one. */
	readonly hit: HitSpan | undefined;
	/** Told the heading in view as the person reads (none before the first heading). */
	readonly onCurrent: (id: string | undefined) => void;
	readonly children: ReactNode;
}) {
	const scroller = useRef<HTMLDivElement>(null);
	const text = useMemo(() => new NoteText(page.source), [page.source]);
	const tree = useMemo(() => treeOf(page.tree), [page.tree]);
	const tasks = useMemo(() => taskNumbers(tree), [tree]);
	// The footnote references and definitions scroll within the article, by their attributes.
	const scrollTo = useCallback((to: { readonly kind: "footnote" | "reference"; readonly id: string }) => {
		const attribute = to.kind === "footnote" ? "data-jreb-footnote" : "data-jreb-footref";
		scroller.current?.querySelector(`[${attribute}="${CSS.escape(to.id)}"]`)?.scrollIntoView({ block: "start" });
	}, []);
	const drawing = useMemo(
		() => ({ text, revision: page.revision, hit, tasks, target, read, scrollTo }),
		[text, page.revision, hit, tasks, target, read, scrollTo],
	);
	// The heading in view: the last one above the scroller's first quarter, told as the person scrolls (once a frame).
	const frame = useRef(0);
	const measure = useCallback(() => {
		const element = scroller.current;
		if (element === null) return;
		const edge = element.getBoundingClientRect().top + element.clientHeight / 4;
		let current: string | undefined;
		for (const heading of element.querySelectorAll<HTMLElement>("[data-jreb-heading]")) {
			if (heading.getBoundingClientRect().top > edge) break;
			current = heading.dataset.jrebHeading;
		}
		onCurrent(current);
	}, [onCurrent]);
	const onScroll = () => {
		cancelAnimationFrame(frame.current);
		frame.current = requestAnimationFrame(measure);
	};
	useEffect(() => () => cancelAnimationFrame(frame.current), []);
	// Opened at a heading or a hit: scrolled into view once the page is in, and again as the page's content grows (a
	// diagram's drawing moves what is below it) until the content is quiet or the person acts; never while the chrome is
	// putting the scroller back where it was left.
	const opened = at === undefined ? "" : at.kind === "heading" ? `h:${at.id}` : "hit";
	// A hit found at another catalog revision may be elsewhere now: it is not marked or scrolled to.
	const marks = at?.kind === "hit" && at.revision === page.revision;
	const selector =
		opened === ""
			? undefined
			: opened === "hit"
				? "[data-jreb-hit]"
				: `[data-jreb-heading="${CSS.escape(opened.slice(HEADING.length))}"]`;
	// biome-ignore lint/correctness/useExhaustiveDependencies: a new page is opened at its place again, `page` is the key.
	useLayoutEffect(() => {
		const element = scroller.current;
		const content = element?.firstElementChild ?? null;
		if (element === null || content === null || selector === undefined) return;
		if (opened === "hit" && !marks) return;
		const place = () => {
			if (element.dataset.restoring === undefined)
				element.querySelector(selector)?.scrollIntoView({ block: "start" });
		};
		place();
		// As the content grows (the chrome's rule for the main area: 500 ms of quiet, or the person's act, ends it).
		let quiet: number | undefined;
		const observer = new ResizeObserver(() => {
			place();
			window.clearTimeout(quiet);
			quiet = window.setTimeout(() => observer.disconnect(), QUIET_MS);
		});
		observer.observe(content);
		const stop = () => {
			window.clearTimeout(quiet);
			observer.disconnect();
		};
		for (const type of ACT) element.addEventListener(type, stop, { capture: true, once: true, passive: true });
		return () => {
			window.clearTimeout(quiet);
			observer.disconnect();
			for (const type of ACT) element.removeEventListener(type, stop, { capture: true });
		};
	}, [page, opened, marks, selector]);
	// The heading in view once the page is drawn (a page opening at a heading is already there).
	// biome-ignore lint/correctness/useExhaustiveDependencies: measured again for each new page, `page` is the key.
	useLayoutEffect(() => {
		measure();
	}, [page, measure]);
	return (
		<div
			className={styles.article}
			data-jreb-article=""
			data-selectable=""
			onScroll={onScroll}
			ref={scroller}
			tabIndex={-1}
		>
			<div className={styles.measure}>
				<ArticleBody drawing={drawing} tree={tree} />
				{children}
			</div>
		</div>
	);
}

/** The page's text under Elanor's prose root, drawn once per page, hit and drawing. */
const ArticleBody = memo(function ArticleBody({
	tree,
	drawing,
}: {
	readonly tree: TreeNode;
	readonly drawing: Drawing;
}) {
	return (
		<MarkdownRoot>
			<RenderNode drawing={drawing} node={tree} />
		</MarkdownRoot>
	);
});

/** The task items' numbers in document order, by their marker's byte (the checkbox components keep state by them). */
function taskNumbers(tree: TreeNode): ReadonlyMap<number, number> {
	const numbers = new Map<number, number>();
	let index = 0;
	const visit = (node: TreeNode) => {
		if (typeof node.kind !== "string" && node.kind.kind === "Task") numbers.set(node.span[0], index++);
		node.children.forEach(visit);
	};
	visit(tree);
	return numbers;
}
