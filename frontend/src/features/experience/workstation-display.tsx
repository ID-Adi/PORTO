"use client";

import { useId, useState, type ReactNode } from "react";
import { Pause, Play } from "lucide-react";
import { screenMesh, workstationPanels } from "./screen-projection";

const meshes = {
  debug: screenMesh(workstationPanels.debug),
  market: screenMesh(workstationPanels.market),
  laptop: screenMesh(workstationPanels.laptop),
};

function Screen({ name, children }: { name: keyof typeof workstationPanels; children: ReactNode }) {
  const id = useId();
  return (
    <g data-workstation-panel={name} clipPath={`url(#${id}-bounds)`}>
      <defs>
        <clipPath id={`${id}-bounds`}><polygon points={workstationPanels[name].corners.map(p => p.join(",")).join(" ")} /></clipPath>
        <g id={id} fill="white" fontFamily="monospace">{children}</g>
        {meshes[name].map((tile, index) => <clipPath key={index} id={`${id}-tile-${index}`}><polygon points={tile.points} /></clipPath>)}
      </defs>
      {meshes[name].map((tile, index) => (
        <g key={index} clipPath={`url(#${id}-tile-${index})`}><use href={`#${id}`} transform={tile.transform} /></g>
      ))}
    </g>
  );
}

// Screen coordinates are registered to the 1254px illustration, not the viewport.
// Static SVG content is also used on the scroll backdrop; only the hero may animate it.
export function WorkstationDisplay({ backdrop = false }: { backdrop?: boolean }) {
  const id = useId();
  return (
    <svg className={`workstation-screens${backdrop ? " workstation-screens-backdrop" : ""}`} viewBox="0 0 1254 1254" fill="none" aria-hidden="true" focusable="false">
      <defs><clipPath id={`${id}-glass`}><path d="M836 319L1190 292V516L1073 516L1069 521L1045 582L836 561Z" /></clipPath></defs>
      <Screen name="debug">
        <defs><clipPath id={`${id}-debug`}><rect x="10" y="48" width="300" height="112" /></clipPath></defs>
        <text x="12" y="24" fontSize="14" letterSpacing="2">DEBUG / session.ts</text>
        <path d="M12 36H306" stroke="white" strokeOpacity=".35" />
        <g clipPath={`url(#${id}-debug)`}>
          <g className="workstation-debug-reel">
            {[0, 1, 2, 3].map((step) => (
              <g key={step} transform={`translate(0 ${step * 112})`} fontSize="15">
                <text x="12" y="69" fillOpacity=".55">{step % 3 === 0 ? "01 / trace exception" : step % 3 === 1 ? "02 / apply patch" : "03 / verify build"}</text>
                <text x="12" y="95">{step % 3 === 0 ? "TypeError: data is undefined" : step % 3 === 1 ? "const items = data ?? [];" : "$ pnpm test --run"}</text>
                <text x="12" y="121">{step % 3 === 0 ? "> data.map(renderItem)" : step % 3 === 1 ? "return items.map(renderItem);" : "PASS / session.spec.ts"}</text>
                <text x="12" y="147" fillOpacity=".6">{step % 3 === 0 ? "at session.ts:42" : step % 3 === 1 ? "[patch] null guard added" : "0 errors / ready"}</text>
              </g>
            ))}
          </g>
        </g>
        <path d="M12 177H306" stroke="white" strokeOpacity=".35" />
        <text x="12" y="200" fontSize="13" fillOpacity=".65">TRACE → PATCH → VERIFY</text>
        <rect className="workstation-cursor" x="284" y="188" width="10" height="14" />
      </Screen>
      <g clipPath={`url(#${id}-glass)`}>
      <Screen name="market">
        <defs><clipPath id={`${id}-chart`}><rect x="14" y="47" width="316" height="106" /></clipPath></defs>
        <text x="12" y="24" fontSize="15" letterSpacing="1">BTC / USDT</text>
        <text x="269" y="24" fontSize="11" fillOpacity=".65">REPLAY</text>
        <path d="M12 36H337M14 74H330M14 108H330M14 142H330" stroke="white" strokeOpacity=".2" />
        <g clipPath={`url(#${id}-chart)`}>
          <g className="workstation-candles" stroke="white" strokeWidth="2" opacity=".5">
            {[112, 95, 102, 77, 88, 64, 75, 55, 70, 65, 83, 60].map((y, i) => (
              <g key={i} transform={`translate(${25 + i * 25} ${y})`}>
                <path d="M0 -9V29" />
                <rect x="-5" width="10" height="20" fill={i % 3 ? "white" : "black"} />
              </g>
            ))}
          </g>
          <path d="M16 127L41 111L66 117L91 92L116 101L141 77L166 89L191 65L216 81L241 74L266 96L291 77L326 58" fill="none" stroke="white" strokeOpacity=".25" strokeWidth="3" />
          <path className="workstation-market-trace" pathLength="1" d="M16 127L41 111L66 117L91 92L116 101L141 77L166 89L191 65L216 81L241 74L266 96L291 77L326 58" fill="none" stroke="white" strokeWidth="3" />
        </g>
        <text x="12" y="173" fontSize="11" fillOpacity=".6">MARKET DATA / PIPELINE</text>
        <path d="M37 193H188" stroke="white" strokeOpacity=".4" />
        {[12, 80, 148].map((x, i) => (
          <g key={x}>
            <rect x={x} y="182" width="60" height="24" fill="black" stroke="white" strokeOpacity=".7" />
            <text x={x + 6} y="198" fontSize="10">{["INGEST", "ANALYZE", "SIGNAL"][i]}</text>
          </g>
        ))}
        <circle className="workstation-pipeline-pulse" cx="15" cy="213" r="3" />
      </Screen>
      </g>
      <Screen name="laptop">
        <text x="8" y="19" fontSize="10">~/workspace</text>
        <path d="M8 29H115" stroke="white" strokeOpacity=".4" />
        <text x="8" y="49" fontSize="10">$ git diff</text>
        <text x="8" y="67" fontSize="9" fillOpacity=".7">+ guard(data)</text>
        <text x="8" y="85" fontSize="9" fillOpacity=".7">+ test(patch)</text>
        <path d="M8 103H83" stroke="white" strokeWidth="3" strokeOpacity=".5" />
      </Screen>
    </svg>
  );
}

export function WorkstationToggle() {
  const [paused, setPaused] = useState(false);
  return (
    <button type="button" className="workstation-toggle" aria-label={paused ? "Lanjutkan animasi layar" : "Jeda animasi layar"} aria-pressed={paused} onClick={() => setPaused(!paused)}>
      {paused ? <Play aria-hidden="true" /> : <Pause aria-hidden="true" />}
      <span>{paused ? "Lanjutkan layar" : "Jeda layar"}</span>
    </button>
  );
}
