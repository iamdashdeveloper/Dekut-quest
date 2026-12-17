BEGIN;

CREATE EXTENSION IF NOT EXISTS pgrouting;

CREATE TABLE IF NOT EXISTS public.dekut_routing_edges (
  id bigint PRIMARY KEY,
  road_name text,
  highway text,
  source bigint,
  target bigint,
  cost double precision NOT NULL,
  reverse_cost double precision NOT NULL,
  geom geometry(LineString, 4326) NOT NULL
);

TRUNCATE public.dekut_routing_edges;

WITH snapped AS (
  SELECT ST_SnapToGrid(ST_Force2D(geom), 0.00001) AS geom
  FROM public.roads
  WHERE GeometryType(geom) = 'LINESTRING'
    AND NOT ST_IsEmpty(geom)
),
noded AS (
  SELECT ST_Node(ST_UnaryUnion(ST_Collect(geom))) AS geom
  FROM snapped
),
segments AS (
  SELECT (ST_Dump(geom)).geom::geometry(LineString, 4326) AS geom
  FROM noded
)
INSERT INTO public.dekut_routing_edges (id, cost, reverse_cost, geom)
SELECT
  row_number() OVER (ORDER BY ST_AsEWKB(geom))::bigint,
  GREATEST(ST_Length(geom::geography), 0.01),
  GREATEST(ST_Length(geom::geography), 0.01),
  geom
FROM segments;

SELECT pgr_createTopology(
  'public.dekut_routing_edges',
  0.00002,
  'geom',
  'id',
  'source',
  'target',
  'true',
  true
);

CREATE INDEX IF NOT EXISTS dekut_routing_edges_geom_gix
  ON public.dekut_routing_edges USING gist (geom);
CREATE INDEX IF NOT EXISTS dekut_routing_edges_source_idx
  ON public.dekut_routing_edges (source);
CREATE INDEX IF NOT EXISTS dekut_routing_edges_target_idx
  ON public.dekut_routing_edges (target);

ANALYZE public.dekut_routing_edges;

COMMIT;
