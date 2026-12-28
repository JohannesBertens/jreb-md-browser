// The library kind's agent tools' installed names (`jreb__md_explorer__library__<verb>`): what the tools' declarations
// (`worker.ts`) and their cards (`tool-cards.tsx`) name.

import { agentTool } from "@earendil-works/pi-roam/v1";
import { LibraryKind } from "./contract.ts";

export const FILES_TOOL = agentTool(LibraryKind.name, "files");

export const SEARCH_TOOL = agentTool(LibraryKind.name, "search");

export const BACKLINKS_TOOL = agentTool(LibraryKind.name, "backlinks");

export const GRAPH_TOOL = agentTool(LibraryKind.name, "graph");

export const OUTLINE_TOOL = agentTool(LibraryKind.name, "outline");

export const OPEN_TOOL = agentTool(LibraryKind.name, "open");
