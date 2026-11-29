"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api";
import { EmptyState } from "@/components/ui/Card";

/** Incident Analysis entry point: opens the most recent incident. */
export default function IncidentsIndex() {
  const router = useRouter();
  const [state, setState] = useState<"loading" | "empty" | "error">("loading");
  useEffect(() => {
    let alive = true;
    api
      .incidents(1)
      .then((l) => {
        if (!alive) return;
        if (l[0]) router.replace(`/incidents/${l[0].incident_id}`);
        else setState("empty");
      })
      .catch(() => alive && setState("error"));
    return () => {
      alive = false;
    };
  }, [router]);
  if (state === "loading")
    return <div className="p-6 text-[13px] text-fg-3">Opening the latest incident…</div>;
  return (
    <div className="p-8">
      <EmptyState
        title={state === "empty" ? "No incident history" : "Incidents unavailable"}
        hint={
          state === "empty"
            ? "Run a scenario in the crash simulator to create one."
            : "The API is not reachable."
        }
      />
      <p className="mt-4 text-center text-[13px]">
        <Link href="/simulator" className="text-accent hover:underline">
          Crash simulator →
        </Link>
      </p>
    </div>
  );
}
