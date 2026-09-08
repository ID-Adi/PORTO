import assert from "node:assert/strict";
import { test } from "node:test";
import {
  chooseSceneQuality,
  evaluateFrameWindow,
} from "../src/features/experience/scene-policy.ts";
import { fetchWithDeadline } from "../src/features/public-data/fetch-with-deadline.ts";

test("3D respects reduced motion, data saving and unavailable capabilities", () => {
  const capable = {
    online: true,
    reducedMotion: false,
    webgl: true,
    mobile: false,
  };
  for (const flags of [
    { online: false },
    { reducedMotion: true },
    { webgl: false },
    { saveData: true },
    { effectiveType: "2g" },
    { effectiveType: "3g" },
    { effectiveType: "slow-2g" },
  ]) {
    assert.equal(chooseSceneQuality({ ...capable, ...flags }), "static");
  }
  assert.equal(chooseSceneQuality(capable), "low");
  assert.equal(chooseSceneQuality({ ...capable, effectiveType: "4g" }), "high");
  assert.equal(
    chooseSceneQuality({ ...capable, effectiveType: "4g", mobile: true }),
    "low",
  );
});

test("slow frames degrade once, then settle on the permanent fallback", () => {
  assert.equal(evaluateFrameWindow(34, "high"), "low");
  assert.equal(evaluateFrameWindow(34, "low"), "static");
  assert.equal(evaluateFrameWindow(16, "low"), "low");
  assert.equal(evaluateFrameWindow(33, "high"), "high");
  assert.equal(evaluateFrameWindow(50, "static"), "static");
});

test("fetch deadline covers the response body, not just the headers", async () => {
  const transport = async (_url, { signal }) => ({
    ok: true,
    json: () =>
      new Promise((resolve, reject) =>
        signal.addEventListener("abort", () => reject(signal.reason)),
      ),
  });
  await assert.rejects(fetchWithDeadline("/slow", { timeout: 20, transport }));
});

test("cancelled queries abort transport; HTTP failures never become empty success", async () => {
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(
    fetchWithDeadline("/cancel", {
      signal: controller.signal,
      transport: async () => {
        throw new Error("must not run");
      },
    }),
  );
  await assert.rejects(
    fetchWithDeadline("/failure", {
      transport: async () => ({ ok: false, status: 503 }),
    }),
    /503/,
  );
  const result = await fetchWithDeadline("/valid", {
    transport: async () => ({ ok: true, json: async () => [] }),
  });
  assert.deepEqual(result, []);
});

test("cancellation after start interrupts the body and clears the deadline", async () => {
  const controller = new AbortController();
  const transport = async (_url, { signal }) => ({
    ok: true,
    json: () =>
      new Promise((resolve, reject) =>
        signal.addEventListener("abort", () => reject(signal.reason)),
      ),
  });
  const result = fetchWithDeadline("/reading", {
    signal: controller.signal,
    transport,
  });
  setTimeout(() => controller.abort(new Error("cancelled by caller")), 10);
  await assert.rejects(result, /cancelled by caller/);
});
