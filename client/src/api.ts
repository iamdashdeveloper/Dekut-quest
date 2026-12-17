import type { Feature, FeatureCollection } from 'geojson';
import type { BuildingPlace, LayersResponse, RouteOrigin, RouteResponse, SearchResponse } from './types';

const BASE = (
  import.meta.env.VITE_API_BASE_URL
  ?? 'https://dekut-quest.onrender.com/api'
).replace(/\/+$/, '');

async function get<T>(path: string, signal?: AbortSignal): Promise<T> {
  let res: Response;
  try {
    res = await fetch(BASE + path, { signal });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new Error('network');
  }
  if (!res.ok) throw new Error(`http-${res.status}`);
  return (await res.json()) as T;
}

export const api = {
  layers: () => get<LayersResponse>('/layers'),
  buildings: () => get<{ buildings: BuildingPlace[] }>('/buildings'),
  features: (layer: string, bbox?: string, limit = 900, signal?: AbortSignal) => {
    const b = bbox ? `bbox=${bbox}&` : '';
    return get<FeatureCollection>(`/features/${encodeURIComponent(layer)}?${b}limit=${limit}`, signal);
  },
  feature: (layer: string, id: string) =>
    get<Feature>(`/features/${encodeURIComponent(layer)}/${encodeURIComponent(id)}`),
  search: (q: string) => get<SearchResponse>(`/search?q=${encodeURIComponent(q)}`),
  route: (origin: RouteOrigin, destinationId: string) =>
    post<RouteResponse>('/route', { origin, destinationId }),
};

async function post<T>(path: string, body: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(BASE + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error('network');
  }
  if (!res.ok) {
    const payload = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(payload?.error ?? `http-${res.status}`);
  }
  return (await res.json()) as T;
}
