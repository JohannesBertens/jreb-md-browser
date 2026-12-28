// The plugin applied again and again under an open page, a server and a session's worker (`hotSwapProbe`, the idle lane):
// nothing of a generation that should be gone stays alive, not the compiled module, not a library's reader, not the
// holder that keeps it between calls. Needs Chrome or Chromium (`CHROMIUM_BIN` names one it doesn't find by itself).
import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { hotSwapProbe } from "@earendil-works/pi-roam/v1/testing";
import { subject } from "./subject.ts";

it("keeps nothing of an old generation after its applies", async () => {
	const copy = await subject();
	try {
		const report = await hotSwapProbe({ lane: "idle", plugins: [copy.dir] }, context);
		assert.deepEqual([...report.retained, ...report.applyFailures], [], report.text);
	} finally {
		await copy.remove();
	}
});
