export interface NavItem {
  href: string;
  label: string;
  milestone?: string; // set when the module is not built yet
  icon: string; // SVG path data, 20x20 viewBox
}

// PRD §4.1 primary navigation.
export const NAV: NavItem[] = [
  { href: "/", label: "Overview", icon: "M3 3h6v6H3zM11 3h6v4h-6zM11 9h6v8h-6zM3 11h6v6H3z" },
  { href: "/twin", label: "Vehicle Twin", icon: "M2 12l2-5h12l2 5v3H2zM5 15v2M15 15v2M6 7l1-3h6l1 3" },
  { href: "/sensors", label: "Sensors", icon: "M2 10h3l2-6 3 12 3-9 2 3h3" },
  {
    href: "/health",
    label: "Health & Diagnostics",
    milestone: "M3",
    icon: "M10 17s-7-4.5-7-9a4 4 0 017-2.6A4 4 0 0117 8c0 4.5-7 9-7 9z",
  },
  {
    href: "/maintenance",
    label: "Predictive Maintenance",
    milestone: "M4",
    icon: "M3 16l5-5 3 3 6-7M13 7h4v4",
  },
  {
    href: "/simulator",
    label: "Crash Simulator",
    milestone: "M5",
    icon: "M10 3v4M10 13v4M3 10h4M13 10h4M5 5l2.5 2.5M12.5 12.5L15 15M15 5l-2.5 2.5M7.5 12.5L5 15",
  },
  { href: "/incidents", label: "Incident Analysis", milestone: "M6", icon: "M10 3l8 14H2zM10 8v4M10 14v.5" },
  {
    href: "/history",
    label: "Event History",
    milestone: "M6",
    icon: "M10 4a6 6 0 11-6 6M4 4v3h3M10 7v3l2 2",
  },
  {
    href: "/settings",
    label: "Settings",
    milestone: "M7",
    icon: "M10 7a3 3 0 100 6 3 3 0 000-6zM10 2v2M10 16v2M2 10h2M16 10h2M4.3 4.3l1.4 1.4M14.3 14.3l1.4 1.4M4.3 15.7l1.4-1.4M14.3 5.7l1.4-1.4",
  },
];
