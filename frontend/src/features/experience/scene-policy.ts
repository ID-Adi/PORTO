export type SceneQuality = "static" | "low" | "high";
export type SceneSignals = {
  online: boolean;
  reducedMotion: boolean;
  webgl: boolean;
  mobile: boolean;
  saveData?: boolean;
  effectiveType?: string;
};

export function chooseSceneQuality(signals: SceneSignals): SceneQuality {
  if (
    !signals.online ||
    signals.reducedMotion ||
    !signals.webgl ||
    signals.saveData ||
    ["slow-2g", "2g", "3g"].includes(signals.effectiveType ?? "")
  )
    return "static";
  return signals.mobile || !signals.effectiveType ? "low" : "high";
}

export function evaluateFrameWindow(
  frameMs: number,
  quality: SceneQuality,
): SceneQuality {
  if (frameMs <= 33 || quality === "static") return quality;
  return quality === "high" ? "low" : "static";
}
