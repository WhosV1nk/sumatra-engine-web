"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useApp } from "@/lib/store";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { SimBadge } from "@/components/ui/SimBadge";
import { NAV } from "./nav";

export function TopBar() {
  const { load, vehicle, vehicleState, error, bootstrap } = useApp();
  const pathname = usePathname();

  return (
    <header className="flex h-12 shrink-0 items-center gap-5 border-b border-line bg-surface px-4 text-[13px]">
      {/* mobile nav fallback */}
      <select
        aria-label="Navigate"
        className="rounded border border-line bg-surface-elevated px-2 py-1 md:hidden"
        value={
          NAV.find((n) => (n.href === "/" ? pathname === "/" : pathname.startsWith(n.href)))?.href ?? "/"
        }
        onChange={(e) => (window.location.href = e.target.value)}
      >
        {NAV.map((n) => (
          <option key={n.href} value={n.href}>
            {n.label}
          </option>
        ))}
      </select>

      <div className="flex items-center gap-2">
        <span className="text-fg-3">Vehicle</span>
        <span className="num font-medium">{vehicle?.vehicle_id ?? "—"}</span>
        {vehicle && <span className="hidden text-fg-2 lg:inline">· {vehicle.model}</span>}
      </div>

      <div className="flex items-center gap-2">
        <span className="text-fg-3">State</span>
        {load === "ready" && vehicleState ? (
          <StatusBadge status={vehicleState.status} />
        ) : (
          <span className="text-fg-3">{load === "error" ? "Unavailable" : "Loading…"}</span>
        )}
      </div>

      <div className="hidden items-center gap-2 sm:flex">
        <span className="text-fg-3">Simulation</span>
        <span className="text-fg-2">{vehicleState?.simulation_active ? "Running" : "Idle"}</span>
      </div>

      <div className="ml-auto flex items-center gap-3">
        {load === "error" ? (
          <button
            onClick={() => void bootstrap()}
            className="flex items-center gap-2 rounded border border-critical/40 bg-critical/10 px-2 py-1 text-critical"
            title={error ?? undefined}
          >
            <span className="h-1.5 w-1.5 rounded-full bg-critical" /> API offline · Retry
          </button>
        ) : (
          <span className="flex items-center gap-2 text-fg-3">
            <span className={`h-1.5 w-1.5 rounded-full ${load === "ready" ? "bg-normal" : "bg-unknown"}`} />
            {load === "ready" ? "API connected" : "Connecting"}
          </span>
        )}
        {vehicle?.data_source === "simulation" && <SimBadge />}
        <Link href="/settings" className="sr-only">
          Settings
        </Link>
      </div>
    </header>
  );
}
