import type { CameraView } from "@/lib/store";

type Vec3 = [number, number, number];

/** Preset camera positions (PRD §10.5). Vehicle faces +X; left side is -Z. */
export const CAMERA_PRESETS: Record<CameraView, { label: string; pos: Vec3; target: Vec3 }> = {
  iso: { label: "Iso", pos: [6.4, 3.6, 6.4], target: [0, 0.6, 0] },
  front: { label: "Front", pos: [6.5, 1.3, 0], target: [0, 0.6, 0] },
  rear: { label: "Rear", pos: [-6.5, 1.3, 0], target: [0, 0.6, 0] },
  left: { label: "Left", pos: [0, 1.3, -6.8], target: [0, 0.6, 0] },
  right: { label: "Right", pos: [0, 1.3, 6.8], target: [0, 0.6, 0] },
  top: { label: "Top", pos: [0, 8.5, 0.01], target: [0, 0, 0] },
  interior: { label: "Interior", pos: [-0.25, 1.12, -0.38], target: [1.6, 0.95, -0.38] },
};
