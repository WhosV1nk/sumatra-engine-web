"use client";

import { createContext, useContext, useLayoutEffect, useMemo, useRef, type ReactNode } from "react";
import { TwinModeContext } from "./mode";
import { useReplay } from "@/lib/replayStore";
import * as THREE from "three";
import type { ThreeEvent } from "@react-three/fiber";
import { componentByNode, healthFor, useApp } from "@/lib/store";
import {
  DAMAGE_META,
  RISK_META,
  SENSOR_STATUS_META,
  SEVERITY_META,
  STATUS_META,
  worstSensorStatus,
} from "@/lib/status";

/**
 * A mapped region of the vehicle. Its `node` is the 3D node name from PRD §10.2;
 * the backend component registry maps node -> component_id, so selection is
 * driven by data, not hardcoded in the model.
 *
 * Overlays are applied by computing material props from (base colour, overlay,
 * state) on every render. The base colour is never mutated, so every overlay is
 * reversible (PRD §10.4).
 */

interface PartLook {
  overlayColor: THREE.Color | null;
  overlayStrength: number; // scales PartMaterial.overlayMix so healthy parts stay calm
  emissive: number; // 0..1 highlight
  emissiveColor: THREE.Color;
  ghost: boolean; // x-ray transparency for exterior panels
}

const PartCtx = createContext<PartLook>({
  overlayColor: null,
  overlayStrength: 1,
  emissive: 0,
  emissiveColor: new THREE.Color("#7aa2c8"),
  ghost: false,
});

const noRaycast = () => null;
const ACCENT = new THREE.Color("#7aa2c8");
// Healthy parts are tinted lightly so parts needing attention stand out.
const OVERLAY_STRENGTH = { normal: 0.5, attention: 1, degraded: 1, critical: 1, unknown: 0.6 } as const;

export function Part({
  node,
  exterior = false,
  children,
  onHoverPoint,
}: {
  node: string;
  exterior?: boolean;
  children: ReactNode;
  onHoverPoint?: (node: string | null, p?: THREE.Vector3) => void;
}) {
  const component = useApp((s) => componentByNode(s, node));
  const status = useApp((s) => (component ? healthFor(s, component.component_id)?.status : undefined));
  // Primitive string selector: re-renders only when the aggregate changes.
  const sensorStatus = useApp((s) =>
    component ? worstSensorStatus(component.sensor_ids.map((sid) => s.sensorStatus[sid])) : "none",
  );
  const worstAnomaly = useApp((s) => {
    if (!component) return "none";
    let worst = -1;
    for (const a of Object.values(s.anomalies)) {
      if (a.component_id !== component.component_id || (a.status !== "new" && a.status !== "active"))
        continue;
      worst = Math.max(worst, a.severity === "high" ? 2 : a.severity === "medium" ? 1 : 0);
    }
    return worst === 2 ? "high" : worst === 1 ? "medium" : worst === 0 ? "low" : "none";
  });
  const risk = useApp((s) =>
    component ? (s.maintenance?.component_risks[component.component_id] ?? "none") : "none",
  );
  const damage = useApp((s) =>
    component
      ? (s.activeIncident?.damage.find((d) => d.component_id === component.component_id)?.category ?? "none")
      : "none",
  );
  const twinMode = useContext(TwinModeContext);
  // replay: damage from the replayed incident, visible once the clock passes the impact
  const replayDamage = useReplay((s) => {
    if (twinMode !== "replay" || !component || !s.data) return "none";
    if (s.cursor * 1000 < s.data.damage_applied_offset_ms) return "none";
    return s.data.damage.find((d) => d.component_id === component.component_id)?.category ?? "none";
  });
  const replayOverlay = useReplay((s) => s.overlay);
  const liveOverlay = useApp((s) => s.overlay);
  const overlay = twinMode === "replay" ? replayOverlay : liveOverlay;
  const xray = useApp((s) => s.xray);
  const selectedId = useApp((s) => s.selectedComponentId);
  const hoveredId = useApp((s) => s.hoveredComponentId);
  const select = useApp((s) => s.selectComponent);
  const hover = useApp((s) => s.hoverComponent);

  const id = component?.component_id;
  const selectable = !!id;
  const isSelected = !!id && id === selectedId;
  const isHovered = !!id && id === hoveredId;
  const ghost = exterior && xray && !isSelected;
  const interactive = selectable && !ghost;

  const look = useMemo<PartLook>(() => {
    // Unmapped geometry (e.g. the body shell) keeps its base colour under overlays.
    let overlayColor: THREE.Color | null = null;
    let overlayStrength = 1;
    if (selectable && overlay === "health") {
      overlayColor = new THREE.Color(STATUS_META[status ?? "unknown"].hex);
      overlayStrength = OVERLAY_STRENGTH[status ?? "unknown"];
    } else if (selectable && overlay === "damage") {
      const cat = twinMode === "replay" ? replayDamage : damage;
      overlayColor = new THREE.Color(DAMAGE_META[cat].hex);
      overlayStrength = cat === "none" ? 0.6 : 1;
    } else if (selectable && overlay === "risk") {
      overlayColor = new THREE.Color(risk === "none" ? "#3a4048" : RISK_META[risk].hex);
      overlayStrength = risk === "none" ? 0.6 : risk === "low" ? 0.5 : 1;
    } else if (selectable && overlay === "anomaly") {
      overlayColor = new THREE.Color(worstAnomaly === "none" ? "#3a4048" : SEVERITY_META[worstAnomaly].hex);
      overlayStrength = worstAnomaly === "none" ? 0.6 : 1;
    } else if (selectable && overlay === "sensor") {
      overlayColor = new THREE.Color(SENSOR_STATUS_META[sensorStatus].hex);
      overlayStrength = sensorStatus === "none" ? 0.7 : 0.9;
    }
    return {
      overlayColor,
      overlayStrength,
      emissive: isSelected ? 0.55 : isHovered ? 0.25 : 0,
      emissiveColor: isSelected || !overlayColor ? ACCENT : overlayColor,
      ghost,
    };
  }, [
    overlay,
    status,
    sensorStatus,
    worstAnomaly,
    risk,
    damage,
    replayDamage,
    twinMode,
    isSelected,
    isHovered,
    ghost,
    selectable,
  ]);

  // Ghosted (x-ray) panels must not swallow clicks meant for internal components.
  const group = useRef<THREE.Group>(null);
  useLayoutEffect(() => {
    group.current?.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        (o as THREE.Mesh).raycast = ghost ? noRaycast : THREE.Mesh.prototype.raycast;
      }
    });
  }, [ghost, children]);

  // R3F only raycasts objects that have handlers, so solid-but-unmapped geometry
  // (the body shell) needs a blocking handler to occlude parts behind it.
  const blocker = {
    onClick: (e: ThreeEvent<MouseEvent>) => e.stopPropagation(),
    onPointerOver: (e: ThreeEvent<PointerEvent>) => {
      e.stopPropagation();
      document.body.style.cursor = "";
    },
  };

  const handlers = ghost
    ? {}
    : !interactive
      ? blocker
      : {
          onClick: (e: ThreeEvent<MouseEvent>) => {
            e.stopPropagation();
            if (e.delta > 4) return; // ignore clicks that were really orbit drags
            select(id!);
          },
          onPointerOver: (e: ThreeEvent<PointerEvent>) => {
            e.stopPropagation();
            hover(id!);
            onHoverPoint?.(node, e.point.clone());
            document.body.style.cursor = "pointer";
          },
          onPointerOut: () => {
            hover(null);
            onHoverPoint?.(null);
            document.body.style.cursor = "";
          },
        };

  return (
    <PartCtx.Provider value={look}>
      <group ref={group} name={node} userData={{ componentId: id ?? null }} {...handlers}>
        {children}
      </group>
    </PartCtx.Provider>
  );
}

/** Material that honours the enclosing Part's overlay/highlight/x-ray state. */
export function PartMaterial({
  base,
  metalness = 0.3,
  roughness = 0.55,
  opacity = 1,
  overlayMix = 0.8,
}: {
  base: string;
  metalness?: number;
  roughness?: number;
  opacity?: number;
  overlayMix?: number;
}) {
  const look = useContext(PartCtx);
  const color = useMemo(() => {
    const c = new THREE.Color(base);
    return look.overlayColor ? c.lerp(look.overlayColor, overlayMix * look.overlayStrength) : c;
  }, [base, look.overlayColor, look.overlayStrength, overlayMix]);

  const finalOpacity = look.ghost ? Math.min(opacity, 0.1) : opacity;
  const transparent = finalOpacity < 1;
  return (
    <meshStandardMaterial
      // three compiles an OPAQUE define into the shader, so toggling transparency
      // needs a fresh material rather than a prop update.
      key={transparent ? "transparent" : "opaque"}
      color={color}
      metalness={metalness}
      roughness={roughness}
      emissive={look.emissiveColor}
      emissiveIntensity={look.emissive}
      transparent={transparent}
      opacity={finalOpacity}
      depthWrite={!transparent}
    />
  );
}
