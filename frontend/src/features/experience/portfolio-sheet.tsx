"use client";

import { Rotate3D } from "lucide-react";
import { motion, useSpring } from "motion/react";
import { useState, type PointerEvent } from "react";
import type { PublicProject } from "@/features/public-data/types";
import { useMotionPreference } from "./use-motion-preference";
import styles from "./portfolio-sheet.module.css";

const spring = { stiffness: 165, damping: 23, mass: 0.85 };
const disciplines = [
  { title: "ERP systems", detail: "Web & mobile development" },
  { title: "Brand identity", detail: "Art direction & graphic design" },
  { title: "Video production", detail: "Storytelling & motion graphics" },
];

// Static ink on the paper. Only the sheet transforms during interaction.
const engraving = (
  <svg viewBox="0 0 320 232" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden>
    {Array.from({ length: 84 }, (_, i) => {
      const t = (2 * Math.PI * i) / 84;
      const x = 160 + 93 * Math.cos(t);
      const y = 116 + 47 * Math.sin(t) - 23 * Math.sin(2 * t);
      return (
        <ellipse
          key={i}
          rx="61"
          ry="28"
          transform={`translate(${x.toFixed(2)} ${y.toFixed(2)}) rotate(${(i * 540 / 84 - 30).toFixed(2)})`}
        />
      );
    })}
  </svg>
);

export function PortfolioSheet({ name, monogram, projects }: {
  name: string;
  monogram: string;
  projects: PublicProject[];
}) {
  const [flipped, setFlipped] = useState(false);
  const motionAllowed = useMotionPreference();
  const rotateX = useSpring(0, spring);
  const rotateY = useSpring(0, spring);
  const entries = projects.length ? projects.slice(0, 3).map(project => ({
    title: project.title,
    detail: project.tags.slice(0, 3).join(" / ") || project.period,
  })) : disciplines;

  function tilt(event: PointerEvent<HTMLDivElement>) {
    if (!motionAllowed || event.pointerType !== "mouse") return;
    const rect = event.currentTarget.getBoundingClientRect();
    rotateX.set((0.5 - (event.clientY - rect.top) / rect.height) * 14);
    rotateY.set(((event.clientX - rect.left) / rect.width - 0.5) * 20);
  }

  function reset() {
    rotateX.set(0);
    rotateY.set(0);
  }

  return (
    <div
      className={`illustration-hero ${styles.stage}`}
      onPointerMove={tilt}
      onPointerLeave={reset}
      onPointerCancel={reset}
    >
      <motion.button
        type="button"
        className={styles.sheet}
        aria-label="Flip portfolio sheet"
        aria-pressed={flipped}
        aria-describedby="folio-content"
        onClick={() => setFlipped(value => !value)}
        style={motionAllowed ? { rotateX, rotateY } : undefined}
      >
        <span className={styles.paper} id="folio-content">
          <span className={styles.face} aria-hidden={flipped}>
            <span className={styles.masthead}>
              <strong>{monogram}</strong>
              <span>Design &amp; Engineering</span>
            </span>
            <span className={styles.title}>Portfolio</span>
            <span className={styles.art}>{engraving}</span>
            <span className={styles.signature}>{name}</span>
            <span className={styles.footer}>
              <span>01 / 02</span>
              <span>Flip sheet <Rotate3D /></span>
            </span>
          </span>
          <span className={`${styles.face} ${styles.reverse}`} aria-hidden={!flipped}>
            <span className={styles.masthead}>
              <strong>{monogram}</strong>
              <span>Portfolio</span>
            </span>
            <span className={styles.heading}>{projects.length ? "Selected work" : "Practice"}</span>
            <span className={styles.list}>
              {entries.map(({ title, detail }, index) => (
                <span key={index} className={styles.entry}>
                  <span>0{index + 1}</span>
                  <span><strong>{title}</strong>{detail && <span>{detail}</span>}</span>
                </span>
              ))}
            </span>
            <span className={styles.footer}>
              <span>02 / 02</span>
              <span>Back to cover <Rotate3D /></span>
            </span>
          </span>
        </span>
      </motion.button>
    </div>
  );
}
