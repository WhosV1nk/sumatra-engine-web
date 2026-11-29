"use client";

import { useRef, type ReactNode, type RefObject } from "react";
import * as THREE from "three";
import { useFrame } from "@react-three/fiber";
import { poseAt } from "@/lib/replay";
import { useReplay } from "@/lib/replayStore";

const PIVOT_Y = 0.7; // approx. centre of mass height, metres
const GROUND_PERIOD = 2.5; // grid section size: scrolling by this is seamless

const mod = (a: number, n: number) => ((a % n) + n) % n;

/**
 * Applies the replay pose to the vehicle every frame without React renders:
 * heading (yaw), pitch and roll about a centre-of-mass pivot, and scrolls the
 * ground under the vehicle to show its motion. Replay +x forward, +y left map
 * to three.js +x and -z.
 */
export function ReplayRig({
  children,
  ground,
}: {
  children: ReactNode;
  ground: RefObject<THREE.Object3D | null>;
}) {
  const outer = useRef<THREE.Group>(null);
  useFrame(() => {
    const { data, t } = useReplay.getState();
    const g = outer.current;
    if (!data || !g) return;
    const p = poseAt(data, t);
    g.rotation.set(
      THREE.MathUtils.degToRad(p.roll_deg),
      THREE.MathUtils.degToRad(p.heading_deg),
      THREE.MathUtils.degToRad(p.pitch_deg),
      "YZX",
    );
    if (ground.current) ground.current.position.set(-mod(p.x, GROUND_PERIOD), 0, mod(p.y, GROUND_PERIOD));
  });
  return (
    <group ref={outer} position={[0, PIVOT_Y, 0]}>
      <group position={[0, -PIVOT_Y, 0]}>{children}</group>
    </group>
  );
}
