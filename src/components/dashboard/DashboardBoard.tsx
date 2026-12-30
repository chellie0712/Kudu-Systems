"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { PageHeader } from "@/components/ui";
import { saveDashboardPrefs } from "@/app/actions/dashboard";
import { AREA_LABELS, AREAS, EMPTY_PREFS, orderBlocks, type Area, type DashboardPrefs } from "@/lib/dashboard";

export type BoardBlock = {
  id: string;
  title: string;
  /** Name in the Customise list when the title changes (the schedule's date). */
  name?: string;
  area: Area;
  /** Small line under the title (charts: period and filters). */
  meta?: string;
  /** Shown at the right of the title bar (a figure, a link, day buttons). */
  extra?: React.ReactNode;
  /** null when the block is hidden: the server skipped it. */
  body: React.ReactNode | null;
  /** The body brings its own padding (lists that run to the card's edges). */
  flush?: boolean;
};

const AREA_GRID: Record<Area, string> = {
  top: "flex flex-col gap-4",
  main: "flex min-w-0 flex-col gap-4 lg:col-span-2",
  side: "flex min-w-0 flex-col gap-4",
  insights: "grid gap-4 md:grid-cols-2 xl:grid-cols-3",
};

/** The dashboard as blocks each user can show, hide, reorder and minimise; saved on their login. */
export function DashboardBoard({
  title,
  subtitle,
  actions,
  blocks,
  initial,
  insightsHeader,
}: {
  title: string;
  subtitle: string;
  actions: React.ReactNode;
  blocks: BoardBlock[];
  initial: DashboardPrefs;
  insightsHeader: React.ReactNode;
}) {
  const router = useRouter();
  const [prefs, setPrefs] = useState<DashboardPrefs>(initial);
  const [draft, setDraft] = useState<DashboardPrefs | null>(null);
  const [pending, start] = useTransition();
  const [error, setError] = useState("");

  const save = (next: DashboardPrefs, refresh: boolean) => {
    setPrefs(next);
    setError("");
    start(async () => {
      const ok = await saveDashboardPrefs(next).catch(() => false);
      if (!ok) setError("Your layout could not be saved. It will reset when you reload.");
      if (refresh) router.refresh();
    });
  };

  const toggleCollapsed = (id: string) => {
    const collapsed = prefs.collapsed.includes(id) ? prefs.collapsed.filter((c) => c !== id) : [...prefs.collapsed, id];
    save({ ...prefs, collapsed }, false);
  };

  const shown = (p: DashboardPrefs) => (b: BoardBlock) => !p.hidden.includes(b.id);
  const inArea = (p: DashboardPrefs, area: Area) => orderBlocks(blocks.filter((b) => b.area === area), p.order);
  const anyCollapsed = prefs.collapsed.some((id) => blocks.some((b) => b.id === id && !prefs.hidden.includes(id)));

  const block = (b: BoardBlock) => {
    const collapsed = prefs.collapsed.includes(b.id);
    return (
      <section key={b.id} className={`card min-w-0 p-0 ${collapsed ? "self-start" : ""}`} aria-label={b.name ?? b.title}>
        <div className={`flex items-start gap-2 px-4 pt-3 ${collapsed ? "pb-3" : "pb-2"}`}>
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-sm font-semibold text-charcoal-900">{b.title}</h2>
            {b.meta && !collapsed && <div className="mt-0.5 truncate text-[10px] font-medium tracking-wide text-charcoal-400 uppercase">{b.meta}</div>}
          </div>
          {b.extra && !collapsed && <div className="flex shrink-0 items-center gap-1">{b.extra}</div>}
          <button
            type="button"
            onClick={() => toggleCollapsed(b.id)}
            className="-mr-1.5 shrink-0 rounded p-1 text-charcoal-400 hover:bg-charcoal-50 hover:text-charcoal-800"
            aria-expanded={!collapsed}
            aria-label={collapsed ? `Expand ${b.title}` : `Minimise ${b.title}`}
            title={collapsed ? "Expand" : "Minimise"}
          >
            <svg className={`h-4 w-4 transition-transform ${collapsed ? "-rotate-90" : ""}`} fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden>
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 9l6 6 6-6" />
            </svg>
          </button>
        </div>
        {!collapsed && <div className={b.flush ? "" : "px-4 pb-4"}>{b.body}</div>}
      </section>
    );
  };

  const area = (a: Area) => inArea(prefs, a).filter(shown(prefs)).filter((b) => b.body !== null);
  const top = area("top");
  const main = area("main");
  const side = area("side");
  const charts = area("insights");

  return (
    <div>
      <PageHeader
        title={title}
        subtitle={subtitle}
        actions={
          <>
            {anyCollapsed && (
              <button type="button" className="btn-outline" onClick={() => save({ ...prefs, collapsed: [] }, false)}>
                Expand all
              </button>
            )}
            <button type="button" className="btn-outline" onClick={() => setDraft(draft ? null : prefs)} aria-expanded={!!draft}>
              <svg className="mr-1 inline h-3.5 w-3.5 -translate-y-px" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden>
                <path strokeLinecap="round" strokeLinejoin="round" d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0M14 4v4M8 10v4M16 16v4" />
              </svg>
              Customise
            </button>
            {actions}
          </>
        }
      />
      {error && <div className="mb-3 rounded-md border border-kudu-200 bg-kudu-50 px-3 py-2 text-[13px] text-kudu-800">{error}</div>}
      {draft && (
        <Customiser
          blocks={blocks}
          draft={draft}
          setDraft={setDraft}
          pending={pending}
          onCancel={() => setDraft(null)}
          onSave={() => {
            save(draft, true);
            setDraft(null);
          }}
        />
      )}

      {top.length > 0 && <div className={`mb-4 ${AREA_GRID.top}`}>{top.map(block)}</div>}
      {(main.length > 0 || side.length > 0) && (
        <div className="grid gap-4 lg:grid-cols-3">
          {main.length > 0 && <div className={`${AREA_GRID.main} ${side.length === 0 ? "lg:col-span-3" : ""}`}>{main.map(block)}</div>}
          {side.length > 0 && <div className={`${AREA_GRID.side} ${main.length === 0 ? "lg:col-span-3" : ""}`}>{side.map(block)}</div>}
        </div>
      )}
      {charts.length > 0 && (
        <section id="insights" className="mt-6">
          {insightsHeader}
          <div className={AREA_GRID.insights}>{charts.map(block)}</div>
        </section>
      )}
      {top.length + main.length + side.length + charts.length === 0 && (
        <div className="card p-8 text-center text-[13px] text-charcoal-500">
          Every block is hidden. Click <b>Customise</b> to choose what to show.
        </div>
      )}
    </div>
  );
}

function Customiser({
  blocks,
  draft,
  setDraft,
  pending,
  onCancel,
  onSave,
}: {
  blocks: BoardBlock[];
  draft: DashboardPrefs;
  setDraft: (p: DashboardPrefs) => void;
  pending: boolean;
  onCancel: () => void;
  onSave: () => void;
}) {
  // Moving a block swaps it with its neighbour in its own area; the saved order lists every block.
  const move = (area: Area, id: string, by: -1 | 1) => {
    const list = AREAS.flatMap((a) => orderBlocks(blocks.filter((b) => b.area === a), draft.order).map((b) => b.id));
    const sameArea = orderBlocks(blocks.filter((b) => b.area === area), draft.order).map((b) => b.id);
    const i = sameArea.indexOf(id);
    const j = i + by;
    if (j < 0 || j >= sameArea.length) return;
    const a = list.indexOf(sameArea[i]);
    const b = list.indexOf(sameArea[j]);
    [list[a], list[b]] = [list[b], list[a]];
    setDraft({ ...draft, order: list });
  };
  const toggle = (id: string) =>
    setDraft({ ...draft, hidden: draft.hidden.includes(id) ? draft.hidden.filter((h) => h !== id) : [...draft.hidden, id] });

  return (
    <div className="card mb-4 p-4">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-charcoal-900">Customise your dashboard</h2>
          <p className="text-[12px] text-charcoal-500">Tick the blocks you want, and use the arrows to change their order. This is saved on your login, so it follows you to any device. Other people keep their own layout.</p>
        </div>
      </div>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {AREAS.map((area) => {
          const list = orderBlocks(blocks.filter((b) => b.area === area), draft.order);
          if (list.length === 0) return null;
          return (
            <fieldset key={area} className="min-w-0">
              <legend className="mb-1 text-[10px] font-semibold tracking-wide text-charcoal-500 uppercase">{AREA_LABELS[area]}</legend>
              <ul className="divide-y divide-charcoal-100 rounded-md border border-charcoal-200">
                {list.map((b, i) => {
                  const on = !draft.hidden.includes(b.id);
                  return (
                    <li key={b.id} className={`flex items-center gap-2 px-2 py-1 ${on ? "" : "bg-charcoal-50"}`}>
                      <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-[13px]">
                        <input type="checkbox" checked={on} onChange={() => toggle(b.id)} />
                        <span className={`truncate ${on ? "text-charcoal-800" : "text-charcoal-400"}`}>{b.name ?? b.title}</span>
                      </label>
                      <button type="button" className="rounded px-1 text-charcoal-500 hover:bg-charcoal-100 disabled:opacity-25" disabled={i === 0} onClick={() => move(area, b.id, -1)} aria-label={`Move ${b.name ?? b.title} up`}>↑</button>
                      <button type="button" className="rounded px-1 text-charcoal-500 hover:bg-charcoal-100 disabled:opacity-25" disabled={i === list.length - 1} onClick={() => move(area, b.id, 1)} aria-label={`Move ${b.name ?? b.title} down`}>↓</button>
                    </li>
                  );
                })}
              </ul>
            </fieldset>
          );
        })}
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <button type="button" className="btn-primary" disabled={pending} onClick={onSave}>Save layout</button>
        <button type="button" className="btn-outline" onClick={onCancel}>Cancel</button>
        <button type="button" className="ml-auto text-[12px] font-medium text-charcoal-500 hover:text-kudu-700" onClick={() => setDraft({ ...EMPTY_PREFS, collapsed: draft.collapsed })}>
          Reset to the standard layout
        </button>
      </div>
    </div>
  );
}
