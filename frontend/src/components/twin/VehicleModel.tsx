"use client";

import { useMemo } from "react";
import * as THREE from "three";
import { RoundedBox } from "@react-three/drei";
import { Part, PartMaterial } from "./Part";

/**
 * Procedural placeholder vehicle (Sprint 1).
 *
 * Coordinate system: +X forward, +Y up, +Z vehicle right; metres; origin on the
 * ground under the vehicle centre. Node names follow PRD §10.2 so a Blender GLB
 * exported with the same names can replace this file without touching the
 * mapping, selection or overlay code. See docs/component-mapping.md.
 */

const PAINT = "#8c96a3";
const TRIM = "#2a2f36";
const METAL = "#a9b0b8";
const RUBBER = "#1a1c1f";
const GLASS = "#5b7a95";

const L = { wheelR: 0.34, wheelX: 1.35, wheelZ: 0.78, archR: 0.42, halfW: 0.88 };

type HoverFn = (node: string | null, p?: THREE.Vector3) => void;

function useExtrude(shape: THREE.Shape, depth: number, bevel = 0.03) {
  return useMemo(() => {
    const g = new THREE.ExtrudeGeometry(shape, {
      depth,
      bevelEnabled: true,
      bevelThickness: bevel,
      bevelSize: bevel,
      bevelSegments: 3,
      curveSegments: 24,
    });
    g.translate(0, 0, -depth / 2);
    g.computeVertexNormals();
    return g;
  }, [shape, depth, bevel]);
}

/** Cylinder spanning two points. */
function Rod({ from, to, r }: { from: [number, number, number]; to: [number, number, number]; r: number }) {
  const { pos, quat, len } = useMemo(() => {
    const a = new THREE.Vector3(...from);
    const b = new THREE.Vector3(...to);
    const dir = b.clone().sub(a);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
    return { pos: a.add(b).multiplyScalar(0.5), quat: q, len: dir.length() };
  }, [from, to]);
  return (
    <mesh position={pos} quaternion={quat}>
      <cylinderGeometry args={[r, r, len, 12]} />
      <PartMaterial base={METAL} metalness={0.7} roughness={0.35} />
    </mesh>
  );
}

const CORNERS: { key: string; x: number; z: number }[] = [
  { key: "front_left", x: L.wheelX, z: -L.wheelZ },
  { key: "front_right", x: L.wheelX, z: L.wheelZ },
  { key: "rear_left", x: -L.wheelX, z: -L.wheelZ },
  { key: "rear_right", x: -L.wheelX, z: L.wheelZ },
];

function BodyShell({ onHoverPoint }: { onHoverPoint: HoverFn }) {
  const shape = useMemo(() => {
    const s = new THREE.Shape();
    const y0 = 0.36;
    s.moveTo(-2.02, y0);
    s.lineTo(-L.wheelX - L.archR, y0);
    s.absarc(-L.wheelX, L.wheelR, L.archR, Math.PI, 0, true);
    s.lineTo(L.wheelX - L.archR, y0);
    s.absarc(L.wheelX, L.wheelR, L.archR, Math.PI, 0, true);
    s.lineTo(2.02, y0);
    s.lineTo(2.04, 0.74);
    s.lineTo(1.0, 0.86); // under the hood
    s.lineTo(0.95, 0.96);
    s.lineTo(-1.55, 0.99); // beltline
    s.lineTo(-2.02, 0.93); // rear deck
    s.closePath();
    return s;
  }, []);
  const geom = useExtrude(shape, L.halfW * 2 - 0.06);
  return (
    <Part node="body_shell" exterior onHoverPoint={onHoverPoint}>
      <mesh geometry={geom}>
        <PartMaterial base={PAINT} metalness={0.55} roughness={0.38} />
      </mesh>
    </Part>
  );
}

function Hood({ onHoverPoint }: { onHoverPoint: HoverFn }) {
  const tilt = Math.atan2(0.86 - 0.74, 1.0 - 2.04);
  return (
    <Part node="hood" exterior onHoverPoint={onHoverPoint}>
      <RoundedBox
        args={[1.08, 0.04, 1.66]}
        radius={0.015}
        position={[1.52, 0.835, 0]}
        rotation={[0, 0, tilt + Math.PI]}
      >
        <PartMaterial base={PAINT} metalness={0.55} roughness={0.35} />
      </RoundedBox>
    </Part>
  );
}

function Cabin({ onHoverPoint }: { onHoverPoint: HoverFn }) {
  const shape = useMemo(() => {
    const s = new THREE.Shape();
    s.moveTo(0.95, 0.97);
    s.lineTo(0.12, 1.4);
    s.lineTo(-1.02, 1.4);
    s.lineTo(-1.62, 0.99);
    s.closePath();
    return s;
  }, []);
  const glass = useExtrude(shape, 1.48, 0.02);
  const seats: [number, number][] = [
    [0.05, -0.38],
    [0.05, 0.38],
    [-0.85, -0.38],
    [-0.85, 0.38],
  ];
  return (
    <Part node="cabin" exterior onHoverPoint={onHoverPoint}>
      <mesh geometry={glass}>
        <PartMaterial base={GLASS} metalness={0.1} roughness={0.08} opacity={0.42} overlayMix={0.55} />
      </mesh>
      {seats.map(([x, z]) => (
        <group key={`${x}${z}`} position={[x, 0, z]}>
          <RoundedBox args={[0.5, 0.12, 0.48]} radius={0.04} position={[0, 0.55, 0]}>
            <PartMaterial base={TRIM} roughness={0.9} metalness={0} />
          </RoundedBox>
          <RoundedBox
            args={[0.12, 0.6, 0.48]}
            radius={0.04}
            position={[-0.24, 0.86, 0]}
            rotation={[0, 0, 0.12]}
          >
            <PartMaterial base={TRIM} roughness={0.9} metalness={0} />
          </RoundedBox>
        </group>
      ))}
    </Part>
  );
}

function Roof({ onHoverPoint }: { onHoverPoint: HoverFn }) {
  return (
    <Part node="roof" exterior onHoverPoint={onHoverPoint}>
      <RoundedBox args={[1.2, 0.04, 1.5]} radius={0.015} position={[-0.45, 1.43, 0]}>
        <PartMaterial base={PAINT} metalness={0.55} roughness={0.35} />
      </RoundedBox>
    </Part>
  );
}

function Bumper({ node, x, onHoverPoint }: { node: string; x: number; onHoverPoint: HoverFn }) {
  return (
    <Part node={node} exterior onHoverPoint={onHoverPoint}>
      <RoundedBox args={[0.2, 0.3, 1.82]} radius={0.07} position={[x, 0.5, 0]}>
        <PartMaterial base={TRIM} metalness={0.2} roughness={0.6} />
      </RoundedBox>
    </Part>
  );
}

function Wheel({ corner, onHoverPoint }: { corner: (typeof CORNERS)[number]; onHoverPoint: HoverFn }) {
  return (
    <Part node={`${corner.key}_wheel`} onHoverPoint={onHoverPoint}>
      <group position={[corner.x, L.wheelR, corner.z]} rotation={[Math.PI / 2, 0, 0]}>
        <mesh>
          <cylinderGeometry args={[L.wheelR, L.wheelR, 0.24, 32]} />
          <PartMaterial base={RUBBER} roughness={0.95} metalness={0} overlayMix={0.65} />
        </mesh>
        <mesh position={[0, corner.z > 0 ? 0.005 : -0.005, 0]}>
          <cylinderGeometry args={[0.22, 0.22, 0.245, 24]} />
          <PartMaterial base={METAL} metalness={0.8} roughness={0.3} />
        </mesh>
      </group>
    </Part>
  );
}

function BrakeSystem({ onHoverPoint }: { onHoverPoint: HoverFn }) {
  return (
    <Part node="brake_system" onHoverPoint={onHoverPoint}>
      {CORNERS.map((c) => {
        const z = c.z - Math.sign(c.z) * 0.15;
        return (
          <group key={c.key}>
            <mesh position={[c.x, L.wheelR, z]} rotation={[Math.PI / 2, 0, 0]}>
              <cylinderGeometry args={[0.19, 0.19, 0.025, 24]} />
              <PartMaterial base={METAL} metalness={0.85} roughness={0.25} />
            </mesh>
            <mesh position={[c.x + 0.12, L.wheelR + 0.1, z]}>
              <boxGeometry args={[0.1, 0.12, 0.06]} />
              <PartMaterial base="#9b3b34" metalness={0.3} roughness={0.5} />
            </mesh>
          </group>
        );
      })}
      {/* master cylinder at the firewall */}
      <mesh position={[0.98, 0.72, -0.45]} rotation={[0, 0, Math.PI / 2]}>
        <cylinderGeometry args={[0.05, 0.05, 0.2, 12]} />
        <PartMaterial base={METAL} />
      </mesh>
    </Part>
  );
}

function Suspension({ onHoverPoint }: { onHoverPoint: HoverFn }) {
  return (
    <Part node="suspension_system" onHoverPoint={onHoverPoint}>
      {CORNERS.map((c) => {
        const z = c.z - Math.sign(c.z) * 0.3;
        return (
          <group key={c.key} position={[c.x, 0, z]}>
            <Rod from={[0, L.wheelR, 0]} to={[0, 0.82, 0]} r={0.025} />
            {[0.45, 0.52, 0.59, 0.66, 0.73].map((y) => (
              <mesh key={y} position={[0, y, 0]} rotation={[Math.PI / 2, 0, 0]}>
                <torusGeometry args={[0.065, 0.012, 8, 20]} />
                <PartMaterial base="#c9a227" metalness={0.5} roughness={0.4} />
              </mesh>
            ))}
            {/* lower control arm */}
            <Rod from={[0, L.wheelR, 0]} to={[0, 0.3, -Math.sign(c.z) * 0.32]} r={0.02} />
          </group>
        );
      })}
    </Part>
  );
}

function Steering({ onHoverPoint }: { onHoverPoint: HoverFn }) {
  return (
    <Part node="steering_system" onHoverPoint={onHoverPoint}>
      <Rod from={[1.12, 0.42, -0.55]} to={[1.12, 0.42, 0.55]} r={0.035} />
      <Rod from={[1.12, 0.42, -0.38]} to={[0.5, 0.97, -0.38]} r={0.022} />
      <mesh position={[0.47, 1.0, -0.38]} rotation={[0, Math.PI / 2, 0.45]}>
        <torusGeometry args={[0.17, 0.02, 10, 32]} />
        <PartMaterial base={TRIM} roughness={0.7} />
      </mesh>
    </Part>
  );
}

function Engine({ onHoverPoint }: { onHoverPoint: HoverFn }) {
  return (
    <Part node="engine" onHoverPoint={onHoverPoint}>
      <RoundedBox args={[0.62, 0.32, 0.7]} radius={0.04} position={[1.5, 0.56, 0]}>
        <PartMaterial base="#4a525c" metalness={0.6} roughness={0.45} />
      </RoundedBox>
      <RoundedBox args={[0.5, 0.08, 0.56]} radius={0.03} position={[1.5, 0.76, 0]}>
        <PartMaterial base="#6b747f" metalness={0.6} roughness={0.4} />
      </RoundedBox>
    </Part>
  );
}

function Battery({ onHoverPoint }: { onHoverPoint: HoverFn }) {
  return (
    <Part node="battery" onHoverPoint={onHoverPoint}>
      <RoundedBox args={[0.26, 0.2, 0.18]} radius={0.02} position={[1.62, 0.66, 0.6]}>
        <PartMaterial base="#2f3742" metalness={0.2} roughness={0.6} />
      </RoundedBox>
      <mesh position={[1.58, 0.78, 0.6]}>
        <cylinderGeometry args={[0.02, 0.02, 0.04, 10]} />
        <PartMaterial base="#b23b3b" />
      </mesh>
    </Part>
  );
}

function Chassis({ onHoverPoint }: { onHoverPoint: HoverFn }) {
  return (
    <Part node="chassis" onHoverPoint={onHoverPoint}>
      <mesh position={[0, 0.3, 0]}>
        <boxGeometry args={[3.6, 0.05, 1.5]} />
        <PartMaterial base="#3a4048" metalness={0.5} roughness={0.6} />
      </mesh>
      {[-0.5, 0.5].map((z) => (
        <mesh key={z} position={[0, 0.34, z]}>
          <boxGeometry args={[4.0, 0.09, 0.09]} />
          <PartMaterial base="#4a515a" metalness={0.6} roughness={0.5} />
        </mesh>
      ))}
    </Part>
  );
}

export function VehicleModel({ onHoverPoint }: { onHoverPoint: HoverFn }) {
  return (
    <group name="vehicle_root">
      <group name="body">
        <BodyShell onHoverPoint={onHoverPoint} />
        <Bumper node="front_bumper" x={2.08} onHoverPoint={onHoverPoint} />
        <Bumper node="rear_bumper" x={-2.08} onHoverPoint={onHoverPoint} />
        <Hood onHoverPoint={onHoverPoint} />
        <Roof onHoverPoint={onHoverPoint} />
      </group>
      <group name="wheels">
        {CORNERS.map((c) => (
          <Wheel key={c.key} corner={c} onHoverPoint={onHoverPoint} />
        ))}
      </group>
      <group name="powertrain">
        <Engine onHoverPoint={onHoverPoint} />
      </group>
      <group name="electrical">
        <Battery onHoverPoint={onHoverPoint} />
      </group>
      <group name="braking">
        <BrakeSystem onHoverPoint={onHoverPoint} />
      </group>
      <group name="suspension">
        <Suspension onHoverPoint={onHoverPoint} />
      </group>
      <group name="steering">
        <Steering onHoverPoint={onHoverPoint} />
      </group>
      <Cabin onHoverPoint={onHoverPoint} />
      <group name="structure">
        <Chassis onHoverPoint={onHoverPoint} />
      </group>
    </group>
  );
}
