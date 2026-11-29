import { PlannedModule } from "@/components/ui/PlannedModule";

export default function Page() {
  return (
    <PlannedModule
      title="Health & Diagnostics"
      milestone="Milestone 3"
      summary="Assessed vehicle and component condition with evidence, confidence and data quality."
      items={[
        "Signal validation",
        "Rule-based anomaly detection",
        "Health calculation per component",
        "Evidence links: component \u2192 assessment \u2192 anomaly \u2192 sensor",
      ]}
    />
  );
}
