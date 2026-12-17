import type { FastifyInstance } from 'fastify';
import { pool } from './db.js';
import {
  searchLayerSql,
  featureCollectionSql,
  singleFeatureSql,
  namedBuildingsSql,
  namedBuildingPointSql,
  nearestRoutingVertexSql,
  routedLineSql,
  type BBox,
} from './sql.js';
import type { LayerInfo } from './schema.js';

interface Ctx { layers: Map<string, LayerInfo>; }
type RouteOrigin =
  | { type: 'gps'; longitude: number; latitude: number }
  | { type: 'building'; id: string };

interface PointGeometry {
  type: 'Point';
  coordinates: [number, number];
}

export async function registerRoutes(app: FastifyInstance, ctx: Ctx): Promise<void> {
  const { layers } = ctx;

  app.get('/api/health', async () => {
    const t0 = Date.now();
    await pool.query('SELECT 1');
    return { ok: true, db: 'up', latencyMs: Date.now() - t0, layers: layers.size };
  });

  app.get('/api/layers', async () => ({
    layers: [...layers.values()].map((l) => ({
      layer: l.layer,
      geomType: l.geomType,
      srid: l.srid,
      count: l.count,
      extent: l.extent,
      nameCol: l.nameCol,
    })),
  }));

  app.get('/api/buildings', async (_req, reply) => {
    const buildings = findBuildingsLayer(layers);
    const sql = buildings ? namedBuildingsSql(buildings) : null;
    if (!buildings || !sql) {
      return reply.code(503).send({ error: 'Named building data is unavailable.' });
    }
    const { rows } = await pool.query<{ id: string; name: string; location: PointGeometry }>(sql);
    return { buildings: rows };
  });

  app.post('/api/route', async (req, reply) => {
    const body = req.body as { origin?: unknown; destinationId?: unknown } | null;
    if (!body || !isRouteOrigin(body.origin) || typeof body.destinationId !== 'string' || !body.destinationId) {
      return reply.code(400).send({ error: 'Provide a valid route origin and destination building.' });
    }
    if (body.origin.type === 'gps' && (
      !Number.isFinite(body.origin.longitude) || body.origin.longitude < -180 || body.origin.longitude > 180 ||
      !Number.isFinite(body.origin.latitude) || body.origin.latitude < -90 || body.origin.latitude > 90
    )) {
      return reply.code(400).send({ error: 'The current location coordinates are invalid.' });
    }

    const network = await pool.query<{ edges: string | null; vertices: string | null }>(
      `SELECT to_regclass('public.dekut_routing_edges')::text AS edges,
              to_regclass('public.dekut_routing_edges_vertices_pgr')::text AS vertices`,
    );
    if (!network.rows[0]?.edges || !network.rows[0]?.vertices) {
      return reply.code(503).send({ error: 'The walking network is not prepared. Run scripts/setup-routing.sql once.' });
    }

    const buildings = findBuildingsLayer(layers);
    const pointSql = buildings ? namedBuildingPointSql(buildings) : null;
    if (!buildings || !pointSql) {
      return reply.code(503).send({ error: 'Named building data is unavailable.' });
    }

    const destination = await getBuildingPoint(pointSql, body.destinationId);
    if (!destination) return reply.code(404).send({ error: 'Destination building not found.' });

    let origin: PointGeometry;
    if (body.origin.type === 'gps') {
      origin = { type: 'Point', coordinates: [body.origin.longitude, body.origin.latitude] };
    } else {
      const buildingPoint = await getBuildingPoint(pointSql, body.origin.id);
      if (!buildingPoint) return reply.code(404).send({ error: 'Starting building not found.' });
      origin = buildingPoint;
    }

    const startVertex = await nearestRoutingVertex(origin.coordinates);
    const endVertex = await nearestRoutingVertex(destination.coordinates);
    if (!startVertex || !endVertex) {
      return reply.code(503).send({ error: 'The walking network has no routable road vertices.' });
    }
    if (startVertex.distanceMeters > 1000) {
      return reply.code(422).send({ error: 'Your starting point is too far from the campus walking network.' });
    }
    if (endVertex.distanceMeters > 1000) {
      return reply.code(422).send({ error: 'The destination is too far from the campus walking network.' });
    }

    const { rows } = await pool.query<{ geometry: Record<string, unknown> | null; distance_meters: number | null }>(
      routedLineSql,
      [
        startVertex.id,
        endVertex.id,
        origin.coordinates[0],
        origin.coordinates[1],
        destination.coordinates[0],
        destination.coordinates[1],
      ],
    );
    const route = rows[0];
    if (!route?.geometry || route.distance_meters === null) {
      return reply.code(404).send({ error: 'No connected walking route was found between those points.' });
    }

    const distanceMeters = Math.round(Number(route.distance_meters));
    return {
      route: {
        type: 'Feature',
        properties: {},
        geometry: route.geometry,
      },
      start: { type: 'Feature', properties: { kind: 'start' }, geometry: origin },
      end: { type: 'Feature', properties: { kind: 'destination' }, geometry: destination },
      distanceMeters,
      estimatedMinutes: Math.max(1, Math.round(distanceMeters / 80)),
    };
  });

  app.get('/api/features/:layer', async (req, reply) => {
    const { layer: name } = req.params as { layer: string };
    const layer = layers.get(name);
    if (!layer) return reply.code(404).send({ error: `Unknown layer: ${name}` });

    const q = req.query as Record<string, string | undefined>;
    let bbox: BBox | null = null;
    if (q.bbox) {
      const parts = q.bbox.split(',').map(Number);
      if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n))) {
        return reply.code(400).send({ error: 'bbox must be minx,miny,maxx,maxy' });
      }
      const [minx, miny, maxx, maxy] = parts;
      bbox = { minx, miny, maxx, maxy };
    }
    const limit = clampInt(q.limit, 500, 1, 2000);
    const offset = clampInt(q.offset, 0, 0, Number.MAX_SAFE_INTEGER);

    const { sql, params } = featureCollectionSql(layer, bbox, limit, offset);
    const { rows } = await pool.query<{ geojson: unknown }>(sql, params);
    return rows[0].geojson;
  });

  app.get('/api/features/:layer/:id', async (req, reply) => {
    const { layer: name, id } = req.params as { layer: string; id: string };
    const layer = layers.get(name);
    if (!layer) return reply.code(404).send({ error: `Unknown layer: ${name}` });

    const { sql, params } = singleFeatureSql(layer, id);
    const { rows } = await pool.query<{ feature: unknown }>(sql, params);
    if (!rows[0]?.feature) return reply.code(404).send({ error: 'Feature not found' });
    return rows[0].feature;
  });

  app.get('/api/search', async (req) => {
    const q = ((req.query as Record<string, string | undefined>).q ?? '').trim();
    if (!q) return { results: [] };

    // Escape ILIKE wildcards in user input; ESCAPE '' is set in the SQL.
    const needle = `%${q.replace(/[\\%_]/g, (c) => '\\' + c)}%`;

    const jobs = [...layers.values()].map(async (layer) => {
      const sql = searchLayerSql(layer, 8);
      if (!sql) return [];
      try {
        const { rows } = await pool.query<{
          id: string; properties: Record<string, unknown>; centroid: unknown;
        }>(sql, [needle]);
        return rows.map((r) => ({
          layer: layer.layer,
          category: layer.layer,
          geomType: layer.geomType,
          id: r.id,
          name: layer.nameCol ? (r.properties[layer.nameCol] ?? null) : null,
          properties: r.properties,
          centroid: r.centroid,
        }));
      } catch (err) {
        req.log.warn(err, `search failed on layer ${layer.layer}`);
        return [];
      }
    });

    const settled = await Promise.all(jobs);
    return { results: settled.flat().slice(0, 30) };
  });
}

function findBuildingsLayer(layers: Map<string, LayerInfo>): LayerInfo | undefined {
  return [...layers.values()].find((layer) => layer.table.toLowerCase() === 'buildings');
}

function isRouteOrigin(value: unknown): value is RouteOrigin {
  if (!value || typeof value !== 'object') return false;
  const origin = value as Record<string, unknown>;
  if (origin.type === 'building') return typeof origin.id === 'string' && origin.id.length > 0;
  return origin.type === 'gps' &&
    typeof origin.longitude === 'number' &&
    typeof origin.latitude === 'number';
}

async function getBuildingPoint(sql: string, id: string): Promise<PointGeometry | null> {
  const { rows } = await pool.query<{ location: PointGeometry | null }>(sql, [id]);
  return rows[0]?.location ?? null;
}

async function nearestRoutingVertex(
  coordinates: [number, number],
): Promise<{ id: string; distanceMeters: number } | null> {
  const { rows } = await pool.query<{ id: string; distance_meters: number }>(
    nearestRoutingVertexSql,
    coordinates,
  );
  const vertex = rows[0];
  return vertex ? { id: vertex.id, distanceMeters: Number(vertex.distance_meters) } : null;
}

function clampInt(raw: string | undefined, fallback: number, min: number, max: number): number {
  const n = parseInt(raw ?? '', 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(Math.max(n, min), max);
}
