"use client";

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { Canvas, useThree } from "@react-three/fiber";
import { CameraControls, ContactShadows, Grid, Html } from "@react-three/drei";
import { useApp } from "@/lib/store";
import { CAMERA_PRESETS } from "./camera";
import { VehicleModel } from "./VehicleModel";
import { ReplayRig } from "./ReplayRig";
import { TwinModeContext, type TwinMode } from "./mode";

const VEHICLE_RADIUS = 2.5; // bounding sphere of the vehicle, metres

function CameraRig() {
  const ref = useRef<CameraControls>(null);
  const view = useApp((s) => s.cameraView);
  const nonce = useApp((s) => s.cameraNonce);
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  const aspect = useThree((s) => (s.size.height > 0 ? s.size.width / s.size.height : 1));
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const p = CAMERA_PRESETS[view];
    const interior = view === "interior";
    c.minDistance = interior ? 0.05 : 2.5;
    c.maxDistance = interior ? 3 : 18;
    const target = new THREE.Vector3(...p.target);
    const pos = new THREE.Vector3(...p.pos);
    if (!interior) {
      // Keep the whole vehicle in frame whatever the viewport aspect.
      const vHalf = THREE.MathUtils.degToRad(camera.fov / 2);
      const hHalf = Math.atan(Math.tan(vHalf) * aspect);
      const fit = VEHICLE_RADIUS / Math.sin(Math.min(vHalf, hHalf));
      const offset = pos.clone().sub(target);
      pos.copy(target).add(offset.setLength(Math.max(offset.length(), fit)));
    }
    void c.setLookAt(pos.x, pos.y, pos.z, target.x, target.y, target.z, true);
    // aspect deliberately excluded: resizing should not yank the user's camera.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, nonce, camera]);
  return <CameraControls ref={ref} makeDefault maxPolarAngle={Math.PI / 2 - 0.02} smoothTime={0.35} />;
}

function HoverLabel({ point }: { point: THREE.Vector3 | null }) {
  const hoveredId = useApp((s) => s.hoveredComponentId);
  const comp = useApp((s) => s.components.find((c) => c.component_id === hoveredId));
  if (!point || !comp) return null;
  return (
    <Html position={point} style={{ pointerEvents: "none" }} zIndexRange={[20, 0]}>
      <div className="translate-x-3 -translate-y-1/2 rounded border border-line-strong bg-surface-elevated/95 px-2 py-1 text-[11px] whitespace-nowrap shadow-lg">
        <div className="font-medium text-fg">{comp.name}</div>
        <div className="num text-fg-3">{comp.component_id}</div>
      </div>
    </Html>
  );
}

export default function VehicleCanvas({
  interactive = true,
  mode = "live",
}: {
  interactive?: boolean;
  mode?: TwinMode;
}) {
  const [hoverPoint, setHoverPoint] = useState<THREE.Vector3 | null>(null);
  const ground = useRef<THREE.Mesh>(null);
  const select = useApp((s) => s.selectComponent);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && select(null);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.cursor = "";
    };
  }, [select]);

  return (
    <Canvas
      shadows={false}
      dpr={[1, 2]}
      camera={{ position: CAMERA_PRESETS.iso.pos, fov: 38, near: 0.02, far: 100 }}
      gl={{ antialias: true }}
      onCreated={({ gl }) => {
        gl.toneMapping = THREE.ACESFilmicToneMapping;
      }}
      style={{ pointerEvents: interactive ? "auto" : "none" }}
      aria-label="3D vehicle digital twin"
    >
      <color attach="background" args={["#0d0f12"]} />
      <fog attach="fog" args={["#0d0f12", 12, 28]} />
      <hemisphereLight args={["#cfd8e3", "#1a1d22", 0.9]} />
      <directionalLight position={[6, 8, 4]} intensity={1.6} />
      <directionalLight position={[-6, 4, -5]} intensity={0.6} color="#9fb4cc" />
      <directionalLight position={[0, 3, 8]} intensity={0.35} />

      <TwinModeContext.Provider value={mode}>
        {mode === "replay" ? (
          <ReplayRig ground={ground}>
            <VehicleModel onHoverPoint={(_, p) => setHoverPoint(p ?? null)} />
          </ReplayRig>
        ) : (
          <VehicleModel onHoverPoint={(_, p) => setHoverPoint(p ?? null)} />
        )}
      </TwinModeContext.Provider>
      <HoverLabel point={hoverPoint} />

      <ContactShadows position={[0, 0.001, 0]} opacity={0.55} scale={9} blur={2.4} far={2} resolution={512} />
      <Grid
        ref={ground}
        position={[0, 0, 0]}
        args={[30, 30]}
        cellSize={0.5}
        cellThickness={0.5}
        cellColor="#1d2128"
        sectionSize={2.5}
        sectionThickness={0.9}
        sectionColor="#2a303a"
        fadeDistance={22}
        fadeStrength={1.5}
        infiniteGrid
      />
      {interactive && <CameraRig />}
    </Canvas>
  );
}
