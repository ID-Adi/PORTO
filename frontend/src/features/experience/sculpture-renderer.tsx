"use client";

import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef, type RefObject } from "react";
import {
  BoxGeometry,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
} from "three";
import { evaluateFrameWindow, type SceneQuality } from "./scene-policy";

export type SculptureRendererProps = {
  root: RefObject<HTMLDivElement | null>;
  scroll: RefObject<number>;
  expanded: boolean;
  variant: "monogram" | "journal";
  quality: SceneQuality;
  active: boolean;
  onReady: () => void;
  onFailure: () => void;
};

const glyphs = [
  ["11110", "10001", "10001", "11110", "10000", "10000", "10000"],
  ["01110", "10001", "10001", "11111", "10001", "10001", "10001"],
  ["10001", "10001", "10001", "10101", "10101", "11011", "10001"],
  ["01110", "10001", "10001", "11111", "10001", "10001", "10001"],
];
const letters = glyphs.flatMap((rows, letter) =>
  rows.flatMap((row, y) =>
    [...row].flatMap((value, x) =>
      value === "1"
        ? [[(letter * 6 + x - 11) * 0.14, (3 - y) * 0.14, 0.12]]
        : [],
    ),
  ),
);

function Scene(props: SculptureRendererProps) {
  const { invalidate, gl, setDpr, camera, size } = useThree();
  const group = useRef<Group>(null);
  const plates = useRef<(Mesh | null)[]>([]);
  const pixels = useRef<InstancedMesh>(null);
  const currentProps = useRef(props);
  const animationUntil = useRef(0);
  const pointer = useRef({ x: 0, y: 0 });
  const initialized = useRef(false);
  const readyFrame = useRef(0);
  const continuous = useRef(false);
  const costs = useRef({
    elapsed: 0,
    samples: 0,
    total: 0,
    // First slow window lowers DPR even when the scene starts at mobile quality.
    quality: "high" as SceneQuality,
  });
  const materials = useMemo(
    () => ({
      plate: new MeshStandardMaterial({
        color: "#d4d4d4",
        metalness: 0.28,
        roughness: 0.65,
      }),
      base: new MeshStandardMaterial({
        color: "#4b4b4b",
        metalness: 0.4,
        roughness: 0.5,
      }),
      ink: new MeshStandardMaterial({ color: "#171717", roughness: 0.8 }),
    }),
    [],
  );
  const pixelGeometry = useMemo(() => new BoxGeometry(0.133, 0.133, 0.1), []);
  useEffect(() => {
    costs.current = {
      elapsed: 0,
      samples: 0,
      total: 0,
      quality: "high",
    };
  }, [props.quality]);
  useEffect(() => {
    // R3F exposes an imperative Three.js camera, not immutable React state.
    // eslint-disable-next-line react-hooks/immutability
    camera.zoom = Math.min(size.width / 5.8, size.height / 4.2);
    camera.updateProjectionMatrix();
    invalidate();
  }, [camera, invalidate, size.width, size.height]);
  useEffect(() => {
    currentProps.current = props;
    if (props.active) {
      animationUntil.current = performance.now() + 550;
      invalidate();
    }
  }, [props, invalidate]);
  useEffect(() => {
    const root = props.root.current;
    const finePointer = matchMedia("(hover: hover) and (pointer: fine)");
    const move = (event: PointerEvent) => {
      if (!finePointer.matches || !currentProps.current.active || !root) return;
      const rect = root.getBoundingClientRect();
      pointer.current = {
        x: (event.clientX - rect.left) / rect.width - 0.5,
        y: (event.clientY - rect.top) / rect.height - 0.5,
      };
      wake();
    };
    const wake = () => {
      animationUntil.current = performance.now() + 550;
      if (currentProps.current.active) invalidate();
    };
    const reset = () => {
      pointer.current = { x: 0, y: 0 };
      wake();
    };
    const theme = () => {
      const dark = document.documentElement.classList.contains("dark");
      materials.plate.color.set(dark ? "#626262" : "#dedede");
      materials.base.color.set(dark ? "#242424" : "#656565");
      materials.ink.color.set(dark ? "#f5f5f5" : "#151515");
      wake();
    };
    const loss = (event: Event) => {
      event.preventDefault();
      currentProps.current.onFailure();
    };
    gl.domElement.addEventListener("webglcontextlost", loss);
    root?.addEventListener("pointermove", move);
    root?.addEventListener("pointerleave", reset);
    root?.addEventListener("sculpture-progress", wake);
    const observer = new MutationObserver(theme);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class"],
    });
    theme();
    return () => {
      observer.disconnect();
      gl.domElement.removeEventListener("webglcontextlost", loss);
      root?.removeEventListener("pointermove", move);
      root?.removeEventListener("pointerleave", reset);
      root?.removeEventListener("sculpture-progress", wake);
    };
  }, [gl, invalidate, materials, props.root]);
  useEffect(() => {
    if (pixels.current) {
      letters.forEach(([x, y, z], index) =>
        pixels.current!.setMatrixAt(
          index,
          new Matrix4().makeTranslation(x, y, z),
        ),
      );
      pixels.current.instanceMatrix.needsUpdate = true;
    }
    invalidate();
    return () => {
      cancelAnimationFrame(readyFrame.current);
      Object.values(materials).forEach((material) => material.dispose());
      pixelGeometry.dispose();
    };
  }, [invalidate, materials, pixelGeometry]);

  useFrame((_state, delta) => {
    const { active, expanded, scroll, onReady, onFailure } =
      currentProps.current;
    if (!active || document.hidden || !group.current) {
      continuous.current = false;
      return;
    }
    const progress = Math.max(expanded ? 1 : 0, scroll.current);
    const lerp = Math.min(1, delta * 12);
    group.current.rotation.x +=
      (-0.68 + pointer.current.y * 0.18 - group.current.rotation.x) * lerp;
    group.current.rotation.y +=
      (-0.4 + pointer.current.x * 0.22 - group.current.rotation.y) * lerp;
    group.current.rotation.z = -0.12;
    plates.current.forEach((plate, index) => {
      if (plate)
        plate.position.z +=
          ((index - 1) * (0.22 + progress * 0.65) - plate.position.z) * lerp;
    });
    if (pixels.current && plates.current[2])
      pixels.current.position.z = plates.current[2].position.z;
    if (!initialized.current) {
      initialized.current = true;
      readyFrame.current = requestAnimationFrame(onReady);
    }
    if (currentProps.current.root.current && gl.info.render.calls) {
      currentProps.current.root.current.dataset.sceneDrawCalls = String(
        gl.info.render.calls,
      );
      currentProps.current.root.current.dataset.sceneTriangles = String(
        gl.info.render.triangles,
      );
    }
    // Only sample consecutive requested frames. A long idle gap is not a slow GPU,
    // but a slow frame while rendering must still count even if it exceeds 100 ms.
    if (continuous.current) {
      const cost = costs.current;
      cost.elapsed += delta;
      cost.total += delta * 1000;
      cost.samples++;
      if (cost.elapsed >= 2) {
        const next = evaluateFrameWindow(
          cost.total / cost.samples,
          cost.quality,
        );
        if (next === "static") {
          onFailure();
          return;
        }
        if (next !== cost.quality) setDpr(0.75);
        cost.quality = next;
        cost.elapsed = 0;
        cost.total = 0;
        cost.samples = 0;
      }
    } else {
      costs.current.elapsed = 0;
      costs.current.total = 0;
      costs.current.samples = 0;
    }
    continuous.current = performance.now() < animationUntil.current;
    if (continuous.current) invalidate();
  });

  return (
    <>
      <hemisphereLight args={["#ffffff", "#666666", 2.4]} />
      <directionalLight position={[-3, 5, 6]} intensity={3} />
      <group ref={group} rotation={[-0.68, -0.4, -0.12]}>
        {[0, 1, 2].map((index) => (
          <mesh
            key={index}
            ref={(node) => {
              plates.current[index] = node;
            }}
            material={index === 2 ? materials.plate : materials.base}
            position={[0, 0, (index - 1) * 0.22]}
          >
            <boxGeometry args={[4.3, 2.8, 0.09]} />
          </mesh>
        ))}
        <instancedMesh
          ref={pixels}
          args={[pixelGeometry, materials.ink, letters.length]}
          frustumCulled={false}
        />
        {props.variant === "journal" &&
          [0, 1, 2].map((index) => (
            <mesh
              key={index}
              position={[0, -0.95 + index * 0.12, 0.29]}
              material={materials.ink}
            >
              <boxGeometry args={[2.8 - index * 0.4, 0.025, 0.02]} />
            </mesh>
          ))}
      </group>
    </>
  );
}

export function SculptureRenderer(props: SculptureRendererProps) {
  return (
    <div className="sculpture-canvas" aria-hidden="true">
      <Canvas
        orthographic
        camera={{ position: [0, 0, 10], zoom: 75 }}
        dpr={props.quality === "high" ? Math.min(devicePixelRatio, 1.5) : 1}
        frameloop="demand"
        gl={{
          alpha: true,
          antialias: props.quality === "high",
          powerPreference: "low-power",
        }}
        onCreated={({ camera, size }) => {
          camera.zoom = Math.min(size.width / 5.8, size.height / 4.2);
          camera.updateProjectionMatrix();
        }}
      >
        <Scene {...props} />
      </Canvas>
    </div>
  );
}
