import { Suspense } from "react";
import { IncidentAnalysis } from "@/components/incident/IncidentAnalysis";

// Cache Components: route params are request-time data, so read them inside <Suspense>.
export default function IncidentPage({ params }: PageProps<"/incidents/[id]">) {
  return (
    <Suspense fallback={<div className="p-6 text-[13px] text-fg-3">Loading incident…</div>}>
      <IncidentRoute params={params} />
    </Suspense>
  );
}

async function IncidentRoute({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <IncidentAnalysis id={decodeURIComponent(id)} />;
}
