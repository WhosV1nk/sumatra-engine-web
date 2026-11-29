"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { api, type IncidentQuery } from "@/lib/api";
import { useApp } from "@/lib/store";
import { EmptyState } from "@/components/ui/Card";
import { SimBadge } from "@/components/ui/SimBadge";
import type { IncidentSummary } from "@/lib/types";

const PAGE = 10;
type SortKey = NonNullable<IncidentQuery["sort"]>;

const SEV_HEX = { low: "#d6b33a", medium: "#e0823d", high: "#e5534b" } as const;
const STATUS_STYLE: Record<string, string> = {
  new: "border-accent/50 text-accent",
  under_review: "border-attention/50 text-attention",
  completed: "border-normal/50 text-normal",
  archived: "border-line text-fg-3",
};

function useDebounced<T>(value: T, ms: number) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setV(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return v;
}

function Th({
  label,
  k,
  sort,
  order,
  onSort,
}: {
  label: string;
  k?: SortKey;
  sort: SortKey;
  order: "asc" | "desc";
  onSort: (k: SortKey) => void;
}) {
  if (!k) return <th className="px-3 py-2.5 font-medium">{label}</th>;
  const active = sort === k;
  return (
    <th
      className="px-3 py-2.5 font-medium"
      aria-sort={active ? (order === "asc" ? "ascending" : "descending") : "none"}
    >
      <button
        onClick={() => onSort(k)}
        className={`flex items-center gap-1 uppercase ${active ? "text-fg" : ""}`}
      >
        {label}
        <span aria-hidden className="text-[9px]">
          {active ? (order === "asc" ? "▲" : "▼") : "↕"}
        </span>
      </button>
    </th>
  );
}

export default function HistoryPage() {
  const activeIncidentId = useApp((s) => s.vehicleState?.active_incident_id);
  const [q, setQ] = useState("");
  const [classification, setClassification] = useState("");
  const [severity, setSeverity] = useState("");
  const [status, setStatus] = useState("");
  const [sort, setSort] = useState<SortKey>("timestamp");
  const [order, setOrder] = useState<"asc" | "desc">("desc");
  const [page, setPage] = useState(0);
  const [rows, setRows] = useState<IncidentSummary[] | null>(null);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const dq = useDebounced(q, 250);

  const load = useCallback(async () => {
    try {
      const r = await api.searchIncidents({
        q: dq,
        classification,
        severity,
        status,
        sort,
        order,
        limit: PAGE,
        offset: page * PAGE,
      });
      setRows(r.items);
      setTotal(r.total);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [dq, classification, severity, status, sort, order, page]);

  useEffect(() => {
    // fetching from an external system; state is set when the request resolves
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const onSort = (k: SortKey) => {
    if (k === sort) setOrder(order === "asc" ? "desc" : "asc");
    else {
      setSort(k);
      setOrder(k === "timestamp" || k === "severity" ? "desc" : "asc");
    }
    setPage(0);
  };
  const filter = (fn: (v: string) => void) => (v: string) => {
    fn(v);
    setPage(0);
  };
  const remove = async (id: string) => {
    setConfirm(null);
    try {
      await api.deleteIncident(id);
      setNotice(`${id} deleted.`);
      if (rows?.length === 1 && page > 0) setPage(page - 1);
      else void load();
    } catch (e) {
      setNotice(null);
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const pages = Math.max(1, Math.ceil(total / PAGE));
  const filtered = !!(dq || classification || severity || status);

  return (
    <div className="flex flex-col gap-4 p-4">
      <div className="flex flex-wrap items-center gap-3 rounded-lg border border-line bg-surface px-4 py-3">
        <div className="min-w-0 flex-1">
          <h1 className="text-[15px] font-semibold">Event history</h1>
          <p className="text-[11px] text-fg-3">
            Archive of simulated incidents. Records are stored locally (SQLite).
          </p>
        </div>
        <SimBadge />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <input
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setPage(0);
          }}
          placeholder="Search ID or event…"
          aria-label="Search incidents"
          className="w-56 rounded border border-line bg-surface px-2.5 py-1.5 text-[12px] placeholder:text-fg-3"
        />
        {(
          [
            [
              "Event",
              classification,
              filter(setClassification),
              ["front_impact", "side_impact", "rear_impact", "rollover"],
            ],
            ["Severity", severity, filter(setSeverity), ["high", "medium", "low"]],
            ["Status", status, filter(setStatus), ["new", "under_review", "completed", "archived"]],
          ] as const
        ).map(([label, value, set, opts]) => (
          <select
            key={label}
            value={value}
            onChange={(e) => set(e.target.value)}
            aria-label={`Filter by ${label.toLowerCase()}`}
            className="rounded border border-line bg-surface px-2 py-1.5 text-[12px]"
          >
            <option value="">
              All {{ Event: "events", Severity: "severities", Status: "statuses" }[label]}
            </option>
            {opts.map((o) => (
              <option key={o} value={o}>
                {o.replace("_", " ")}
              </option>
            ))}
          </select>
        ))}
        {filtered && (
          <button
            onClick={() => {
              setQ("");
              setClassification("");
              setSeverity("");
              setStatus("");
              setPage(0);
            }}
            className="text-[12px] text-accent hover:underline"
          >
            Clear filters
          </button>
        )}
        <span className="num ml-auto text-[12px] text-fg-3">
          {total} record{total === 1 ? "" : "s"}
        </span>
      </div>

      {error && (
        <p
          role="alert"
          className="rounded border border-critical/40 bg-critical/10 px-3 py-2 text-[12px] text-critical"
        >
          {error}
        </p>
      )}
      {notice && (
        <p
          role="status"
          className="rounded border border-normal/40 bg-normal/10 px-3 py-2 text-[12px] text-normal"
        >
          {notice}
        </p>
      )}

      <div className="overflow-auto rounded-lg border border-line bg-surface">
        <table className="w-full text-left text-[13px]">
          <thead className="border-b border-line text-[10px] tracking-[0.12em] text-fg-3 uppercase">
            <tr>
              <Th label="Incident ID" k="incident_id" sort={sort} order={order} onSort={onSort} />
              <Th label="Vehicle" sort={sort} order={order} onSort={onSort} />
              <Th label="Date" k="timestamp" sort={sort} order={order} onSort={onSort} />
              <Th label="Event" k="classification" sort={sort} order={order} onSort={onSort} />
              <Th label="Severity" k="severity" sort={sort} order={order} onSort={onSort} />
              <Th label="Status" k="status" sort={sort} order={order} onSort={onSort} />
              <Th label="Source" sort={sort} order={order} onSort={onSort} />
              <th className="px-3 py-2.5 text-right font-medium">Action</th>
            </tr>
          </thead>
          <tbody>
            {rows === null && !error && (
              <tr>
                <td colSpan={8} className="px-3 py-8 text-center text-fg-3">
                  Loading…
                </td>
              </tr>
            )}
            {rows?.map((r) => (
              <tr
                key={r.incident_id}
                className="border-b border-line/50 last:border-0 hover:bg-surface-elevated/40"
              >
                <td className="num px-3 py-2">
                  <Link href={`/incidents/${r.incident_id}`} className="text-accent hover:underline">
                    {r.incident_id}
                  </Link>
                  {r.incident_id === activeIncidentId && (
                    <span className="ml-2 rounded bg-critical/15 px-1 text-[10px] text-critical">ACTIVE</span>
                  )}
                </td>
                <td className="num px-3 py-2 text-fg-2">{r.vehicle_id}</td>
                <td className="num px-3 py-2 text-[12px] text-fg-2">
                  {new Date(r.timestamp).toLocaleString()}
                </td>
                <td className="px-3 py-2">{r.classification.replace("_", " ")}</td>
                <td className="px-3 py-2">
                  <span className="text-[12px] font-medium capitalize" style={{ color: SEV_HEX[r.severity] }}>
                    {r.severity}
                  </span>
                </td>
                <td className="px-3 py-2">
                  <span className={`rounded border px-1.5 py-px text-[11px] ${STATUS_STYLE[r.status]}`}>
                    {r.status.replace("_", " ")}
                  </span>
                </td>
                <td className="px-3 py-2 text-[12px] text-sim">{r.source}</td>
                <td className="px-3 py-2">
                  <div className="flex items-center justify-end gap-2 text-[12px]">
                    <Link href={`/incidents/${r.incident_id}`} className="text-accent hover:underline">
                      Open
                    </Link>
                    <a
                      href={api.exportUrl(r.incident_id, "json")}
                      download
                      className="text-fg-2 hover:text-fg"
                    >
                      JSON
                    </a>
                    <a
                      href={api.exportUrl(r.incident_id, "csv")}
                      download
                      className="text-fg-2 hover:text-fg"
                    >
                      CSV
                    </a>
                    {confirm === r.incident_id ? (
                      <span className="flex items-center gap-1">
                        <button
                          onClick={() => void remove(r.incident_id)}
                          className="rounded border border-critical/50 bg-critical/15 px-1.5 text-critical"
                        >
                          Confirm delete
                        </button>
                        <button onClick={() => setConfirm(null)} className="text-fg-3 hover:text-fg">
                          Cancel
                        </button>
                      </span>
                    ) : (
                      <button
                        onClick={() => {
                          setNotice(null);
                          setConfirm(r.incident_id);
                        }}
                        disabled={r.source !== "simulation" || r.incident_id === activeIncidentId}
                        title={
                          r.incident_id === activeIncidentId
                            ? "Active post-event incident: reset the vehicle first"
                            : "Delete this simulated record"
                        }
                        className="text-fg-3 hover:text-critical disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        Delete
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows?.length === 0 && (
          <div className="p-6">
            <EmptyState
              title={filtered ? "No incidents match these filters" : "No incident history"}
              hint={filtered ? undefined : "Run a scenario in the crash simulator to create one."}
            />
          </div>
        )}
      </div>

      {total > PAGE && (
        <div className="flex items-center justify-end gap-2 text-[12px]">
          <button
            onClick={() => setPage(page - 1)}
            disabled={page === 0}
            className="rounded border border-line px-2.5 py-1 disabled:opacity-40"
          >
            ← Prev
          </button>
          <span className="num text-fg-3">
            Page {page + 1} / {pages}
          </span>
          <button
            onClick={() => setPage(page + 1)}
            disabled={page + 1 >= pages}
            className="rounded border border-line px-2.5 py-1 disabled:opacity-40"
          >
            Next →
          </button>
        </div>
      )}
    </div>
  );
}
