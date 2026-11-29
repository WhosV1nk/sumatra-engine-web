"use client";

import dynamic from "next/dynamic";
import { Component as ReactComponent, type ReactNode } from "react";

function Loading() {
  return (
    <div className="flex h-full w-full items-center justify-center text-[13px] text-fg-3">
      <span className="mr-2 inline-block h-3 w-3 animate-spin rounded-full border-2 border-line-strong border-t-accent" />
      Loading vehicle model…
    </div>
  );
}

// WebGL is client-only.
const VehicleCanvas = dynamic(() => import("./VehicleCanvas"), { ssr: false, loading: Loading });

/** Model/WebGL failures get a defined UI state (PRD §19.2). */
class ModelErrorBoundary extends ReactComponent<{ children: ReactNode }, { error: string | null }> {
  state = { error: null as string | null };
  static getDerivedStateFromError(e: unknown) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
  render() {
    if (this.state.error) {
      return (
        <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center">
          <p className="text-sm text-critical">Vehicle model failed to load</p>
          <p className="num max-w-sm text-[11px] text-fg-3">{this.state.error}</p>
          <button
            className="mt-2 rounded border border-line px-3 py-1 text-[12px] text-fg-2 hover:text-fg"
            onClick={() => this.setState({ error: null })}
          >
            Retry
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

export function TwinViewport({
  interactive = true,
  mode = "live",
}: {
  interactive?: boolean;
  mode?: "live" | "replay";
}) {
  return (
    <ModelErrorBoundary>
      <VehicleCanvas interactive={interactive} mode={mode} />
    </ModelErrorBoundary>
  );
}
