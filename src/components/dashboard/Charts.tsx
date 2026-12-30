// Small server-rendered charts for the dashboard's Insights grid (no chart library).
// Marks follow the dataviz rules: thin bars, 4px rounded tops on the baseline, a 2px gap
// between stacked segments, a legend for 2+ series, hover tooltips, recessive axis.

export type Col = { key: string; label: string; tip?: string };
export type Series = { label: string; colour: string; values: Map<string, number> };

/** Colours for stacked series, checked for colour-blind separation (grey is the "context" slot). */
export const SERIES = {
  grey: "#8a93a3",
  blue: "#257de0",
  green: "#008a17",
  crimson: "#c95270",
} as const;

function ChartCard({ title, meta, headline, children }: { title: string; meta?: string; headline?: string; children: React.ReactNode }) {
  return (
    <figure className="card flex min-w-0 flex-col p-4">
      <figcaption className="mb-2">
        <div className="flex items-baseline justify-between gap-2">
          <span className="truncate text-[13px] font-semibold text-charcoal-900">{title}</span>
          {headline && <span className="shrink-0 text-[13px] font-semibold tabular-nums text-charcoal-800">{headline}</span>}
        </div>
        {meta && <div className="mt-0.5 text-[10px] font-medium tracking-wide text-charcoal-400 uppercase">{meta}</div>}
      </figcaption>
      {children}
    </figure>
  );
}

function Legend({ series }: { series: { label: string; colour: string }[] }) {
  if (series.length < 2) return null;
  return (
    <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-charcoal-600">
      {series.map((s) => (
        <span key={s.label} className="inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full" style={{ background: s.colour }} aria-hidden />
          {s.label}
        </span>
      ))}
    </div>
  );
}

/** Column chart, one column per `cols` entry, each stacked from the series (first series at the bottom). */
export function StackedBars({
  title,
  meta,
  cols,
  series,
  format = (n) => String(n),
  headline,
  empty = "Nothing in this period.",
}: {
  title: string;
  meta?: string;
  cols: Col[];
  series: Series[];
  format?: (n: number) => string;
  headline?: string;
  empty?: string;
}) {
  const totals = cols.map((c) => series.reduce((s, x) => s + (x.values.get(c.key) ?? 0), 0));
  const top = Math.max(1, ...totals);
  const grand = totals.reduce((a, b) => a + b, 0);
  const showTotals = cols.length <= 6;
  const thin = cols.length > 12;
  return (
    <ChartCard title={title} meta={meta} headline={headline}>
      {grand === 0 ? (
        <div className="flex h-40 items-center justify-center text-[13px] text-charcoal-400">{empty}</div>
      ) : (
        <div className="relative">
          <div className="pointer-events-none absolute inset-x-0 top-3 border-t border-dashed border-charcoal-100" aria-hidden />
          <div className="pointer-events-none absolute top-0.5 right-0 bg-white pl-1 text-[10px] text-charcoal-400 tabular-nums" aria-hidden>{format(top)}</div>
          <div className="flex h-40 items-end gap-1 border-b border-charcoal-200 pt-3" role="img" aria-label={`${title}: ${format(grand)} in total`}>
            {cols.map((c, i) => {
              const total = totals[i];
              const parts = series.map((s) => ({ s, v: s.values.get(c.key) ?? 0 })).filter((p) => p.v > 0);
              return (
                <div key={c.key} tabIndex={0} className="group relative flex h-full min-w-0 flex-1 flex-col items-center justify-end outline-none">
                  {showTotals && total > 0 && <span className="mb-0.5 text-[11px] font-semibold text-charcoal-700 tabular-nums">{format(total)}</span>}
                  <div className={`flex w-full flex-col-reverse gap-[2px] ${thin ? "max-w-4" : "max-w-9"}`} style={{ height: `${(total / top) * 100}%`, minHeight: total > 0 ? 3 : 0 }}>
                    {parts.map((p, j) => (
                      <div
                        key={p.s.label}
                        className={`w-full transition-opacity group-hover:opacity-80 ${j === parts.length - 1 ? "rounded-t-[4px]" : ""}`}
                        style={{ flexGrow: p.v, flexBasis: 0, minHeight: 2, background: p.s.colour }}
                      />
                    ))}
                  </div>
                  <div className="pointer-events-none absolute bottom-full z-10 mb-1 hidden min-w-28 rounded-md bg-charcoal-800 px-2 py-1.5 text-[11px] whitespace-nowrap text-white shadow-lg group-hover:block group-focus:block">
                    <div className="mb-0.5 font-semibold">{c.tip ?? c.label} · {format(total)}</div>
                    {series.map((s) => (
                      <div key={s.label} className="flex items-center gap-1.5">
                        <span className="h-1.5 w-1.5 rounded-full" style={{ background: s.colour }} aria-hidden />
                        <span className="flex-1">{s.label}</span>
                        <span className="tabular-nums">{format(s.values.get(c.key) ?? 0)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
          <div className="mt-1 flex gap-1 text-[10px] text-charcoal-500">
            {cols.map((c, i) => (
              <div key={c.key} className="min-w-0 flex-1 truncate text-center">{cols.length <= 12 || i % 2 === 0 ? c.label : ""}</div>
            ))}
          </div>
        </div>
      )}
      <Legend series={series} />
    </ChartCard>
  );
}

/** Conversion funnel: one bar per step, each as a share of the first, with the step-to-step rate. */
export function Funnel({ title, meta, steps, headline }: { title: string; meta?: string; steps: { label: string; value: number; href?: string }[]; headline?: string }) {
  const first = Math.max(1, steps[0]?.value ?? 0);
  return (
    <ChartCard title={title} meta={meta} headline={headline}>
      {steps[0]?.value ? (
        <ol className="flex h-40 flex-col justify-between">
          {steps.map((s, i) => {
            const prev = i > 0 ? steps[i - 1].value : 0;
            const rate = i > 0 && prev > 0 ? Math.round((s.value / prev) * 100) : null;
            const label = (
              <span className="flex items-baseline justify-between text-[11px]">
                <span className="text-charcoal-600">{s.label}</span>
                <span className="tabular-nums">
                  <span className="font-semibold text-charcoal-800">{s.value}</span>
                  {rate !== null && <span className="ml-1.5 text-charcoal-400">{rate}%</span>}
                </span>
              </span>
            );
            return (
              <li key={s.label} title={`${s.label}: ${s.value}${rate !== null ? ` (${rate}% of the step before)` : ""}`}>
                {s.href ? <a href={s.href} className="block hover:underline">{label}</a> : label}
                <div className="mt-0.5 h-2.5 rounded-r-[4px] bg-charcoal-50">
                  <div className="h-full rounded-r-[4px] bg-kudu-600" style={{ width: `${Math.max(s.value ? 1.5 : 0, (s.value / first) * 100)}%` }} />
                </div>
              </li>
            );
          })}
        </ol>
      ) : (
        <div className="flex h-40 items-center justify-center text-[13px] text-charcoal-400">No quotations in this period.</div>
      )}
    </ChartCard>
  );
}
