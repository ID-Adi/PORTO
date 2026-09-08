type WalkView = {
  scroll: number;
  start: number;
  end: number;
  width: number;
  height: number;
  mobile: boolean;
};

const clamp = (value: number) => Math.max(0, Math.min(1, value));
// Lowest ink pixel per frame in the two encoded atlases. Register each planted
// shoe to the same floor instead of letting generated margins make it bounce.
const soles = {
  desktop: [370, 371, 371, 370, 365, 368, 367, 364],
  mobile: [236, 237, 237, 236, 233, 235, 235, 233],
};

// Uses the story's scheduled frame, never an independent animation loop.
export function createWalkingScene(root: HTMLElement, invalidate: () => void) {
  const scene = root.querySelector<HTMLElement>(".illustration-walk");
  const city = scene?.querySelector<HTMLImageElement>(".illustration-walk-city img");
  const person = scene?.querySelector<HTMLElement>(".illustration-walk-person");
  const facing = scene?.querySelector<HTMLElement>(".illustration-walk-facing");
  const atlas = scene?.querySelector<HTMLImageElement>(".illustration-walk-atlas");
  if (!scene || !city || !person || !facing || !atlas) return null;

  let state: "idle" | "loading" | "ready" | "unavailable" = "idle";
  let request: AbortController | null = null;
  let timeout: ReturnType<typeof setTimeout> | undefined;
  let disposed = false;
  let previous: number | null = null;
  let travelled = 0;
  let direction = 1;
  const urls = new Set<string>();

  const setState = (next: typeof state) => {
    state = next;
    scene.dataset.walkState = next;
  };
  const release = () => {
    city.removeAttribute("src");
    atlas.removeAttribute("src");
    for (const url of urls) URL.revokeObjectURL(url);
    urls.clear();
  };
  const load = async (mobile: boolean) => {
    setState("loading");
    const controller = new AbortController();
    request = controller;
    timeout = setTimeout(() => {
      if (request !== controller) return;
      setState("unavailable");
      controller.abort();
      release();
      invalidate();
    }, 8000);
    try {
      const suffix = mobile ? "-mobile" : "";
      const assets: [HTMLImageElement, string][] = [[city, "manga-city"], [atlas, "manga-walk-atlas-v3"]];
      await Promise.all(assets.map(async ([image, name]) => {
        const response = await fetch(`/illustrations/${name}${suffix}.webp`, {
          signal: controller.signal,
          cache: "force-cache",
        });
        if (!response.ok) throw new Error("Walking illustration unavailable");
        const blob = await response.blob();
        if (controller.signal.aborted || disposed) return;
        const url = URL.createObjectURL(blob);
        urls.add(url);
        image.src = url;
        await image.decode();
      }));
      if (!controller.signal.aborted && !disposed) {
        setState("ready");
        invalidate();
      }
    } catch {
      if (!controller.signal.aborted && !disposed) {
        setState("unavailable");
        controller.abort();
        release();
        invalidate();
      }
    } finally {
      if (request === controller) {
        clearTimeout(timeout);
        request = null;
      }
    }
  };

  return {
    draw({ scroll, start, end, width, height, mobile }: WalkView) {
      // No requests in the initial hero, nor before the next scene is near.
      if (state === "idle" && scroll > 80 && scroll > start - height * 0.75)
        void load(mobile);
      if (state !== "ready") return 0;
      const progress = clamp((scroll - start) / Math.max(180, height * 0.4));
      const blend = progress * progress * (3 - 2 * progress);
      const distance = Math.max(0, scroll - start);
      if (previous === null) travelled = distance;
      else {
        const delta = scroll - previous;
        // Small subpixel/layout corrections should not turn the character around.
        if (Math.abs(delta) > 2) direction = delta > 0 ? 1 : -1;
        if (blend > 0) travelled += Math.abs(delta);
      }
      previous = scroll;
      // Frames advance in the same gait order in both directions. Only the figure flips.
      const index = Math.floor(travelled / (mobile ? 22 : 28)) % 8;
      const size = Math.min(760, height * 0.88, width * 1.1);
      const journey = clamp(distance / Math.max(1, end - start));
      // The opposite contact pose spans 15–84% of its cell. Leave room for
      // either shoe at both viewport edges, including after a direction flip.
      const margin = size * 0.35 + 12;
      const x = margin + Math.max(0, width - margin * 2) * journey;
      // Atlas shoes end at 93% of each cell: compensate its white bottom margin.
      person.style.width = `${size}px`;
      person.style.height = `${size}px`;
      person.style.transform = `translate3d(${x - size / 2}px, ${height - size * 0.93 - 5}px, 0)`;
      facing.style.transform = `scaleX(${direction})`;
      const smallAtlas = atlas.naturalWidth === 1024;
      const sole = soles[smallAtlas ? "mobile" : "desktop"][index];
      const floorOffset = (0.93 - (sole + 1) / (smallAtlas ? 256 : 400)) * 50;
      atlas.style.transform = `translate3d(${-(index % 4) * 25}%, ${-Math.floor(index / 4) * 50 + floorOffset}%, 0)`;
      // The skyline keeps its orientation. Its short travel reinforces the foreground gait.
      city.style.transform = `translate3d(${-journey * 6}%, 0, 0)`;
      scene.dataset.walkFrame = String(index);
      scene.dataset.walkDirection = direction > 0 ? "right" : "left";
      scene.dataset.walkProgress = blend.toFixed(3);
      return blend;
    },
    suspend() {
      previous = null;
      if (state === "loading") {
        setState("idle");
        request?.abort();
        request = null;
        clearTimeout(timeout);
        release();
      }
    },
    dispose() {
      disposed = true;
      request?.abort();
      clearTimeout(timeout);
      release();
    },
  };
}

export function WalkingScene() {
  return (
    <div className="illustration-walk" data-walk-state="idle" data-walk-frame="0" data-walk-direction="right" data-walk-progress="0">
      <div className="illustration-walk-city">
        {/* Decorative assets are fetched only after the scroll/motion policy allows them. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img alt="" width={1600} height={800} decoding="async" />
      </div>
      <div className="illustration-walk-person">
        <div className="illustration-walk-facing">
          <div className="illustration-walk-window">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img className="illustration-walk-atlas" alt="" width={1600} height={800} decoding="async" />
          </div>
        </div>
      </div>
    </div>
  );
}
