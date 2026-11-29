import { PlannedModule } from "@/components/ui/PlannedModule";

export default function Page() {
  return (
    <PlannedModule
      title="Predictive Maintenance"
      milestone="Milestone 4"
      summary="Trend-based forecasts of developing component issues, clearly labelled as prototype estimates."
      items={[
        "Component health history",
        "Degradation trend",
        "Forecast visualisation with confidence",
        "Recommendations with evidence and assumptions",
      ]}
    />
  );
}
