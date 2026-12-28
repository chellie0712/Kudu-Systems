import { getUser } from "@/auth";

export const dynamic = "force-dynamic";

// Address search for location fields, like Google Maps' drop-down.
//   GET ?q=text&session=token   -> { provider, suggestions: [{ id, main, secondary, lat?, lng? }] }
//   GET ?id=placeId&session=token -> { address, lat, lng, placeId }
// With GOOGLE_MAPS_API_KEY set, it uses Google Places (New). Without it, the free OpenStreetMap
// search (Photon by Komoot), which already returns coordinates, so it needs no second call.
// The key stays on the server: the browser never sees it.

export type PlaceSuggestion = { id: string; main: string; secondary: string; lat?: number; lng?: number };

const KEY = () => process.env.GOOGLE_MAPS_API_KEY?.trim() || "";
const COUNTRIES = () =>
  (process.env.MAPS_COUNTRIES ?? "za")
    .split(",")
    .map((c) => c.trim().toLowerCase())
    .filter((c) => /^[a-z]{2}$/.test(c))
    .slice(0, 15);
const SESSION_RE = /^[A-Za-z0-9_-]{8,64}$/;

export async function GET(req: Request) {
  const user = await getUser();
  if (!user) return Response.json({ error: "Not signed in." }, { status: 401 });
  const url = new URL(req.url);
  const q = (url.searchParams.get("q") ?? "").trim().slice(0, 200);
  const id = (url.searchParams.get("id") ?? "").trim();
  const session = url.searchParams.get("session") ?? "";
  const sessionToken = SESSION_RE.test(session) ? session : undefined;
  try {
    if (id) {
      if (!KEY()) return Response.json({ error: "Map search is not set up." }, { status: 400 });
      if (!/^[A-Za-z0-9_-]{10,300}$/.test(id)) return Response.json({ error: "Unknown place." }, { status: 400 });
      return Response.json(await googleDetails(id, sessionToken));
    }
    if (q.length < 3) return Response.json({ provider: KEY() ? "google" : "osm", suggestions: [] });
    if (KEY()) return Response.json({ provider: "google", suggestions: await googleSuggest(q, sessionToken) });
    return Response.json({ provider: "osm", suggestions: await osmSuggest(q) });
  } catch (e) {
    console.error("places", e);
    return Response.json({ error: "The map search is not answering. Type the address instead." }, { status: 502 });
  }
}

type GooglePrediction = { placeId: string; text?: { text: string }; structuredFormat?: { mainText?: { text: string }; secondaryText?: { text: string } } };

async function googleSuggest(input: string, sessionToken?: string): Promise<PlaceSuggestion[]> {
  const countries = COUNTRIES();
  const res = await fetch("https://places.googleapis.com/v1/places:autocomplete", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Goog-Api-Key": KEY() },
    body: JSON.stringify({ input, sessionToken, languageCode: "en", ...(countries.length ? { includedRegionCodes: countries } : {}) }),
    signal: AbortSignal.timeout(6000),
  });
  if (!res.ok) throw new Error(`Google Places autocomplete ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const data = (await res.json()) as { suggestions?: { placePrediction?: GooglePrediction }[] };
  return (data.suggestions ?? [])
    .map((s) => s.placePrediction)
    .filter((p): p is GooglePrediction => Boolean(p?.placeId))
    .slice(0, 6)
    .map((p) => ({
      id: p.placeId,
      main: p.structuredFormat?.mainText?.text ?? p.text?.text ?? "",
      secondary: p.structuredFormat?.secondaryText?.text ?? "",
    }));
}

async function googleDetails(placeId: string, sessionToken?: string) {
  const u = new URL(`https://places.googleapis.com/v1/places/${encodeURIComponent(placeId)}`);
  u.searchParams.set("languageCode", "en");
  if (sessionToken) u.searchParams.set("sessionToken", sessionToken);
  const res = await fetch(u, {
    headers: { "X-Goog-Api-Key": KEY(), "X-Goog-FieldMask": "id,displayName,formattedAddress,location" },
    signal: AbortSignal.timeout(6000),
  });
  if (!res.ok) throw new Error(`Google Places details ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const p = (await res.json()) as { id?: string; displayName?: { text?: string }; formattedAddress?: string; location?: { latitude: number; longitude: number } };
  const name = p.displayName?.text ?? "";
  const addr = p.formattedAddress ?? "";
  // A business or landmark: "Name, address", as Google Calendar shows it.
  const address = name && !addr.toLowerCase().startsWith(name.toLowerCase()) ? `${name}, ${addr}` : addr || name;
  return { address, lat: p.location?.latitude ?? null, lng: p.location?.longitude ?? null, placeId: p.id ?? placeId };
}

type PhotonFeature = {
  geometry: { coordinates: [number, number] };
  properties: { osm_type?: string; osm_id?: number; name?: string; housenumber?: string; street?: string; suburb?: string; district?: string; locality?: string; city?: string; county?: string; state?: string; postcode?: string; country?: string; countrycode?: string };
};

async function osmSuggest(q: string): Promise<PlaceSuggestion[]> {
  const countries = COUNTRIES();
  const u = new URL("https://photon.komoot.io/api/");
  u.searchParams.set("q", q);
  u.searchParams.set("limit", "10");
  u.searchParams.set("lang", "en");
  // Lean results toward South Africa (the middle of the country) when searching there.
  if (countries.length === 1 && countries[0] === "za") {
    u.searchParams.set("lat", "-28.5");
    u.searchParams.set("lon", "24.7");
  }
  const res = await fetch(u, { headers: { "User-Agent": "KuduCRM/1.0" }, signal: AbortSignal.timeout(6000) });
  if (!res.ok) throw new Error(`Photon ${res.status}`);
  const data = (await res.json()) as { features?: PhotonFeature[] };
  const seen = new Set<string>();
  const out: PlaceSuggestion[] = [];
  for (const f of data.features ?? []) {
    const p = f.properties;
    if (countries.length && p.countrycode && !countries.includes(p.countrycode.toLowerCase())) continue;
    const street = [p.housenumber, p.street].filter(Boolean).join(" ");
    const main = p.name && p.name !== p.street ? p.name : street || p.name || p.city || "";
    const secondary = [p.name && p.name !== p.street ? street : "", p.suburb || p.district, p.city || p.locality, p.state, p.postcode, p.country]
      .filter((x, i, a) => x && x !== main && a.indexOf(x) === i)
      .join(", ");
    const label = `${main}|${secondary}`;
    if (!main || seen.has(label)) continue;
    seen.add(label);
    const [lng, lat] = f.geometry.coordinates;
    out.push({ id: `osm:${p.osm_type ?? ""}${p.osm_id ?? out.length}`, main, secondary, lat, lng });
    if (out.length >= 6) break;
  }
  return out;
}
