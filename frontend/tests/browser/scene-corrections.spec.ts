import { expect, test } from "@playwright/test";
import { projectScreen, screenMesh, workstationPanels } from "../../src/features/experience/screen-projection";

test("screen tessellation stays below half a display pixel of the exact homography", () => {
  for (const panel of Object.values(workstationPanels)) {
    const exact = projectScreen(panel.width, panel.height, panel.corners);
    const mesh = screenMesh(panel);
    let largestError = 0;
    for (let y = 0; y <= 60; y++) for (let x = 0; x <= 60; x++) {
      const col = Math.min(5, Math.floor(x / 10)), row = Math.min(5, Math.floor(y / 10));
      const triangle = mesh[(row * 6 + col) * 2 + (x / 10 - col >= y / 10 - row ? 0 : 1)];
      const [a, b, c, d, e, f] = triangle.transform.slice(7, -1).split(" ").map(Number);
      const px = x / 60 * panel.width, py = y / 60 * panel.height;
      const [tx, ty] = exact(px, py);
      largestError = Math.max(largestError, Math.hypot(a * px + c * py + e - tx, b * px + d * py + f - ty));
    }
    // The hero's contained illustration is at most 540px in this layout.
    expect(largestError * 540 / 1254).toBeLessThan(.5);
  }
});
