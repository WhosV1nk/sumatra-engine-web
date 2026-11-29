"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { TwinViewport } from "@/components/twin/TwinViewport";
import { Card, EmptyState } from "@/components/ui/Card";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { SimBadge } from "@/components/ui/SimBadge";
import { STATUS_META } from "@/lib/status";
import { isOpen, useApp } from "@/lib/store";
import { api } from "@/lib/api";
import { useEffect, useState } from "react";
import type { IncidentSummary } from "@/lib/types";
import { SeverityBadge, humanType } from "@/components/health/Badges";
import { RiskBadge } from "@/components/maintenance/Badges";
import { formatSimTime } from "@/lib/format";

export default function OverviewPage() {
  const router = useRouter();
  const { load, error, vehicle, vehicleState, health, components, sensors, selectComponent, bootstrap } =
    useApp();

  if (load === "error") {
    return (
      <div className="mx-auto max-w-md px-6 py-24 text-center">
        <p className="text-critical">API unavailable</p>
        <p className="mt-2 text-[13px] text-fg-3">
          {error}. Start the backend (<span className="num">uvicorn app.main:app</span>) and retry.
        </p>
        <button
          onClick={() => void bootstrap()}
          className="mt-4 rounded border border-line px-3 py-1.5 text-[13px] hover:bg-surface-elevated"
        >
          Retry
        </button>
      </div>
    );
  }

  const ranked = [...(health?.components ?? [])].sort((a, b) => a.health_value - b.health_value);
  const nameOf = (id: string) => components.find((c) => c.component_id === id)?.name ?? id;
  const openComponent = (id: string) => {
    selectComponent(id);
    router.push("/twin");
  };

  return (
    <div className="grid gap-4 p-4 xl:grid-cols-[1fr_340px]">
      {/* vehicle anchor */}
      <Card
        title={
          <span className="flex items-center gap-3">
            Vehicle{" "}
            <span className="num tracking-normal text-fg normal-case">{vehicle?.vehicle_id ?? "—"}</span>
          </span>
        }
        action={
          <Link href="/twin" className="text-[12px] text-accent hover:underline">
            Open twin →
          </Link>
        }
        className="overflow-hidden"
      >
        <Link
          href="/twin"
          aria-label="Open vehicle twin"
          className="-m-4 block h-[380px] cursor-pointer xl:h-[460px]"
        >
          <TwinViewport interactive={false} />
        </Link>
      </Card>

      <div className="flex flex-col gap-4">
        <Card title="Vehicle health" action={health?.is_prototype && <SimBadge label="Prototype" />}>
          {health ? (
            <>
              <div className="flex items-end justify-between">
                <div>
                  <span
                    className="num text-4xl leading-none font-medium"
                    style={{ color: STATUS_META[health.status].hex }}
                  >
                    {health.health_index.toFixed(1)}
                  </span>
                  <span className="ml-1 text-[12px] text-fg-3">/ 100</span>
                </div>
                {vehicleState && <StatusBadge status={vehicleState.status} size="md" />}
              </div>
              <p className="mt-3 text-[11px] leading-relaxed text-fg-3">{health.disclaimer}</p>
              <p className="num mt-1 text-[10px] text-fg-3">{health.method}</p>
            </>
          ) : (
            <div className="h-16 animate-pulse rounded bg-surface-elevated" />
          )}
        </Card>

        <Card title="Lowest component health">
          {ranked.length ? (
            <ul className="space-y-1">
              {ranked.slice(0, 5).map((h) => (
                <li key={h.component_id}>
                  <button
                    onClick={() => openComponent(h.component_id)}
                    className="flex w-full items-center gap-3 rounded px-2 py-1.5 text-left text-[13px] hover:bg-surface-elevated"
                  >
                    <span className="flex-1 truncate">{nameOf(h.component_id)}</span>
                    <span className="num text-fg-2">{h.health_value}</span>
                    <StatusBadge status={h.status} />
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <div className="h-24 animate-pulse rounded bg-surface-elevated" />
          )}
        </Card>

        <Card
          title="Sensor availability"
          action={
            <Link href="/sensors" className="text-[12px] text-accent hover:underline">
              Sensors →
            </Link>
          }
        >
          {vehicleState ? (
            <Link href="/sensors" className="block">
              <div className="flex items-baseline gap-2">
                <span className="num text-2xl">{vehicleState.sensors_available}</span>
                <span className="text-[12px] text-fg-3">
                  / {vehicleState.sensors_total} sensors reporting
                </span>
              </div>
              <div className="mt-2 flex gap-0.5">
                {sensors.map((s) => (
                  <span key={s.sensor_id} title={s.name} className="h-2 flex-1 rounded-sm bg-sim/50" />
                ))}
              </div>
            </Link>
          ) : (
            <div className="h-10 animate-pulse rounded bg-surface-elevated" />
          )}
        </Card>
      </div>

      <div className="grid gap-4 md:grid-cols-3 xl:col-span-2">
        <Card
          title="Active anomalies"
          action={
            <Link href="/health" className="text-[12px] text-accent hover:underline">
              Diagnostics →
            </Link>
          }
        >
          <ActiveAnomalies />
        </Card>
        <Card
          title="Maintenance"
          action={
            <Link href="/maintenance" className="text-[12px] text-accent hover:underline">
              Forecasts →
            </Link>
          }
        >
          <OpenRecommendations />
        </Card>
        <Card
          title="Recent incident"
          action={
            <Link href="/history" className="text-[12px] text-accent hover:underline">
              History →
            </Link>
          }
        >
          <RecentIncident />
        </Card>
      </div>

      <div className="flex flex-wrap gap-2 xl:col-span-2">
        {[
          { href: "/twin", label: "Inspect vehicle twin" },
          { href: "/sensors", label: "Sensor registry" },
          { href: "/simulator", label: "Crash simulator" },
        ].map((a) => (
          <Link
            key={a.href}
            href={a.href}
            className="rounded-md border border-line bg-surface px-3 py-1.5 text-[13px] text-fg-2 hover:border-line-strong hover:text-fg"
          >
            {a.label}
          </Link>
        ))}
      </div>
    </div>
  );
}

function ActiveAnomalies() {
  const router = useRouter();
  const anomalies = useApp((s) => s.anomalies);
  const components = useApp((s) => s.components);
  const selectAnomaly = useApp((s) => s.selectAnomaly);
  const open = Object.values(anomalies)
    .filter(isOpen)
    .sort((a, b) => b.t - a.t);
  if (!open.length) {
    return <EmptyState title="No anomalies detected" hint="Rules evaluate every simulated sample." />;
  }
  return (
    <ul className="space-y-1">
      {open.slice(0, 4).map((a) => (
        <li key={a.anomaly_id}>
          <button
            onClick={() => {
              selectAnomaly(a.anomaly_id);
              router.push("/health");
            }}
            className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-[13px] hover:bg-surface-elevated"
          >
            <SeverityBadge severity={a.severity} />
            <span className="min-w-0 flex-1 truncate">
              {humanType(a.type)}
              <span className="text-fg-3">
                {" "}
                · {components.find((c) => c.component_id === a.component_id)?.name}
              </span>
            </span>
            <span className="num text-[11px] text-fg-3">t {formatSimTime(a.t)}</span>
          </button>
        </li>
      ))}
      {open.length > 4 && <li className="px-2 text-[11px] text-fg-3">+{open.length - 4} more</li>}
    </ul>
  );
}

function OpenRecommendations() {
  const router = useRouter();
  const maintenance = useApp((s) => s.maintenance);
  const components = useApp((s) => s.components);
  const selectComponent = useApp((s) => s.selectComponent);
  const open = (maintenance?.recommendations ?? []).filter((r) => r.status === "open");
  if (!open.length) {
    return (
      <EmptyState title="No maintenance recommendations" hint="Trend forecasts run on simulated data." />
    );
  }
  return (
    <ul className="space-y-1">
      {open.slice(0, 4).map((r) => (
        <li key={r.recommendation_id}>
          <button
            onClick={() => {
              selectComponent(r.component_id);
              router.push("/maintenance");
            }}
            className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-[13px] hover:bg-surface-elevated"
          >
            <RiskBadge risk={r.risk} />
            <span className="min-w-0 flex-1 truncate">
              {components.find((c) => c.component_id === r.component_id)?.name}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

function RecentIncident() {
  const active = useApp((s) => s.activeIncident);
  const [latest, setLatest] = useState<IncidentSummary | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    api
      .incidents(1)
      .then((l) => alive && setLatest(l[0] ?? null))
      .catch(() => alive && setLatest(null));
    return () => {
      alive = false;
    };
  }, [active]);
  const inc = active ?? latest;
  if (inc === undefined) return <div className="h-10 animate-pulse rounded bg-surface-elevated" />;
  if (!inc) return <EmptyState title="No incident history" hint="Run a scenario in the crash simulator." />;
  return (
    <Link
      href={`/incidents/${inc.incident_id}`}
      className="block rounded px-2 py-1.5 hover:bg-surface-elevated"
    >
      <div className="flex items-center gap-2 text-[13px]">
        <span className="num font-medium">{inc.incident_id}</span>
        <span className="text-fg-2">{inc.classification.replace("_", " ")}</span>
        <span className="ml-auto text-[11px] capitalize text-fg-3">{inc.severity} severity</span>
      </div>
      <div className="mt-0.5 text-[11px] text-fg-3">
        {new Date(inc.timestamp).toLocaleString()} · {inc.status.replace("_", " ")}
        {active?.incident_id === inc.incident_id ? " · vehicle in post-event state" : ""}
      </div>
    </Link>
  );
}
