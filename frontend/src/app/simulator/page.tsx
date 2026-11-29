import { PlannedModule } from "@/components/ui/PlannedModule";

export default function Page() {
  return (
    <PlannedModule
      title="Crash Simulator"
      milestone="Milestone 5"
      summary="Deterministic, seeded crash scenario generation feeding the twin and incident modules."
      items={[
        "Scenario configuration (front, side, rear, rollover)",
        "Simulation state machine",
        "Sensor event profiles",
        "Damage and occupant assessment generation",
        "Incident record creation",
      ]}
    />
  );
}
