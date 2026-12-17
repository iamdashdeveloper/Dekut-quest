import { quoteIdent, type LayerInfo } from './schema.js';

export interface BBox { minx: number; miny: number; maxx: number; maxy: number; }

/**
 * Build a FeatureCollection query for a whitelisted layer.
 * Identifiers come only from the introspected registry (never from user input);
 * the geometry column NAME is bound as a parameter and bbox/limit/offset are values.
 */
export function featureCollectionSql(
  layer: LayerInfo,
  bbox: BBox | null,
  limit: number,
  offset: number,
): { sql: string; params: unknown[] } {
  const t = `${quoteIdent(layer.schema)}.${quoteIdent(layer.table)}`;
  const geom = quoteIdent(layer.geomCol);
  const idExpr = layer.pk ? `${quoteIdent(layer.pk)}::text` : 'NULL';

  const params: unknown[] = [layer.geomCol]; // $1 = geometry column name (jsonb key removal)
  let where = 'TRUE';
  if (bbox) {
    params.push(bbox.minx, bbox.miny, bbox.maxx, bbox.maxy);
    const i = params.length - 3; // index of minx
    where = `ST_Intersects(${geom}, ST_Transform(ST_MakeEnvelope($${i}, $${i + 1}, $${i + 2}, $${i + 3}, 4326), ${layer.srid}))`;
  }
  params.push(limit, offset);
  const lim = `$${params.length - 1}`;
  const off = `$${params.length}`;

  const sql = `
    SELECT jsonb_build_object(
      'type', 'FeatureCollection',
      'features', COALESCE(jsonb_agg(feature), '[]'::jsonb)
    ) AS geojson
    FROM (
      SELECT jsonb_build_object(
        'type', 'Feature',
        'id', ${idExpr},
        'geometry', ST_AsGeoJSON(ST_Transform(${geom}, 4326))::jsonb,
        'properties', to_jsonb(t) - $1
      ) AS feature
      FROM ${t} t
      WHERE ${where}
      ORDER BY ${idExpr} NULLS LAST
      LIMIT ${lim} OFFSET ${off}
    ) f`;

  return { sql, params };
}

export function singleFeatureSql(layer: LayerInfo, id: string): { sql: string; params: unknown[] } {
  if (!layer.pk) return { sql: 'SELECT NULL::jsonb AS feature', params: [] };
  const t = `${quoteIdent(layer.schema)}.${quoteIdent(layer.table)}`;
  const geom = quoteIdent(layer.geomCol);
  const sql = `
    SELECT jsonb_build_object(
      'type', 'Feature',
      'id', ${quoteIdent(layer.pk)}::text,
      'geometry', ST_AsGeoJSON(ST_Transform(${geom}, 4326))::jsonb,
      'properties', to_jsonb(t) - $2
    ) AS feature
    FROM ${t} t
    WHERE ${quoteIdent(layer.pk)}::text = $1`;
  return { sql, params: [id, layer.geomCol] };
}

export function searchLayerSql(layer: LayerInfo, perLayerLimit: number): string | null {
  if (!layer.pk || layer.textCols.length === 0) return null;
  const t = `${quoteIdent(layer.schema)}.${quoteIdent(layer.table)}`;
  const geom = quoteIdent(layer.geomCol);
  const isBuildings = layer.table.toLowerCase() === 'buildings';
  const nameCol = isBuildings ? layer.nameCol : null;
  if (isBuildings && !nameCol) return null;
  const searchableCols = nameCol ? [nameCol] : layer.textCols;
  const conds = searchableCols
    .map((c) => `${quoteIdent(c)}::text ILIKE $1 ESCAPE '\\'`)
    .join(' OR ');
  const namedBuildingsOnly = nameCol
    ? `AND NULLIF(BTRIM(${quoteIdent(nameCol)}::text), '') IS NOT NULL
       AND LOWER(BTRIM(${quoteIdent(nameCol)}::text)) <> 'unnamed'`
    : '';
  return `
    SELECT ${quoteIdent(layer.pk)}::text AS id,
           to_jsonb(t) AS properties,
           ST_AsGeoJSON(ST_Centroid(ST_Transform(${geom}, 4326)))::jsonb AS centroid
    FROM ${t} t
    WHERE (${conds})
      ${namedBuildingsOnly}
    LIMIT ${perLayerLimit}`;
}

export function namedBuildingsSql(layer: LayerInfo): string | null {
  if (!layer.pk || !layer.nameCol) return null;
  const table = `${quoteIdent(layer.schema)}.${quoteIdent(layer.table)}`;
  const name = quoteIdent(layer.nameCol);
  const geom = quoteIdent(layer.geomCol);
  return `
    SELECT ${quoteIdent(layer.pk)}::text AS id,
           ${name}::text AS name,
           ST_AsGeoJSON(ST_PointOnSurface(${geom}))::jsonb AS location
    FROM ${table}
    WHERE NULLIF(BTRIM(${name}::text), '') IS NOT NULL
      AND LOWER(BTRIM(${name}::text)) <> 'unnamed'
    ORDER BY LOWER(BTRIM(${name}::text)), ${quoteIdent(layer.pk)}`;
}

export function namedBuildingPointSql(layer: LayerInfo): string | null {
  if (!layer.pk || !layer.nameCol) return null;
  const table = `${quoteIdent(layer.schema)}.${quoteIdent(layer.table)}`;
  const name = quoteIdent(layer.nameCol);
  const geom = quoteIdent(layer.geomCol);
  return `
    SELECT ST_AsGeoJSON(ST_PointOnSurface(${geom}))::jsonb AS location
    FROM ${table}
    WHERE ${quoteIdent(layer.pk)}::text = $1
      AND NULLIF(BTRIM(${name}::text), '') IS NOT NULL
      AND LOWER(BTRIM(${name}::text)) <> 'unnamed'`;
}

export const nearestRoutingVertexSql = `
  WITH components AS (
    SELECT component, node, count(*) OVER (PARTITION BY component) AS node_count
    FROM pgr_connectedComponents(
      'SELECT id, source, target, cost, reverse_cost FROM public.dekut_routing_edges'
    )
  ),
  main_component AS (
    SELECT component
    FROM components
    ORDER BY node_count DESC
    LIMIT 1
  )
  SELECT vertex.id,
         ST_Distance(
           vertex.the_geom::geography,
           ST_SetSRID(ST_MakePoint($1, $2), 4326)::geography
         ) AS distance_meters
  FROM public.dekut_routing_edges_vertices_pgr AS vertex
  JOIN components ON components.node = vertex.id
  JOIN main_component USING (component)
  ORDER BY vertex.the_geom <-> ST_SetSRID(ST_MakePoint($1, $2), 4326)
  LIMIT 1`;

export const routedLineSql = `
  WITH path AS (
    SELECT path_seq, node, edge
    FROM pgr_dijkstra(
      'SELECT id, source, target, cost, reverse_cost FROM public.dekut_routing_edges',
      $1::bigint,
      $2::bigint,
      false
    )
  ),
  edge_lines AS (
    SELECT path.path_seq,
           CASE WHEN path.node = edge.source THEN edge.geom ELSE ST_Reverse(edge.geom) END AS geom
    FROM path
    JOIN public.dekut_routing_edges AS edge ON edge.id = path.edge
    WHERE path.edge <> -1
  ),
  network_line AS (
    SELECT ST_MakeLine(geom ORDER BY path_seq) AS geom
    FROM edge_lines
  ),
  route_points AS (
    SELECT 0::bigint AS seq, ST_SetSRID(ST_MakePoint($3, $4), 4326) AS geom
    UNION ALL
    SELECT (dumped.path[1] + 1)::bigint, dumped.geom
    FROM network_line
    CROSS JOIN LATERAL ST_DumpPoints(network_line.geom) AS dumped
    UNION ALL
    SELECT 2147483647::bigint, ST_SetSRID(ST_MakePoint($5, $6), 4326)
  ),
  final_line AS (
    SELECT ST_MakeLine(geom ORDER BY seq) AS geom
    FROM route_points
  )
  SELECT CASE
           WHEN EXISTS (SELECT 1 FROM edge_lines) OR $1::bigint = $2::bigint
           THEN ST_AsGeoJSON(final_line.geom)::jsonb
           ELSE NULL
         END AS geometry,
         CASE
           WHEN EXISTS (SELECT 1 FROM edge_lines) OR $1::bigint = $2::bigint
           THEN ST_Length(final_line.geom::geography)
           ELSE NULL
         END AS distance_meters
  FROM final_line`;
