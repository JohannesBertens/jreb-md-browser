// The library view's piece of the address: a page at a heading and at a hit, the graph in a scope with a filter, a note's
// source; each written and read back as the same spot; a note's names escaped as a full path's are (`%`, `\`, Unicode,
// spaces); and a piece anything was typed into (a `..` name, a scope that is none, a hit without its three numbers, a
// folder in place of a scope) reads as unreadable, as a trust boundary must.
import assert from "node:assert/strict";
import { it } from "node:test";
import type { LibrarySpot } from "../contract.ts";
import { graphSpot, LibraryRoute, pageSpot, rawSpot, scopeOf } from "../library/library-route.ts";

/** `spot` written and read back: the same spot, modulo what the view leaves out (a filter of no words). */
function roundTrips(spot: LibrarySpot): void {
	const segments = LibraryRoute.format(spot);
	const parsed = LibraryRoute.parse(segments);
	assert.ok(parsed !== undefined, `${segments.join("/")} reads`);
	assert.deepEqual(parsed.value, spot);
	assert.deepEqual(parsed.inner, []);
}

it("writes a page, at a heading or at a hit, and reads it back", () => {
	roundTrips(pageSpot("notes/Guide.md"));
	roundTrips(pageSpot("notes/Guide.md", { kind: "heading", id: "setup-1" }));
	roundTrips(pageSpot("README.md", { kind: "hit", revision: 7, start: 42, end: 58 }));
	assert.deepEqual(LibraryRoute.format(pageSpot("notes/Guide.md", { kind: "heading", id: "setup" })), [
		"~",
		"notes",
		"Guide.md",
		"h",
		"setup",
	]);
});

it("writes the graph in a scope with a filter, and a note's source", () => {
	roundTrips(graphSpot("notes/Guide.md", "in", ""));
	roundTrips(graphSpot(undefined, "folder", "Setup"));
	roundTrips(rawSpot("math.md"));
	assert.deepEqual(LibraryRoute.format(graphSpot("README.md", "both", "a/b")), [
		"~graph",
		"README.md",
		"both",
		"q",
		"a",
		"b",
	]);
	assert.deepEqual(LibraryRoute.format(rawSpot("notes/Guide.md")), ["~raw", "notes", "Guide.md"]);
	// A spot naming no scope (written before the scope was the view's) is both ways.
	assert.equal(scopeOf({ kind: "graph" }), "both");
	assert.equal(scopeOf(graphSpot("README.md", "out", "")), "out");
});

it("reads no segment, and `~` alone, as the start", () => {
	assert.deepEqual(LibraryRoute.parse([]), { value: pageSpot(undefined), inner: [] });
	assert.deepEqual(LibraryRoute.parse(["~"]), { value: pageSpot(undefined), inner: [] });
	assert.deepEqual(LibraryRoute.format(pageSpot(undefined)), ["~"]);
});

it("escapes a note's names as a full path's are", () => {
	roundTrips(pageSpot("東京/ Café & t.md"));
	roundTrips(pageSpot("100%/a\\b.md"));
	roundTrips(rawSpot("notes/Guide.md#Setup-1.md"));
	assert.deepEqual(LibraryRoute.format(pageSpot("100%/x.md")), ["~", "100%25", "x.md"]);
});

it("reads what anything typed into the address as unreadable", () => {
	for (const piece of [
		["~", "..", "Guide.md"],
		["~", "."],
		["~", "", "Guide.md"],
		["~", "notes", "Guide.md", "h"],
		["~", "notes", "Guide.md", "hit", "1", "2"],
		["~", "notes", "Guide.md", "hit", "1", "x", "3"],
		["~", "notes", "Guide.md", "hit", "-1", "2", "3"],
		["~graph"],
		["~graph", "notes"],
		["~graph", "README.md", "sideways"],
		["~graph", "notes", "Guide.md", "q"],
		["~graph", "README.md", "both", "q", "%zz"],
		["~raw"],
		["~raw", ".."],
		["~raw", "100%"],
		["nowhere"],
		["h", "setup"],
	]) {
		const parsed = LibraryRoute.parse(piece);
		assert.ok(parsed === undefined, `${piece.join("/")} is unreadable`);
	}
});
