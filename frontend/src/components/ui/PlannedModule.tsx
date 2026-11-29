import Link from "next/link";

/** Placeholder for modules scheduled in later milestones (PRD §20). Honest, not fake. */
export function PlannedModule({
  title,
  milestone,
  summary,
  items,
}: {
  title: string;
  milestone: string;
  summary: string;
  items: string[];
}) {
  return (
    <div className="mx-auto max-w-2xl px-6 py-16">
      <p className="num text-[11px] tracking-widest text-fg-3">{milestone}</p>
      <h1 className="mt-2 text-xl font-semibold">{title}</h1>
      <p className="mt-2 text-sm leading-relaxed text-fg-2">{summary}</p>
      <div className="mt-6 rounded-lg border border-line bg-surface p-5">
        <h2 className="text-[11px] font-semibold tracking-[0.12em] text-fg-2 uppercase">Scope</h2>
        <ul className="mt-3 space-y-1.5 text-[13px] text-fg-2">
          {items.map((i) => (
            <li key={i} className="flex gap-2">
              <span className="text-fg-3">—</span>
              {i}
            </li>
          ))}
        </ul>
      </div>
      <p className="mt-6 text-[13px] text-fg-3">
        Not built yet. Sprint 1 covers the{" "}
        <Link href="/twin" className="text-accent hover:underline">
          Vehicle Twin
        </Link>{" "}
        and{" "}
        <Link href="/" className="text-accent hover:underline">
          Overview
        </Link>
        .
      </p>
    </div>
  );
}
