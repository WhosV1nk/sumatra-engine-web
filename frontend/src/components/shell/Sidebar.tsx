"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { NAV } from "./nav";

export function Sidebar() {
  const pathname = usePathname();
  return (
    <nav
      aria-label="Primary"
      className="hidden w-56 shrink-0 flex-col border-r border-line bg-surface md:flex"
    >
      <div className="flex h-12 items-center gap-2 border-b border-line px-4">
        <svg
          viewBox="0 0 20 20"
          className="h-5 w-5 text-accent"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
        >
          <path d="M3 13l2.5-5h9L17 13v2H3zM6 15v1.5M14 15v1.5" strokeLinejoin="round" />
          <circle cx="10" cy="5" r="1.4" />
        </svg>
        <span className="text-sm font-semibold tracking-[0.18em]">SUMATRA</span>
      </div>
      <ul className="flex-1 space-y-0.5 p-2">
        {NAV.map((item) => {
          const active = item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
          return (
            <li key={item.href}>
              <Link
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={`group flex items-center gap-3 rounded-md px-3 py-2 text-[13px] transition-colors ${
                  active
                    ? "bg-surface-elevated text-fg shadow-[inset_2px_0_0_var(--accent)]"
                    : "text-fg-2 hover:bg-surface-elevated/60 hover:text-fg"
                }`}
              >
                <svg
                  viewBox="0 0 20 20"
                  className="h-4 w-4 shrink-0"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d={item.icon} />
                </svg>
                <span className="flex-1 truncate">{item.label}</span>
                {item.milestone && (
                  <span
                    className="num text-[10px] text-fg-3"
                    title={`Planned for milestone ${item.milestone}`}
                  >
                    {item.milestone}
                  </span>
                )}
              </Link>
            </li>
          );
        })}
      </ul>
      <div className="border-t border-line p-4 text-[11px] leading-relaxed text-fg-3">
        V1 · Milestone 3 build
        <br />
        Internal engineering use
      </div>
    </nav>
  );
}
