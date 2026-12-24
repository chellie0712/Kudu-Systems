import { addDays, dayKey, fromLocalInput } from "@/lib/format";
import { financialYear } from "@/lib/ledger/reports";

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const pad = (n: number) => String(n).padStart(2, "0");
const monthStart = (y: number, m: number) => { while (m < 1) { m += 12; y--; } while (m > 12) { m -= 12; y++; } return `${y}-${pad(m)}-01`; };
const dayBefore = (d: string) => dayKey(addDays(fromLocalInput(d)!, -1));

export type ReportPeriod = { fromDay: string; toDay: string; from: Date; to: Date; yearStart: Date; presets: { label: string; from: string; to: string }[] };

/** ?from=&to= (both inclusive), defaulting to the financial year to date. */
export function reportPeriod(sp: { from?: string; to?: string }, yearEndMonth: number): ReportPeriod {
  const today = dayKey(new Date());
  const fy = financialYear(today, yearEndMonth);
  const lastFy = financialYear(dayBefore(fy.from), yearEndMonth);
  const [y, m] = today.split("-").map(Number);
  const presets = [
    { label: `${fy.label} to date`, from: fy.from, to: today },
    { label: lastFy.label, from: lastFy.from, to: dayBefore(lastFy.toExclusive) },
    { label: "This month", from: monthStart(y, m), to: today },
    { label: "Last month", from: monthStart(y, m - 1), to: dayBefore(monthStart(y, m)) },
    { label: "Last 2 months (VAT period)", from: monthStart(y, m - 2), to: dayBefore(monthStart(y, m)) },
  ];
  const toDay = sp.to && DAY.test(sp.to) ? sp.to : today;
  const fromDay = sp.from && DAY.test(sp.from) && sp.from <= toDay ? sp.from : fy.from;
  return { fromDay, toDay, from: fromLocalInput(fromDay)!, to: addDays(fromLocalInput(toDay)!, 1), yearStart: fromLocalInput(financialYear(toDay, yearEndMonth).from)!, presets };
}
