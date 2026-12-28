// The plugin's texts people read: its ticks' labels, its kind's and view's titles, its make form's words, and the
// refusals a person can cause. The machine rule's and Files' own words (a machine not usable here, a folder outside
// the place's) come from their plugins, as the refusals that carry them.

import { formatNumber } from "@earendil-works/pi-roam/v1";
import { jrebPlugin } from "./plugin.ts";

export const messages = jrebPlugin.messages({
	en: {
		kindTitle: "Markdown library",
		view: "Library",
		count: (count: number) => (count === 1 ? "1 note" : `${count} notes`),
		partialCount: (count: number) => (count === 1 ? "1 note so far" : `${count} notes so far`),
		tickRead: "Read",
		tickEdit: "Edit",
		folder: "Folder",
		chooseFolder: "Choose a folder.",
		placeFolder: (place: string) => `${place}'s folder`,
		noMachine: "There is no machine to put the library on.",
		noNotes: "This folder holds no Markdown notes.",
		machineUnreachable: "The machine can't be reached now, so the library can't be read.",
		folderUnreadable: (path: string, why: string) => `The folder ${path} can't be read: ${why}`,
		noNote: (file: string) => `There is no note ${file} in this library.`,
		noHeading: (file: string, heading: string) => `${file} has no heading ${heading}.`,
		notMedia: "This file is not a picture of the library.",
		couldNotRead: (why: string) => `The note could not be read: ${why}`,
		readOnly: "This library is read-only.",
		panicked: "The reader failed on this library. It starts anew; try again.",
		changedOnDisk: "The note changed on disk since it was opened. Open it again and apply your change anew.",
		saveFailed: (why: string) => `The note could not be saved: ${why}`,
		openInLibrary: "Open in library",
		cardSomething: "Opened something",
		// The transcript's cards: a call's words on its run's line, past and while it runs, and counted in the summary.
		cardSearched: (q: string) => `Searched ${q}`,
		cardSearching: (q: string) => `Searching ${q}`,
		cardSearchedNothing: "Searched",
		cardSearchingNothing: "Searching",
		cardSearchedTimes: (count: number, place: "first" | "later") =>
			`${place === "first" ? "Searched" : "searched"} ${count === 1 ? "once" : `${formatNumber(count)} times`}`,
		cardLinkedTo: (file: string) => `Looked up the links to ${file}`,
		cardLinkingTo: (file: string) => `Looking up the links to ${file}`,
		cardLinkedTimes: (count: number, place: "first" | "later") =>
			`${place === "first" ? "Looked up links" : "looked up links"} ${count === 1 ? "once" : `${formatNumber(count)} times`}`,
		cardGraphed: (file: string) => `Read the graph around ${file}`,
		cardGraphing: (file: string) => `Reading the graph around ${file}`,
		cardGraphedTimes: (count: number, place: "first" | "later") =>
			`${place === "first" ? "Read" : "read"} ${count === 1 ? "one graph" : `${formatNumber(count)} graphs`}`,
		cardOpened: (file: string) => `Opened ${file}`,
		cardOpening: (file: string) => `Opening ${file}`,
		cardOpenedTimes: (count: number, place: "first" | "later") =>
			`${place === "first" ? "Opened" : "opened"} ${count === 1 ? "one page" : `${formatNumber(count)} pages`}`,
		cardListed: "Listed the notes",
		cardListing: "Listing the notes",
		cardListedTimes: (count: number, place: "first" | "later") =>
			`${place === "first" ? "Listed the notes" : "listed the notes"} ${count === 1 ? "once" : `${formatNumber(count)} times`}`,
		cardOutlined: (file: string) => `Read the outline of ${file}`,
		cardOutlining: (file: string) => `Reading the outline of ${file}`,
		cardOutlinedTimes: (count: number, place: "first" | "later") =>
			`${place === "first" ? "Read" : "read"} ${count === 1 ? "one outline" : `${formatNumber(count)} outlines`}`,
		cardNamedNothing: "Read the library",
		cardNamingNothing: "Reading the library",
	},
	de: {
		kindTitle: "Markdown-Bibliothek",
		view: "Bibliothek",
		count: (count: number) => (count === 1 ? "1 Notiz" : `${count} Notizen`),
		partialCount: (count: number) => (count === 1 ? "bisher 1 Notiz" : `bisher ${count} Notizen`),
		tickRead: "Lesen",
		tickEdit: "Bearbeiten",
		folder: "Ordner",
		chooseFolder: "Wähle einen Ordner.",
		placeFolder: (place: string) => `Ordner von ${place}`,
		noMachine: "Es gibt keine Maschine für die Bibliothek.",
		noNotes: "Dieser Ordner enthält keine Markdown-Notizen.",
		machineUnreachable: "Die Maschine ist gerade nicht erreichbar; die Bibliothek kann nicht gelesen werden.",
		folderUnreadable: (path: string, why: string) => `Der Ordner ${path} kann nicht gelesen werden: ${why}`,
		noNote: (file: string) => `In dieser Bibliothek gibt es keine Notiz ${file}.`,
		noHeading: (file: string, heading: string) => `${file} hat keine Überschrift ${heading}.`,
		notMedia: "Diese Datei ist kein Bild der Bibliothek.",
		couldNotRead: (why: string) => `Die Notiz konnte nicht gelesen werden: ${why}`,
		readOnly: "Diese Bibliothek ist schreibgeschützt.",
		panicked: "Der Leser ist an dieser Bibliothek gescheitert. Er startet neu; versuche es erneut.",
		changedOnDisk:
			"Die Notiz wurde auf der Festplatte geändert, seit sie geöffnet wurde. Öffne sie erneut und wende deine Änderung neu an.",
		saveFailed: (why: string) => `Die Notiz konnte nicht gespeichert werden: ${why}`,
		openInLibrary: "In der Bibliothek öffnen",
		cardSomething: "Hat etwas geöffnet",
		cardSearched: (q: string) => `Hat ${q} gesucht`,
		cardSearching: (q: string) => `Sucht ${q}`,
		cardSearchedNothing: "Hat gesucht",
		cardSearchingNothing: "Sucht",
		cardSearchedTimes: (count: number, place: "first" | "later") =>
			`${place === "first" ? "Hat" : "hat"} ${count === 1 ? "einmal gesucht" : `${formatNumber(count)} Mal gesucht`}`,
		cardLinkedTo: (file: string) => `Hat die Links nach ${file} nachgeschlagen`,
		cardLinkingTo: (file: string) => `Schlägt die Links nach ${file} nach`,
		cardLinkedTimes: (count: number, place: "first" | "later") =>
			`${place === "first" ? "Hat Links nachgeschlagen" : "Links nachgeschlagen"} ${count === 1 ? "einmal" : `${formatNumber(count)} Mal`}`,
		cardGraphed: (file: string) => `Hat den Graphen um ${file} gelesen`,
		cardGraphing: (file: string) => `Liest den Graphen um ${file}`,
		cardGraphedTimes: (count: number, place: "first" | "later") =>
			`${place === "first" ? "Hat" : "hat"} ${count === 1 ? "einen Graphen" : `${formatNumber(count)} Graphen`} gelesen`,
		cardOpened: (file: string) => `Hat ${file} geöffnet`,
		cardOpening: (file: string) => `Öffnet ${file}`,
		cardOpenedTimes: (count: number, place: "first" | "later") =>
			`${place === "first" ? "Hat" : "hat"} ${count === 1 ? "eine Seite" : `${formatNumber(count)} Seiten`} geöffnet`,
		cardListed: "Hat die Notizen aufgezählt",
		cardListing: "Zählt die Notizen auf",
		cardListedTimes: (count: number, place: "first" | "later") =>
			`${place === "first" ? "Hat die Notizen aufgezählt" : "die Notizen aufgezählt"} ${count === 1 ? "einmal" : `${formatNumber(count)} Mal`}`,
		cardOutlined: (file: string) => `Hat die Gliederung von ${file} gelesen`,
		cardOutlining: (file: string) => `Liest die Gliederung von ${file}`,
		cardOutlinedTimes: (count: number, place: "first" | "later") =>
			`${place === "first" ? "Hat" : "hat"} ${count === 1 ? "eine Gliederung" : `${formatNumber(count)} Gliederungen`} gelesen`,
		cardNamedNothing: "Hat die Bibliothek gelesen",
		cardNamingNothing: "Liest die Bibliothek",
	},
});
