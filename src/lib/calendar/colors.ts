// Event colours. Each maps to one of Google Calendar's 11 event colour ids, so a colour chosen
// in Kudu shows the same in Google and the other way round.

export type CalColor = { key: string; label: string; bg: string; text: string; googleId: string };

export const EVENT_COLORS: CalColor[] = [
  { key: "red", label: "Red", bg: "#d50000", text: "#fff", googleId: "11" },
  { key: "pink", label: "Pink", bg: "#e67c73", text: "#fff", googleId: "4" },
  { key: "orange", label: "Orange", bg: "#f4511e", text: "#fff", googleId: "6" },
  { key: "yellow", label: "Yellow", bg: "#f6bf26", text: "#1f2937", googleId: "5" },
  { key: "green", label: "Green", bg: "#0b8043", text: "#fff", googleId: "10" },
  { key: "mint", label: "Mint", bg: "#33b679", text: "#fff", googleId: "2" },
  { key: "teal", label: "Teal", bg: "#039be5", text: "#fff", googleId: "7" },
  { key: "blue", label: "Blue", bg: "#3f51b5", text: "#fff", googleId: "9" },
  { key: "lilac", label: "Lilac", bg: "#7986cb", text: "#fff", googleId: "1" },
  { key: "purple", label: "Purple", bg: "#8e24aa", text: "#fff", googleId: "3" },
  { key: "grey", label: "Grey", bg: "#616161", text: "#fff", googleId: "8" },
];
export const colorByKey = (k: string) => EVENT_COLORS.find((c) => c.key === k);
export const colorFromGoogle = (id?: string | null) => EVENT_COLORS.find((c) => c.googleId === id)?.key ?? "";

/** The calendars shown in the sidebar, which can each be switched on and off. */
export const CALENDARS = [
  { key: "jobs", label: "Job cards", bg: "#a3142e", text: "#fff" },
  { key: "appointments", label: "Customer appointments", bg: "#334155", text: "#fff" },
  { key: "other", label: "Other events and Google", bg: "#039be5", text: "#fff" },
  { key: "leave", label: "Leave", bg: "#d1fae5", text: "#065f46" },
  { key: "holidays", label: "Public holidays", bg: "#fef3c7", text: "#92400e" },
] as const;
export type CalendarKey = (typeof CALENDARS)[number]["key"];
