"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Card, EmptyState } from "@/components/ui/Card";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { SimBadge } from "@/components/ui/SimBadge";
import { FaultPanel } from "@/components/health/FaultPanel";
import { AnomalyDetail } from "@/components/health/AnomalyDetail";
import { AnomalyStatusBadge, SeverityBadge, humanType } from "@/components/health/Badges";
import { STATUS_META } from "@/lib/status";
import { formatSimTime } from "@/lib/format";
import { isOpen, useApp } from "@/lib/store";
import type { Anomaly } from "@/lib/types";

type Filter = "open" | "all" | "resolved" | "dismissed";
const FILTERS: { id: Filter; label: string }[] = [
  { id: "open", label: "Open" },
  { id: "all", label: "All" },
  { id: "resolved", label: "Resolved" },
  { id: "dismissed", label: "Dismissed" },
];

function OverallCard() {
  const health = useApp((s) => s.health);
  const anomalies = useApp((s) => s.anomalies);
  const open = Object.values(anomalies).filter(isOpen);
  const bySev = { high: 0, medium: 0, low: 0 };
  open.forEach((a) => bySev[a.severity]++);
  const partial = health?.components.filter(
    (c) => c.data_quality === "partial" || c.data_quality === "none",
  ).length;

  return (
    <Card title="Overall vehicle health" action={<SimBadge label="Prototype" />}>
      {health ? (
        <div className="flex flex-wrap items-end gap-x-8 gap-y-3">
          <div>
            <span
              className="num text-4xl leading-none font-medium"
              style={{ color: STATUS_META[health.status].hex }}
            >
              {health.health_index.toFixed(1)}
            </span>
            <span className="ml-1 text-[12px] text-fg-3">/ 100</span>
            <div className="mt-2">
              <StatusBadge status={health.status} size="md" />
            </div>
          </div>
          <div className="text-[12px]">
            <p className="text-fg-3">Open anomalies</p>
            <p className="num mt-1 text-lg">
              {open.length}
              <span className="ml-2 text-[11px] text-fg-3">
                {bySev.high} high · {bySev.medium} med · {bySev.low} low
              </span>
            </p>
          </div>
          <div className="text-[12px]">
            <p className="text-fg-3">Components with reduced data</p>
            <p className="num mt-1 text-lg">{partial ?? 0}</p>
          </div>
          <p className="basis-full text-[11px] leading-relaxed text-fg-3">
            {health.disclaimer} <span className="num">({health.method})</span>
          </p>
        </div>
      ) : (
        <div className="h-20 animate-pulse rounded bg-surface-elevated" />
      )}
    </Card>
  );
}

function ComponentTable() {
  const router = useRouter();
  const health = useApp((s) => s.health);
  const components = useApp((s) => s.components);
  const selectComponent = useApp((s) => s.selectComponent);
  const selectAnomaly = useApp((s) => s.selectAnomaly);
  const rows = useMemo(
    () => [...(health?.components ?? [])].sort((a, b) => a.health_value - b.health_value),
    [health],
  );
  const nameOf = (id: string) => components.find((c) => c.component_id === id)?.name ?? id;

  return (
    <Card title="Component assessments">
      <div className="-m-4 overflow-auto">
        <table className="w-full text-left text-[12px]">
          <thead className="border-b border-line text-[10px] tracking-[0.12em] text-fg-3 uppercase">
            <tr>
              <th className="px-4 py-2 font-medium">Component</th>
              <th className="px-2 py-2 font-medium">Health</th>
              <th className="px-2 py-2 font-medium">Status</th>
              <th className="px-2 py-2 font-medium" title="Share of the component's sensors with valid data">
                Confidence
              </th>
              <th className="px-2 py-2 font-medium">Data</th>
              <th className="px-4 py-2 font-medium">Anomalies · recommendation</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((c) => {
              const delta = c.baseline_value !== null ? c.health_value - c.baseline_value : 0;
              return (
                <tr
                  key={c.component_id}
                  className="border-b border-line/50 last:border-0 hover:bg-surface-elevated/40"
                >
                  <td className="px-4 py-2">
                    <button
                      onClick={() => {
                        selectComponent(c.component_id);
                        router.push("/twin");
                      }}
                      className="text-left hover:text-accent"
                    >
                      {nameOf(c.component_id)}
                    </button>
                  </td>
                  <td className="num px-2 py-2">
                    {c.health_value}
                    {delta < 0 && <span className="ml-1 text-critical">{delta}</span>}
                  </td>
                  <td className="px-2 py-2">
                    <StatusBadge status={c.status} />
                  </td>
                  <td className="num px-2 py-2 text-fg-2">
                    {c.confidence !== null ? `${Math.round(c.confidence * 100)}%` : "—"}
                  </td>
                  <td className="px-2 py-2 text-fg-3">{c.data_quality.replace("_", " ")}</td>
                  <td className="px-4 py-2">
                    {c.anomaly_ids.length ? (
                      <div className="flex flex-wrap items-center gap-1.5">
                        {c.anomaly_ids.map((id) => (
                          <button
                            key={id}
                            onClick={() => selectAnomaly(id)}
                            className="num rounded border border-critical/40 px-1.5 text-[11px] text-critical hover:bg-critical/10"
                          >
                            {id}
                          </button>
                        ))}
                        <span className="text-fg-2">{c.recommendation}</span>
                      </div>
                    ) : (
                      <span className="text-fg-3">—</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="mt-6 text-[11px] text-fg-3">
        Health = configured baseline − anomaly penalties (low 8 · medium 20 · high 40). Confidence reflects
        data coverage, not model accuracy.
      </p>
    </Card>
  );
}

function AnomalyRow({ a, active, onClick }: { a: Anomaly; active: boolean; onClick: () => void }) {
  const components = useApp((s) => s.components);
  return (
    <li>
      <button
        onClick={onClick}
        aria-pressed={active}
        className={`flex w-full flex-col gap-1 rounded px-3 py-2 text-left ${
          active ? "bg-surface-elevated" : "hover:bg-surface-elevated/50"
        }`}
      >
        <div className="flex items-center gap-2 text-[12px]">
          <span className="num text-fg-3">{a.anomaly_id}</span>
          <SeverityBadge severity={a.severity} />
          <AnomalyStatusBadge status={a.status} />
          <span className="num ml-auto text-[11px] text-fg-3">t {formatSimTime(a.t)}</span>
        </div>
        <div className="text-[13px]">
          {humanType(a.type)}
          <span className="text-fg-3">
            {" "}
            · {components.find((c) => c.component_id === a.component_id)?.name}
          </span>
        </div>
      </button>
    </li>
  );
}

export default function HealthPage() {
  const { load, anomalies, selectedAnomalyId, selectAnomaly } = useApp();
  const [filter, setFilter] = useState<Filter>("open");

  const list = useMemo(() => {
    const all = Object.values(anomalies).sort((a, b) => b.t - a.t);
    if (filter === "all") return all;
    if (filter === "open") return all.filter(isOpen);
    return all.filter((a) => a.status === filter);
  }, [anomalies, filter]);
  const selected = selectedAnomalyId ? anomalies[selectedAnomalyId] : undefined;

  if (load === "error") {
    return (
      <div className="p-8">
        <EmptyState title="Health data unavailable" hint="The API is not reachable." />
      </div>
    );
  }

  return (
    <div className="grid gap-4 p-4 xl:grid-cols-[minmax(0,1fr)_380px]">
      <div className="flex min-w-0 flex-col gap-4">
        <OverallCard />
        <ComponentTable />
      </div>

      <div className="flex flex-col gap-4">
        <section className="rounded-lg border border-line bg-surface">
          <header className="flex items-center justify-between border-b border-line px-4 py-2">
            <h2 className="text-[11px] font-semibold tracking-[0.12em] text-fg-2 uppercase">Anomalies</h2>
            <div className="flex rounded-md border border-line p-0.5">
              {FILTERS.map((f) => (
                <button
                  key={f.id}
                  onClick={() => setFilter(f.id)}
                  aria-pressed={filter === f.id}
                  className={`rounded px-2 py-0.5 text-[11px] ${
                    filter === f.id ? "bg-surface-elevated text-fg" : "text-fg-3 hover:text-fg"
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </header>
          <div className="max-h-72 overflow-auto p-2">
            {list.length ? (
              <ul className="space-y-0.5">
                {list.map((a) => (
                  <AnomalyRow
                    key={a.anomaly_id}
                    a={a}
                    active={a.anomaly_id === selectedAnomalyId}
                    onClick={() => selectAnomaly(a.anomaly_id)}
                  />
                ))}
              </ul>
            ) : (
              <EmptyState
                title={filter === "open" ? "No anomalies detected" : "None in this view"}
                hint="Rules run on every simulated sample. Inject a fault below to see one."
              />
            )}
          </div>
        </section>

        {selected && (
          <section className="rounded-lg border border-line bg-surface">
            <AnomalyDetail anomaly={selected} />
          </section>
        )}

        <FaultPanel />
      </div>
    </div>
  );
}
