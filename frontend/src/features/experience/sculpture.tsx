"use client";

import {
  Component,
  useEffect,
  useRef,
  useState,
  type ComponentType,
  type ReactNode,
} from "react";
import { Layers2, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useHasMounted } from "@/hooks/use-has-mounted";
import { SculptureFallback } from "./sculpture-fallback";
import { chooseSceneQuality, type SceneQuality } from "./scene-policy";
import type { SculptureRendererProps } from "./sculpture-renderer";

type Connection = EventTarget & { saveData?: boolean; effectiveType?: string };
let sessionFallback = false;

class SceneBoundary extends Component<
  { children: ReactNode; onFailure: () => void },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch() {
    this.props.onFailure();
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

export function Sculpture({
  variant = "monogram",
  compact = false,
}: {
  variant?: "monogram" | "journal";
  compact?: boolean;
}) {
  const interactive = useHasMounted();
  const root = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [state, setState] = useState<"static" | "loading" | "ready">("static");
  const [quality, setQuality] = useState<SceneQuality>("static");
  const [active, setActive] = useState(false);
  const [Renderer, setRenderer] =
    useState<ComponentType<SculptureRendererProps> | null>(null);
  const generation = useRef(0);
  const ready = useRef(false);
  const scroll = useRef(0);
  const failure = () => {
    sessionFallback = true;
    generation.current += 1;
    ready.current = false;
    setRenderer(null);
    setState("static");
    setQuality("static");
  };

  useEffect(() => {
    const element = root.current;
    if (!element) return;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    const mobile = matchMedia("(max-width: 767px), (pointer: coarse)");
    const connection = (navigator as Navigator & { connection?: Connection })
      .connection;
    let visible = false;
    let loading = false;
    let blocked = false;
    let timer = 0;
    let idle = 0;
    let frame = 0;
    const update = () => {
      const next = sessionFallback
        ? "static"
        : chooseSceneQuality({
            online: navigator.onLine,
            reducedMotion: reduced.matches,
            webgl: typeof WebGL2RenderingContext !== "undefined",
            mobile: mobile.matches,
            saveData: connection?.saveData,
            effectiveType: connection?.effectiveType,
          });
      setActive(visible && !document.hidden && next !== "static");
      if (next === "static") {
        generation.current += 1;
        loading = false;
        ready.current = false;
        clearTimeout(timer);
        clearTimeout(idle);
        setRenderer(null);
        setQuality("static");
        setState("static");
        element.style.setProperty("--scroll-progress", "0");
        return;
      }
      if (ready.current) {
        setQuality((current) => (current === "low" ? "low" : next));
        return;
      }
      if (!visible || document.hidden || loading || blocked) return;
      loading = true;
      const id = ++generation.current;
      // A separate import boundary prevents the renderer from entering initial page scripts.
      idle = window.setTimeout(() => {
        if (id !== generation.current) return;
        if (!visible || document.hidden) {
          loading = false;
          return;
        }
        setState("loading");
        timer = window.setTimeout(() => {
          if (id !== generation.current || ready.current) return;
          blocked = true;
          generation.current += 1;
          setRenderer(null);
          setState("static");
        }, 6000);
        import("./sculpture-renderer")
          .then((module) => {
            if (id !== generation.current) return;
            setQuality(next);
            setRenderer(() => module.SculptureRenderer);
          })
          .catch(() => {
            if (id !== generation.current) return;
            blocked = true;
            clearTimeout(timer);
            setState("static");
          });
      }, 1200);
    };
    const updateScroll = () => {
      frame = 0;
      if (!visible || document.hidden || reduced.matches) return;
      const bounds = element.getBoundingClientRect();
      scroll.current = Math.max(
        0,
        Math.min(1, -bounds.top / Math.max(bounds.height, 1)),
      );
      element.style.setProperty("--scroll-progress", String(scroll.current));
      element.dispatchEvent(new Event("sculpture-progress"));
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(updateScroll);
    };
    const observer = new IntersectionObserver(
      (entries) => {
        visible = entries[0].isIntersecting;
        update();
        onScroll();
      },
      { threshold: 0.05 },
    );
    observer.observe(element);
    reduced.addEventListener("change", update);
    mobile.addEventListener("change", update);
    connection?.addEventListener("change", update);
    document.addEventListener("visibilitychange", update);
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      generation.current += 1;
      ready.current = false;
      clearTimeout(timer);
      clearTimeout(idle);
      cancelAnimationFrame(frame);
      observer.disconnect();
      reduced.removeEventListener("change", update);
      mobile.removeEventListener("change", update);
      connection?.removeEventListener("change", update);
      document.removeEventListener("visibilitychange", update);
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, []);

  return (
    <div
      ref={root}
      className={`sculpture ${compact ? "sculpture-compact" : ""}`}
      data-scene-state={state}
      data-scene-expanded={expanded}
    >
      <div className="sculpture-coordinate" aria-hidden="true">
        <span>FIG. {variant === "monogram" ? "01" : "02"}</span>
        <span>FORM / PERSPECTIVE</span>
      </div>
      <div className="sculpture-stage">
        <SculptureFallback variant={variant} expanded={expanded} />
        {Renderer && quality !== "static" && (
          <SceneBoundary onFailure={failure}>
            <Renderer
              root={root}
              scroll={scroll}
              expanded={expanded}
              variant={variant}
              quality={quality}
              active={active}
              onReady={() => {
                ready.current = true;
                setState("ready");
              }}
              onFailure={failure}
            />
          </SceneBoundary>
        )}
      </div>
      <div className="sculpture-controls">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={!interactive}
          aria-pressed={expanded}
          onClick={() => setExpanded((value) => !value)}
        >
          <Layers2 data-icon="inline-start" />
          Lihat lapisan
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={!interactive}
          aria-label="Reset"
          onClick={() => {
            setExpanded(false);
            scroll.current = 0;
            root.current?.style.setProperty("--scroll-progress", "0");
            root.current?.dispatchEvent(new Event("sculpture-progress"));
          }}
        >
          <RotateCcw data-icon="inline-start" />
          Reset
        </Button>
        <span className="sculpture-axis" aria-hidden="true">
          X — Y — Z
        </span>
      </div>
    </div>
  );
}
