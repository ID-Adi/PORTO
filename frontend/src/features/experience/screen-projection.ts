type Point = readonly [number, number];
type Quad = readonly [Point, Point, Point, Point];

// Inner glass corners in the original 1254 × 1254 artwork: TL, TR, BR, BL.
// Insets leave the hand-drawn bezel visible; the laptop occludes the right monitor.
export const workstationPanels = {
  debug: { width: 320, height: 220, corners: [[495, 331], [815, 318], [815, 557], [495, 532]] },
  market: { width: 352, height: 260, corners: [[836, 319], [1190, 292], [1190, 596], [836, 561]] },
  laptop: { width: 144, height: 132, corners: [[1077, 523], [1220, 528], [1170, 694], [1024, 663]] },
} as const;

// A homography maps all four corners, unlike an affine skew which can match only
// three. Solve in a unit square, then incorporate the panel's local pixel size.
export function projectScreen(width: number, height: number, [p0, p1, p2, p3]: Quad) {
  const dx1 = p1[0] - p2[0], dx2 = p3[0] - p2[0];
  const dy1 = p1[1] - p2[1], dy2 = p3[1] - p2[1];
  const dx3 = p0[0] - p1[0] + p2[0] - p3[0];
  const dy3 = p0[1] - p1[1] + p2[1] - p3[1];
  const determinant = dx1 * dy2 - dx2 * dy1;
  const g = (dx3 * dy2 - dx2 * dy3) / determinant;
  const h = (dx1 * dy3 - dx3 * dy1) / determinant;
  return (x: number, y: number): Point => {
    const u = x / width, v = y / height;
    const w = g * u + h * v + 1;
    return [
      ((p1[0] - p0[0] + g * p1[0]) * u + (p3[0] - p0[0] + h * p3[0]) * v + p0[0]) / w,
      ((p1[1] - p0[1] + g * p1[1]) * u + (p3[1] - p0[1] + h * p3[1]) * v + p0[1]) / w,
    ];
  };
}

function coverSeams(points: Point[]) {
  return points.map((point, i) => {
    const before = points[(i + 2) % 3], after = points[(i + 1) % 3];
    const n1 = [point[1] - before[1], before[0] - point[0]];
    const n2 = [after[1] - point[1], point[0] - after[0]];
    const l1 = Math.hypot(...n1), l2 = Math.hypot(...n2);
    const divisor = 1 + (n1[0] * n2[0] + n1[1] * n2[1]) / (l1 * l2);
    // Subpixel overlap avoids antialiased cracks between adjoining triangles.
    return point.map((value, axis) => value + .2 * (n1[axis] / l1 + n2[axis] / l2) / divisor).join(",");
  }).join(" ");
}

// Native SVG affine triangles also work in engines that flatten CSS matrix3d
// during painting. The shared source is defined once; no raster/video or frame loop.
export function screenMesh(panel: (typeof workstationPanels)[keyof typeof workstationPanels]) {
  const { width, height, corners } = panel;
  const project = projectScreen(width, height, corners);
  const tiles = [];
  const dx = width / 6, dy = height / 6;
  for (let row = 0; row < 6; row++) for (let col = 0; col < 6; col++) {
    const x = col * dx, y = row * dy;
    const tl = project(x, y), tr = project(x + dx, y);
    const br = project(x + dx, y + dy), bl = project(x, y + dy);
    for (const upper of [true, false]) {
      const a = ((upper ? tr[0] - tl[0] : br[0] - bl[0])) / dx;
      const b = ((upper ? tr[1] - tl[1] : br[1] - bl[1])) / dx;
      const c = ((upper ? br[0] - tr[0] : bl[0] - tl[0])) / dy;
      const d = ((upper ? br[1] - tr[1] : bl[1] - tl[1])) / dy;
      tiles.push({
        points: coverSeams(upper ? [tl, tr, br] : [tl, br, bl]),
        transform: `matrix(${[a, b, c, d, tl[0] - a * x - c * y, tl[1] - b * x - d * y].join(" ")})`,
      });
    }
  }
  return tiles;
}
