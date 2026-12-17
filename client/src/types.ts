import type { Feature, Geometry, LineString, Point } from 'geojson';

export interface LayerMeta {
  layer: string;
  geomType: string;
  srid: number;
  count: number;
  extent: [number, number, number, number] | null;
  nameCol: string | null;
}

export interface LayersResponse {
  layers: LayerMeta[];
}

export interface SearchResult {
  layer: string;
  category: string;
  geomType: string;
  id: string;
  name: string | null;
  properties: Record<string, unknown>;
  centroid: Geometry | null;
}

export interface SearchResponse {
  results: SearchResult[];
}

export interface Selection {
  layer: string;
  feature: Feature;
}

export interface BuildingPlace {
  id: string;
  name: string;
  location: Point;
}

export type RouteOrigin =
  | { type: 'gps'; longitude: number; latitude: number }
  | { type: 'building'; id: string };

export interface RouteResponse {
  route: Feature<LineString>;
  start: Feature<Point>;
  end: Feature<Point>;
  distanceMeters: number;
  estimatedMinutes: number;
}
