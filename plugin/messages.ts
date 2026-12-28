// The plugin's texts people read: its ticks' labels, its kind's and view's titles, its make form's words, and the
// refusals a person can cause. The machine rule's and Files' own words (a machine not usable here, a folder outside
// the place's) come from their plugins, as the refusals that carry them.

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
	},
});
