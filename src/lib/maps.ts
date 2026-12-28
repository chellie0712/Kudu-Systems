// Directions links for a place: Google Maps or Waze. Used on the calendar (and safe in the browser).
// On a phone with the app installed, both links open the app; otherwise the website opens.

export type MapPlace = { address: string; lat?: number | null; lng?: number | null; placeId?: string | null };
export type MapsApp = "google" | "waze";

export const MAPS_APPS: { key: MapsApp; label: string }[] = [
  { key: "google", label: "Google Maps" },
  { key: "waze", label: "Waze" },
];

const hasCoords = (p: MapPlace) => typeof p.lat === "number" && typeof p.lng === "number" && Number.isFinite(p.lat) && Number.isFinite(p.lng);

/** A link that opens turn-by-turn directions to the place, from where the person is now. */
export function directionsUrl(app: MapsApp, p: MapPlace): string {
  const coords = hasCoords(p) ? `${p.lat},${p.lng}` : "";
  if (app === "waze") {
    return coords ? `https://waze.com/ul?ll=${encodeURIComponent(coords)}&navigate=yes` : `https://waze.com/ul?q=${encodeURIComponent(p.address)}&navigate=yes`;
  }
  const u = new URLSearchParams({ api: "1", destination: p.placeId || !coords ? p.address : coords, travelmode: "driving" });
  if (p.placeId) u.set("destination_place_id", p.placeId);
  return `https://www.google.com/maps/dir/?${u.toString()}`;
}

/** The app this device opens without asking, if the person chose one. */
export const MAPS_PREF_KEY = "kudu.maps.app";
