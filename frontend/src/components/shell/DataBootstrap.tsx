"use client";

import { useEffect } from "react";
import { useApp } from "@/lib/store";

/** Loads vehicle context once; the root layout persists across navigation so it is not reset. */
export function DataBootstrap() {
  const bootstrap = useApp((s) => s.bootstrap);
  useEffect(() => {
    void bootstrap();
  }, [bootstrap]);
  return null;
}
