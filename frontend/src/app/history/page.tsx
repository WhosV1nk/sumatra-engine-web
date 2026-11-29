import { PlannedModule } from "@/components/ui/PlannedModule";

export default function Page() {
  return (
    <PlannedModule
      title="Event History"
      milestone="Milestone 6"
      summary="Archive of simulated incidents with search, filter and export."
      items={[
        "Search, filter, sort, paginate",
        "Open incident",
        "Export incident records",
        "Delete simulated records (authorised roles)",
      ]}
    />
  );
}
