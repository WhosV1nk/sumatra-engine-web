"use client";

import { useRouter } from "next/navigation";
import { SimBadge } from "@/components/ui/SimBadge";
import { useApp } from "@/lib/store";

export default function SensorsPage() {
  const router = useRouter();
  const { load, sensors, components, selectComponent } = useApp();
  const nameOf = (id: string) => components.find((c) => c.component_id === id)?.name ?? id;

  return (
    <div className="p-4">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold">Sensor registry</h1>
          <p className="text-[13px] text-fg-3">
            Sensor-to-component mapping from the backend. Live readings, charts and simulation controls arrive
            in Milestone 2.
          </p>
        </div>
        <SimBadge />
      </div>
      <div className="overflow-auto rounded-lg border border-line bg-surface">
        <table className="w-full text-left text-[13px]">
          <thead className="border-b border-line text-[11px] tracking-[0.1em] text-fg-3 uppercase">
            <tr>
              <th className="px-4 py-2.5 font-medium">Sensor</th>
              <th className="px-4 py-2.5 font-medium">Category</th>
              <th className="px-4 py-2.5 font-medium">Unit</th>
              <th className="px-4 py-2.5 font-medium">Rate</th>
              <th className="px-4 py-2.5 font-medium">Reading</th>
              <th className="px-4 py-2.5 font-medium">Status</th>
              <th className="px-4 py-2.5 font-medium">Components</th>
            </tr>
          </thead>
          <tbody>
            {load !== "ready" && (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-fg-3">
                  {load === "error" ? "Sensor registry unavailable" : "Loading…"}
                </td>
              </tr>
            )}
            {sensors.map((s) => (
              <tr
                key={s.sensor_id}
                className="border-b border-line/60 last:border-0 hover:bg-surface-elevated/40"
              >
                <td className="px-4 py-2">
                  <div>{s.name}</div>
                  <div className="num text-[11px] text-fg-3">{s.sensor_id}</div>
                </td>
                <td className="px-4 py-2 text-fg-2">{s.category.replace("_", " ")}</td>
                <td className="num px-4 py-2 text-fg-2">{s.unit}</td>
                <td className="num px-4 py-2 text-fg-2">{s.sampling_hz ? `${s.sampling_hz} Hz` : "—"}</td>
                <td className="num px-4 py-2 text-fg-3">—</td>
                <td className="px-4 py-2 text-sim">{s.status}</td>
                <td className="px-4 py-2">
                  <div className="flex flex-wrap gap-1">
                    {s.component_ids.map((cid) => (
                      <button
                        key={cid}
                        onClick={() => {
                          selectComponent(cid);
                          router.push("/twin");
                        }}
                        className="rounded border border-line px-1.5 py-px text-[11px] text-fg-2 hover:border-accent/50 hover:text-accent"
                      >
                        {nameOf(cid)}
                      </button>
                    ))}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
