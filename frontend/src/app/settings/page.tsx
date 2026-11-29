import { PlannedModule } from "@/components/ui/PlannedModule";

export default function Page() {
  return (
    <PlannedModule
      title="Settings"
      milestone="Milestone 7"
      summary="Configuration and system management."
      items={[
        "Vehicle configuration",
        "Health weighting",
        "User roles (Viewer, Analyst, Engineer, Administrator)",
      ]}
    />
  );
}
