import { PlannedModule } from "@/components/ui/PlannedModule";

export default function Page() {
  return (
    <PlannedModule
      title="Incident Analysis"
      milestone="Milestone 6"
      summary="Post-event investigation: damage, passenger assessment, synchronised replay."
      items={[
        "Incident detail page",
        "Event and sensor timelines",
        "Damage overlay",
        "Passenger assessment with uncertainty",
        "Event replay",
      ]}
    />
  );
}
