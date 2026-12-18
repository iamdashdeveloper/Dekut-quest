# DeKUT Quest — Mobile Campus Navigator

A mobile-first campus navigation web app for Dedan Kimathi University of Technology,
built on the existing RTK-surveyed PostgreSQL/PostGIS database. No mock data — every
feature on the map comes from your spatial database through the backend API.

![stack](https://img.shields.io/badge/React-TS-Vite-61dafb) ![map](https://img.shields.io/badge/Leaflet-esri--leaflet--vector-199900) ![db](https://img.shields.io/badge/PostGIS-336791)

## What's inside

| Part | Tech |
|---|---|
| Frontend | React 18 + TypeScript + Vite, Leaflet |
| Basemap | ArcGIS **World Basemap v2** vector tiles via `esri-leaflet-vector` and MapLibre GL, with a tilted camera and extruded campus buildings |
| Backend | Node.js + TypeScript + Fastify |
| Database | Your existing PostgreSQL/PostGIS |
| Exchange | GeoJSON (EPSG:4326) |

## Project layout

```
dekut-quest/
├── package.json            # npm workspaces + `npm run dev` runs both parts
├── .env.example            # copy to .env and fill in DATABASE_URL
├── scripts/
│   ├── ensure-spatial-indexes.sql   # idempotent GiST indexes on all geometry columns
│   └── setup-routing.sql            # pgRouting walking graph derived from campus roads
├── server/                 # Fastify API
│   └── src/
│       ├── schema.ts       # Phase 1: introspects geometry_columns, PKs, attributes
│       ├── sql.ts          # parameterized GeoJSON, search and routing query builders
│       ├── routes.ts       # /api/health|layers|features|search|buildings|route
│       └── index.ts
└── client/                 # React + Leaflet app
    └── src/
        ├── App.tsx
        ├── map/MapView.tsx # basemap, bbox fetching, panes, highlight, fly-to
        └── components/     # SearchBar, LayerPanel, LocateButton, BottomSheet, Toast
```

## Key design decisions

**Schema introspection, not assumptions.** On boot the server reads
`geometry_columns`, `information_schema`, and each table's primary key to build a
layer registry: real geometry column names/types/SRIDs, feature counts, extents,
and which text columns exist. Every route is driven by this registry:

- The two buildings datasets are exposed as **two separate layers** — nothing is
  merged or overwritten.
- `/api/search` only searches columns that **actually exist**; if a layer has no
  descriptive names it is simply not text-searchable (it remains discoverable via
  the layer panel and map), rather than inventing labels.
- Building search and map labels use the discovered name column only, excluding
  blank and `Unnamed` values.
- SQL identifiers come only from the registry (whitelisting); user input is always
  bound parameters.

**Bounding-box fetching.** The map requests features per layer with the current
viewport bbox (`ST_Intersects` + `ST_MakeEnvelope`, transformed to each layer's
SRID), debounced on `moveend`. No full-table fetches as you pan.

The tilted campus view uses fixed-size, zoom-clamped SVG markers for trees and
power poles, upright SVG tree markers inside woodland and forest polygons, and
game-style callout labels for named buildings. Building labels are off by default
and can be enabled from the map-layers panel; selecting a named building then
floats its smaller animated label above the footprint. Map feature clicks do not
open detail popups. The app opens at the close campus view, and **Fit campus**
remains available in the map-layers panel.

Click **Start Journey** to open walking navigation. Choose a starting building or
your current location and a destination building to draw an animated route.
While navigating, the panel shows walking distance and time, current time, and
estimated arrival; the route is rendered as animated beads, with covered beads
turning green as you move. The route refreshes after meaningful GPS movement.
Route beads spread out at wider map extents and become denser as you zoom in;
the destination is marked with its building name instead of an endpoint dot.
On first use, a guided walkthrough highlights the **Start Journey** button and
explains how to choose an origin and destination. Use **Guide** in the planner
to replay it.
Map attribution is kept available in a compact **Map credits** control at the
bottom-left so the credits do not occupy the map until opened.

## Setup

```bash
# 1. Install dependencies (root installs both workspaces)
npm install

# 2. Configure the database connection
cp .env.example .env
# edit .env -> DATABASE_URL=postgresql://user:password@host:5432/dbname

# 3. (Once, recommended) ensure spatial indexes exist
psql "$DATABASE_URL" -f scripts/ensure-spatial-indexes.sql

# 4. (Once) enable pgRouting and build the walking network from campus roads
psql "$DATABASE_URL" -f scripts/setup-routing.sql

# 5. Run API + web app together
npm run dev
```

- API: http://localhost:3001 (on boot it logs every discovered layer with its
  geometry type, SRID, feature count, PK and name column — verify this matches
  your schema expectation)
- Web app: http://localhost:5173 (Vite proxies `/api` → `:3001`)

### Frontend API URL

The frontend uses `https://dekut-quest.onrender.com/api` by default in both
development and production. To point it at another API, set
`VITE_API_BASE_URL` to the API base URL (including `/api`) in the frontend
environment. For example, create `client/.env.local` to use the local Vite
proxy and API during development:

```env
VITE_API_BASE_URL=/api
```

If the frontend is hosted on another origin, configure the backend's
`CORS_ORIGIN` environment variable in Render to allow that frontend origin.

## API

| Endpoint | Description |
|---|---|
| `GET /api/health` | DB connectivity + layer count |
| `GET /api/layers` | Layer registry: geometry type, SRID, count, extent, name column |
| `GET /api/features/:layer?bbox=&limit=&offset=` | GeoJSON FeatureCollection, optionally bbox-clipped |
| `GET /api/features/:layer/:id` | Single feature by primary key |
| `GET /api/search?q=` | Partial text search across available layer attributes (≤30 results); buildings search named values only |
| `GET /api/buildings` | Named buildings available as route origins/destinations |
| `POST /api/route` | pgRouting walking route from GPS coordinates or a named building to a named building |

## Geolocation note (important)

Browser GPS requires a **secure context**: `https://` or `http://localhost`.
On your phone, `npm run dev` alone won't be enough. Quick options for testing:

```bash
# tunnel your local vite dev server (HTTPS)
npx ngrok http 5173
```

For real deployment, put the built client behind any HTTPS-capable server, e.g.
[Caddy](https://caddyserver.com/) (automatic HTTPS) serving `client/dist/` and
reverse-proxying `/api` to `localhost:3001`.

## Production build

```bash
npm run build        # builds client/dist
npm run start        # runs the compiled API (tsc build first: npm run build -w server)
```

Set `CORS_ORIGIN=https://your-domain` in `.env` for production.

## Definition-of-done checklist (from the brief)

- [x] Real campus features from PostGIS (introspection-driven, no mock data)
- [x] Pan / pinch-zoom, zoom controls, fit-to-campus on load
- [x] Layer toggles per category with sensible symbology
- [x] Tap feature → bottom-sheet info panel; selected buildings get a floating name tag
- [x] Spatial search against the real database (debounced, partial matches)
- [x] GPS locate button with permission-first request, animated marker, accuracy circle, error handling
- [x] Mobile-first layout (bottom sheet, floating buttons) that adapts to desktop side panel
- [x] Credentials only in `.env`; parameterized SQL; layer-name whitelisting

## Scope notes

Routing is walking-only and treats the campus road graph as bidirectional.
Routes snap GPS and building origins/destinations to the nearest node in the
largest connected road component.
