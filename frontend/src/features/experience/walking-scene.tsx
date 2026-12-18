type WalkView = {
  scroll: number;
  start: number;
  end: number;
  height: number;
  mobile: boolean;
};

const clamp = (value: number) => Math.max(0, Math.min(1, value));
// Uses the story's scheduled frame, never an independent animation loop.
export function createWalkingScene(root: HTMLElement, invalidate: () => void) {
  const scene = root.querySelector<HTMLElement>(".illustration-walk");
  const city = scene?.querySelector<HTMLImageElement>(".illustration-walk-city img");
  if (!scene || !city) return null;

  let state: "idle" | "loading" | "ready" | "unavailable" = "idle";
  let request: AbortController | null = null;
  let timeout: ReturnType<typeof setTimeout> | undefined;
  let disposed = false;
  const urls = new Set<string>();

  const setState = (next: typeof state) => {
    state = next;
    scene.dataset.walkState = next;
  };
  const release = () => {
    city.removeAttribute("src");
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
      const response = await fetch(`/illustrations/manga-city${suffix}.webp`, {
        signal: controller.signal,
        cache: "force-cache",
      });
      if (!response.ok) throw new Error("City illustration unavailable");
      const blob = await response.blob();
      if (controller.signal.aborted || disposed) return;
      const url = URL.createObjectURL(blob);
      urls.add(url);
      city.src = url;
      await city.decode();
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
    draw({ scroll, start, end, height, mobile }: WalkView) {
      // No requests in the initial hero, nor before the next scene is near.
      if (state === "idle" && scroll > 80 && scroll > start - height * 0.75)
        void load(mobile);
      if (state !== "ready") return 0;
      const progress = clamp((scroll - start) / Math.max(180, height * 0.4));
      const blend = progress * progress * (3 - 2 * progress);
      const distance = Math.max(0, scroll - start);
      const journey = clamp(distance / Math.max(1, end - start));
      city.style.transform = `translate3d(${-journey * 6}%, 0, 0)`;
      scene.dataset.walkProgress = blend.toFixed(3);
      return blend;
    },
    suspend() {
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
    <div className="illustration-walk" data-walk-state="idle" data-walk-progress="0">
      <div className="illustration-walk-city">
        {/* Decorative assets are fetched only after the scroll/motion policy allows them. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img alt="" width={1600} height={800} decoding="async" />
      </div>
    </div>
  );
}
