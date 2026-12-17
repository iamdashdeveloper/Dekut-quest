-- Creates a GiST spatial index on EVERY geometry column in the database if one
-- is missing (idempotent — safe to run repeatedly). Run once as a superuser or
-- the table owner:
--
--   psql "$DATABASE_URL" -f scripts/ensure-spatial-indexes.sql
--
-- The API's bbox queries rely on these to stay fast as data grows.

DO $$
DECLARE
  r RECORD;
  idx_name TEXT;
BEGIN
  FOR r IN
    SELECT f_table_schema AS s, f_table_name AS t, f_geometry_column AS g
    FROM geometry_columns
  LOOP
    idx_name := format('idx_gist_%s_%s_%s', r.s, r.t, r.g);
    EXECUTE format('CREATE INDEX IF NOT EXISTS %I ON %I.%I USING GIST (%I)', idx_name, r.s, r.t, r.g);
    RAISE NOTICE 'ensured index % on %.%', idx_name, r.t, r.g;
  END LOOP;
END $$;
