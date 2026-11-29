"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { TwinViewport } from "@/components/twin/TwinViewport";
import { Card, EmptyState } from "@/components/ui/Card";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { SimBadge } from "@/components/ui/SimBadge";
import { STATUS_META } from "@/lib/status";
import { useApp } from "@/lib/store";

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
                  / {vehicleState.sensors_total} registered · status simulated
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
        <Card title="Active anomalies">
          <EmptyState title="No anomalies detected" hint="Rule-based detection arrives in Milestone 3" />
        </Card>
        <Card title="Maintenance">
          <EmptyState title="No maintenance recommendations" hint="Forecasts arrive in Milestone 4" />
        </Card>
        <Card title="Recent incident">
          <EmptyState title="No incident history" hint="Crash simulator arrives in Milestone 5" />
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
