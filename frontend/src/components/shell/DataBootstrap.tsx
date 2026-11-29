"use client";

import { useEffect } from "react";
import { useApp } from "@/lib/store";
import { connectLive, disconnectLive } from "@/lib/live";

/**
 * Loads vehicle context once and keeps the live stream open. The root layout
 * persists across navigation, so neither is reset when switching modules.
 */
export function DataBootstrap() {
  const bootstrap = useApp((s) => s.bootstrap);
  const vehicleId = useApp((s) => s.vehicle?.vehicle_id);
  useEffect(() => {
    void bootstrap();
  }, [bootstrap]);
  useEffect(() => {
    if (!vehicleId) return;
    connectLive(vehicleId);
    return disconnectLive;
  }, [vehicleId]);
  return null;
}
