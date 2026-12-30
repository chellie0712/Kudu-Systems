"use client";

import { useEffect } from "react";

// Pins a document's amount block (banking details + totals) to the bottom of the last printed
// page of the quote/invoice, like Sage does, however many pages the lines take. CSS can't place
// a block at the bottom of "whatever page it lands on", so just before printing (Print button,
// or the Download PDF renderer calling window.__kuduFitPrint) the document is measured at A4
// width and an empty spacer above the block is sized to push it down to the page bottom.

const A4_WIDTH = "186mm"; // 210mm minus the 12mm @page margins
const A4_HEIGHT = "273mm"; // 297mm minus the 12mm @page margins
/** Room lost at each page break: rows never split, so a break can leave a gap of up to a row. */
const BREAK_SLACK = 40;
/** Keeps rounding from pushing the block onto a page of its own. */
const SAFETY = 12;

function mmToPx(mm: string) {
  const probe = document.createElement("div");
  probe.style.cssText = `position:absolute;visibility:hidden;height:${mm}`;
  document.body.appendChild(probe);
  const px = probe.getBoundingClientRect().height;
  probe.remove();
  return px;
}

function fit() {
  const pageH = mmToPx(A4_HEIGHT);
  document.querySelectorAll<HTMLElement>("[data-pin-root]").forEach((root) => {
    const block = root.querySelector<HTMLElement>("[data-pin-block]");
    const spacer = root.querySelector<HTMLElement>("[data-pin-spacer]");
    if (!block || !spacer) return;
    const prevWidth = root.style.width;
    root.style.width = A4_WIDTH;
    // 1px, not 0: an empty 0-height box lets the margins around it collapse together, which
    // would make the measurement 24px short once the spacer has a height.
    spacer.style.height = "1px";
    const rootTop = root.getBoundingClientRect().top;
    const blockRect = block.getBoundingClientRect();
    const theadH = root.querySelector("thead")?.getBoundingClientRect().height ?? 0;
    const T = blockRect.height;
    let H = blockRect.top - rootTop;
    // Each page the item table runs onto repeats its header row and may leave a gap.
    for (let i = 0; i < 3; i++) {
      const breaks = Math.floor(H / pageH);
      H = blockRect.top - rootTop + breaks * (theadH + BREAK_SLACK);
    }
    const used = H % pageH;
    const target = used + T <= pageH ? pageH - used - T : 2 * pageH - used - T;
    spacer.style.height = `${1 + Math.max(0, Math.floor(target - SAFETY))}px`;
    root.style.width = prevWidth;
  });
}

function reset() {
  document.querySelectorAll<HTMLElement>("[data-pin-root] [data-pin-spacer]").forEach((s) => (s.style.height = ""));
}

export function PrintPin() {
  useEffect(() => {
    const w = window as typeof window & { __kuduFitPrint?: () => void };
    w.__kuduFitPrint = fit;
    window.addEventListener("beforeprint", fit);
    window.addEventListener("afterprint", reset);
    return () => {
      window.removeEventListener("beforeprint", fit);
      window.removeEventListener("afterprint", reset);
      delete w.__kuduFitPrint;
    };
  }, []);
  return null;
}
