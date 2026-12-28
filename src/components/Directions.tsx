"use client";

// A location people can tap for directions. Tapping the address opens the app this device
// remembers (Google Maps or Waze); the first time it asks which one. Both apps are always
// offered underneath as well.
import { useEffect, useState } from "react";
import { directionsUrl, MAPS_APPS, MAPS_PREF_KEY, type MapPlace, type MapsApp } from "@/lib/maps";

const readPref = (): MapsApp | null => {
  try {
    const v = localStorage.getItem(MAPS_PREF_KEY);
    return v === "google" || v === "waze" ? v : null;
  } catch {
    return null;
  }
};
const savePref = (v: MapsApp | null) => {
  try {
    if (v) localStorage.setItem(MAPS_PREF_KEY, v);
    else localStorage.removeItem(MAPS_PREF_KEY);
  } catch {}
};

const AppIcon = ({ app }: { app: MapsApp }) =>
  app === "google" ? (
    <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" aria-hidden><path fill="#EA4335" d="M12 2a7 7 0 00-7 7c0 5.2 7 13 7 13s7-7.8 7-13a7 7 0 00-7-7zm0 9.5A2.5 2.5 0 1112 6.5a2.5 2.5 0 010 5z" /></svg>
  ) : (
    <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" aria-hidden><path fill="#33CCFF" d="M12 3C7 3 3 6.6 3 11c0 2 .8 3.8 2.2 5.2-.2 1-.8 2-1.7 2.6 1.8.3 3.4-.3 4.5-1.2 1.2.4 2.6.6 4 .6 5 0 9-3.4 9-8.2S17 3 12 3z" /><circle cx="9" cy="10" r="1.1" fill="#1d2b36" /><circle cx="15" cy="10" r="1.1" fill="#1d2b36" /><path d="M8.8 13.2c1.6 1.4 4.8 1.4 6.4 0" stroke="#1d2b36" strokeWidth="1.2" fill="none" strokeLinecap="round" /></svg>
  );

export function DirectionsLink({ place, className = "" }: { place: MapPlace; className?: string }) {
  const [pref, setPref] = useState<MapsApp | null>(null);
  const [asking, setAsking] = useState(false);
  const [remember, setRemember] = useState(true);
  useEffect(() => setPref(readPref()), []);

  const choose = (app: MapsApp, keep: boolean) => {
    if (keep) {
      savePref(app);
      setPref(app);
    }
    setAsking(false);
  };
  const appLabel = (a: MapsApp) => MAPS_APPS.find((m) => m.key === a)!.label;

  return (
    <div className={className}>
      {pref ? (
        <a href={directionsUrl(pref, place)} target="_blank" rel="noreferrer" className="text-kudu-700 hover:underline" title={`Directions in ${appLabel(pref)}`} data-testid="location-link">
          {place.address}
        </a>
      ) : (
        <button type="button" onClick={() => setAsking((x) => !x)} className="text-left text-kudu-700 hover:underline" title="Get directions" data-testid="location-link">
          {place.address}
        </button>
      )}
      {asking && !pref && (
        <div className="mt-2 rounded-lg border border-charcoal-100 bg-charcoal-50 p-2.5" data-testid="maps-choice">
          <div className="mb-2 text-xs font-medium text-charcoal-700">Get directions with</div>
          <div className="flex gap-2">
            {MAPS_APPS.map((m) => (
              <a key={m.key} href={directionsUrl(m.key, place)} target="_blank" rel="noreferrer" onClick={() => choose(m.key, remember)} className="btn-outline flex items-center gap-1.5 bg-white">
                <AppIcon app={m.key} />
                {m.label}
              </a>
            ))}
          </div>
          <label className="mt-2 flex items-center gap-2 text-xs text-charcoal-600">
            <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} className="h-3.5 w-3.5 accent-kudu-600" />
            Always use this app on this device
          </label>
        </div>
      )}
      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-charcoal-500">
        {MAPS_APPS.map((m) => (
          <a key={m.key} href={directionsUrl(m.key, place)} target="_blank" rel="noreferrer" onClick={() => pref && choose(m.key, true)} className="flex items-center gap-1 hover:text-charcoal-800 hover:underline">
            <AppIcon app={m.key} />
            {m.label}
          </a>
        ))}
        {pref && (
          <button type="button" onClick={() => (savePref(null), setPref(null))} className="hover:underline" title={`Tapping the address opens ${appLabel(pref)}. Ask each time instead.`}>
            Ask each time
          </button>
        )}
      </div>
    </div>
  );
}
