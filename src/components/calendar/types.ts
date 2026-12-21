import type { WItem } from "./shared";

/** Where on screen something was clicked, to place a popover beside it. */
export type Anchor = { x: number; y: number };
export type NewRange = { ws: number; we: number; allDay: boolean };

/** What every view calls back into the calendar for. */
export type Handlers = {
  onCreate: (r: NewRange, at: Anchor) => void;
  onOpen: (item: WItem, at: Anchor) => void;
  onMove: (item: WItem, ws: number, we: number, allDay: boolean) => void;
  onMore: (day: number, at: Anchor) => void;
};
