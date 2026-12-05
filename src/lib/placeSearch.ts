/** Place suggestions for the calendar's "Local" field, served by the local bridge (Photon/OSM). */
export interface PlaceSuggestion {
  name: string;
  address: string;
  lat?: number;
  lon?: number;
}

const cache = new Map<string, PlaceSuggestion[]>();

export async function searchPlaces(query: string, signal?: AbortSignal): Promise<PlaceSuggestion[]> {
  const q = query.trim();
  if (q.length < 3) return [];
  const key = q.toLowerCase();
  const hit = cache.get(key);
  if (hit) return hit;
  const res = await fetch(`/__pore_web/places?q=${encodeURIComponent(q)}`, {
    headers: { 'X-Pore-Client': '1' },
    signal,
  });
  if (!res.ok) throw new Error('Busca de lugares indisponível');
  const data = (await res.json()) as { ok?: boolean; places?: PlaceSuggestion[] };
  const places = Array.isArray(data.places) ? data.places : [];
  cache.set(key, places);
  if (cache.size > 200) cache.delete(cache.keys().next().value as string);
  return places;
}
