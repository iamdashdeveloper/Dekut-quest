import type { Pool } from 'pg';

export interface LayerInfo {
  /** Public API name for the layer (used in /api/features/:layer). */
  layer: string;
  schema: string;
  table: string;
  geomCol: string;
  geomType: string;
  srid: number;
  pk: string | null;
  /** All text-like columns — the searchable attribute set actually present. */
  textCols: string[];
  /** Best-guess human-readable name column (never invented — picked from textCols). */
  nameCol: string | null;
  count: number;
  /** [minX, minY, maxX, maxY] in EPSG:4326, or null for an empty table. */
  extent: [number, number, number, number] | null;
}

export const quoteIdent = (s: string): string => '"' + s.replace(/"/g, '""') + '"';

const NAME_HINT = /(name|title|label|block|building|hall|block_name)/i;

/**
 * Phase 1 of the brief: discover the real geometry columns, types, SRIDs,
 * primary keys and descriptive attributes. Nothing is assumed here — the
 * registry below drives every route, so the API adapts to the actual schema.
 */
export async function inspectSchema(pool: Pool): Promise<Map<string, LayerInfo>> {
  const { rows: geoms } = await pool.query<{
    schema: string; table: string; geom: string; type: string; srid: number;
  }>(`
    SELECT f_table_schema AS schema, f_table_name AS table,
           f_geometry_column AS geom, type, srid
    FROM geometry_columns
    WHERE f_table_name NOT LIKE 'dekut_routing_%'
    ORDER BY f_table_schema, f_table_name
  `);

  const layers = new Map<string, LayerInfo>();

  for (const g of geoms) {
    const pkRes = await pool.query<{ col: string }>(
      `SELECT kcu.column_name AS col
       FROM information_schema.table_constraints tc
       JOIN information_schema.key_column_usage kcu
         ON tc.constraint_name = kcu.constraint_name
        AND tc.table_schema   = kcu.table_schema
        AND tc.table_name     = kcu.table_name
       WHERE tc.constraint_type = 'PRIMARY KEY'
         AND tc.table_schema = $1 AND tc.table_name = $2
       ORDER BY kcu.ordinal_position`,
      [g.schema, g.table],
    );
    const pk = pkRes.rows.length ? pkRes.rows[0].col : null;

    const colRes = await pool.query<{ col: string; type: string }>(
      `SELECT column_name AS col, data_type AS type
       FROM information_schema.columns
       WHERE table_schema = $1 AND table_name = $2 AND column_name <> $3
       ORDER BY ordinal_position`,
      [g.schema, g.table, g.geom],
    );
    const textCols = colRes.rows
      .filter((c) => ['character varying', 'text', 'character', 'name'].includes(c.type))
      .map((c) => c.col);
    const nameCol = textCols.find((c) => NAME_HINT.test(c)) ?? textCols[0] ?? null;

    const t = `${quoteIdent(g.schema)}.${quoteIdent(g.table)}`;
    const geom = quoteIdent(g.geom);
    const countRes = await pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${t}`);

    let extent: LayerInfo['extent'] = null;
    try {
      const extRes = await pool.query<{ x1: number; y1: number; x2: number; y2: number }>(
        `SELECT ST_XMin(e) AS x1, ST_YMin(e) AS y1, ST_XMax(e) AS x2, ST_YMax(e) AS y2
         FROM (SELECT ST_Extent(ST_Transform(${geom}, 4326)) AS e FROM ${t}) s`,
      );
      const r = extRes.rows[0];
      if (r && r.x1 !== null && r.x1 !== undefined) {
        extent = [Number(r.x1), Number(r.y1), Number(r.x2), Number(r.y2)];
      }
    } catch {
      // Empty table — extent stays null.
    }

    // Public layer name = table name; disambiguate cross-schema duplicates.
    let publicName = g.table;
    if (layers.has(publicName)) publicName = `${g.schema}.${g.table}`;

    layers.set(publicName, {
      layer: publicName, schema: g.schema, table: g.table,
      geomCol: g.geom, geomType: g.type, srid: g.srid,
      pk, textCols, nameCol,
      count: countRes.rows[0]?.n ?? 0,
      extent,
    });
  }

  return layers;
}
