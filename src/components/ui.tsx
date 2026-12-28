import Link from "next/link";

export function PageHeader({
  title,
  subtitle,
  actions,
  back,
}: {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  actions?: React.ReactNode;
  back?: { href: string; label: string };
}) {
  return (
    <div className="no-print mb-5">
      {back && (
        <Link href={back.href} className="mb-2 inline-flex items-center gap-1 text-[13px] font-medium text-charcoal-500 hover:text-kudu-700">
          <svg className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden>
            <path strokeLinecap="round" strokeLinejoin="round" d="M15 18l-6-6 6-6" />
          </svg>
          {back.label}
        </Link>
      )}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl leading-tight font-semibold tracking-tight text-charcoal-900">{title}</h1>
          {subtitle && <p className="mt-0.5 text-[13px] text-charcoal-500">{subtitle}</p>}
        </div>
        {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
      </div>
    </div>
  );
}

const statusColours: Record<string, string> = {
  DRAFT: "bg-charcoal-50 text-charcoal-600 ring-charcoal-200",
  SENT: "bg-sky-50 text-sky-700 ring-sky-200",
  ACCEPTED: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  DECLINED: "bg-kudu-50 text-kudu-700 ring-kudu-200",
  EXPIRED: "bg-amber-50 text-amber-800 ring-amber-200",
  SCHEDULED: "bg-sky-50 text-sky-700 ring-sky-200",
  IN_PROGRESS: "bg-amber-50 text-amber-800 ring-amber-200",
  COMPLETED: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  CANCELLED: "bg-charcoal-50 text-charcoal-500 ring-charcoal-200 line-through",
  PARTIALLY_PAID: "bg-amber-50 text-amber-800 ring-amber-200",
  PAID: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  OVERDUE: "bg-kudu-600 text-white ring-kudu-600",
};

export function StatusBadge({ status }: { status: string }) {
  return (
    <span className={`inline-flex items-center rounded-full px-2 py-px text-[11px] font-medium whitespace-nowrap capitalize ring-1 ring-inset ${statusColours[status] ?? "bg-charcoal-50 text-charcoal-600 ring-charcoal-200"}`}>
      {status.replace(/_/g, " ").toLowerCase()}
    </span>
  );
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <div className="px-4 py-8 text-center text-[13px] text-charcoal-500">{children}</div>;
}

export function Field({
  label,
  children,
  className = "",
}: {
  label: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <label className={`block ${className}`}>
      <span className="label">{label}</span>
      {children}
    </label>
  );
}

export function SectionTitle({ children }: { children: React.ReactNode }) {
  return <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold text-charcoal-900">
      <span className="h-3.5 w-[3px] rounded-full bg-kudu-600" aria-hidden />
      {children}
    </h2>;
}

export function Flash({ message, tone = "ok" }: { message?: string; tone?: "ok" | "error" }) {
  if (!message) return null;
  return (
    <div
      className={`no-print mb-4 rounded-lg p-3 text-sm ring-1 ring-inset ${
        tone === "ok" ? "bg-emerald-50 text-emerald-800 ring-emerald-200" : "bg-kudu-50 text-kudu-700 ring-kudu-200"
      }`}
    >
      {message}
    </div>
  );
}

/** Numbered section card used by the Job Card & Service Warranty (form and printout). */
export function NumberedSection({
  n,
  title,
  children,
  className = "",
}: {
  n: number;
  title: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section className={`break-inside-avoid overflow-hidden rounded-lg border border-charcoal-200 bg-white ${className}`}>
      <div className="flex items-center gap-2 bg-charcoal-800 px-3 py-2 text-sm font-bold tracking-wide text-white">
        <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-kudu-600 text-[11px]">{n}</span>
        {title}
      </div>
      <div className="border-l-4 border-kudu-600 p-4">{children}</div>
    </section>
  );
}
