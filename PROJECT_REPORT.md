# DeKUT Quest: A Mobile-First Campus Mapping and Walking Navigation System

## Project report draft

**Institution:** Dedan Kimathi University of Technology
**Department/School:** [Insert department or school]
**Programme:** [Insert programme]
**Student name:** [Insert name]
**Registration number:** [Insert registration number]
**Supervisor:** [Insert supervisor name]
**Date of submission:** [Insert date]

> **Drafting note:** This report describes the implementation currently present in
> the project repository and the live API data observed on 17 December 2026. It
> does not claim that a native Android APK, offline map, formal user study, or
> campus-wide field validation has been completed. Replace the bracketed fields
> and add institution-specific formatting, approvals, and original research
> evidence before submission.

## Abstract

Finding buildings and planning pedestrian journeys on a large university campus
can be difficult for students, staff, and visitors who are unfamiliar with the
campus. This project developed **DeKUT Quest**, a mobile-first, browser-based
campus mapping and walking-navigation application for Dedan Kimathi University
of Technology. The system uses an existing PostgreSQL/PostGIS spatial database
as its source of campus features and provides an interactive map, map-layer
controls, building search, current-location support, and walking routes between
named buildings or from a GPS location to a named destination.

The application is implemented as a React and TypeScript client, a Fastify
TypeScript API, and a PostgreSQL/PostGIS database. The API introspects spatial
tables to discover geometry metadata and descriptive attributes, transforms
features to GeoJSON in EPSG:4326, and returns viewport-bounded data. Walking
routes are computed on the server using pgRouting's Dijkstra algorithm over a
topological graph derived from the campus road layer. The map uses Leaflet for
map interaction and MapLibre GL through the Esri Leaflet Vector integration for
vector basemap rendering and styled campus overlays.

At the time of this report, the live API identified eight spatial layers,
including 178 buildings and 142 road features, and returned 72 named buildings
for navigation. A live route check between two named buildings returned a
639-metre LineString with an estimated walking time of eight minutes. The
frontend and backend production builds completed successfully. These checks
demonstrate implementation and basic functional operation but are not a
substitute for systematic performance testing, positional accuracy assessment,
or usability evaluation. The current deployment remains internet-dependent:
offline tile packaging, local offline routing, and a shareable Android APK are
future work.

**Keywords:** campus navigation, web GIS, PostGIS, pgRouting, pedestrian
routing, mobile-first application, spatial search

## 1. Introduction

### 1.1 Background

Universities contain many destinations, including lecture rooms, laboratories,
administrative offices, accommodation, recreation areas, and pedestrian
connections. A visitor may know the name of a destination but not its position,
while a map that shows only geographic features may not provide a direct way to
search for a place or plan a walk. A campus-scale digital navigation tool can
combine spatial data, search, and route computation in one interface.

DeKUT Quest was developed as a mobile-first campus navigation application for
Dedan Kimathi University of Technology. It uses campus spatial data already
stored in a PostgreSQL/PostGIS database. The project documentation describes
that source data as RTK-surveyed; this report treats that as recorded
provenance, not as an independently verified survey-accuracy result.

### 1.2 Problem statement

Users who are unfamiliar with the campus may have difficulty locating named
buildings and understanding how to walk between destinations. General-purpose
maps may not expose the campus database's building names or the local pedestrian
network in a way tailored to campus journeys. The project therefore addresses
the need for a single interface that can display campus features, search
available named buildings, use a user's location as a route origin, and compute
walking routes through the campus road network.

### 1.3 Aim

To design and implement a mobile-first campus mapping and walking-navigation
application using the university's existing spatial data.

### 1.4 Objectives

1. Connect the application to a PostgreSQL/PostGIS database containing campus
   spatial features.
2. Discover spatial-layer metadata from the database instead of hard-coding
   table geometry properties.
3. Display and control campus map layers in an interactive mobile-friendly
   interface.
4. Search campus features and make only named buildings available as building
   labels and navigation endpoints.
5. Construct a pedestrian routing graph from the campus roads and compute
   walking routes between supported origins and destinations.
6. Present route distance, estimated walking time, current time, and estimated
   arrival time in the navigation interface.
7. Verify that the client and API build and that representative live API
   operations work.

### 1.5 Research and engineering questions

- How can a web application adapt to the actual geometry columns and attributes
  present in a spatial database?
- How can the campus road dataset be transformed into a routable graph for
  pedestrian navigation?
- How can search, map presentation, and route planning be combined in a
  mobile-first user interface?
- What implementation and validation work remains before the application can
  be distributed as an offline-capable Android APK?

### 1.6 Scope

The implemented scope is the DeKUT campus mapping and walking-navigation web
application. It includes the eight spatial layers currently reported by the
live API: buildings, forest, power poles, recreation, roads, streetlamps, trees,
and woodland. The application supports viewport-based layer retrieval,
search, named-building selection, GPS location acquisition through the browser,
and routes between buildings or between a GPS origin and a named building.

The application is mobile-first but is presently a web application, not a
native Android application. The current version requires access to the API,
database, and hosted vector basemap. Offline tile packages, offline copies of
campus data, on-device route calculation, automatic APK generation, turn-by-turn
voice instructions, and formal user evaluation are outside the completed
implementation.

## 2. System Requirements

### 2.1 Functional requirements

| ID | Requirement | Implementation evidence |
|---|---|---|
| FR-01 | Discover available spatial layers and their metadata | API introspects PostGIS metadata at server startup |
| FR-02 | Display campus layers over a basemap | Leaflet map with MapLibre GL vector basemap and GeoJSON overlays |
| FR-03 | Load features for the visible map area | Viewport bounding box is sent to the features API |
| FR-04 | Search available campus features | Debounced client search calls the API search endpoint |
| FR-05 | Exclude blank and “Unnamed” buildings from building search and navigation | SQL filters the discovered building name column |
| FR-06 | Select map layers and show/hide building labels | Layer panel and building-label toggle |
| FR-07 | Choose a building or current GPS position as route origin | Route planner and browser geolocation |
| FR-08 | Choose a named campus building as destination | Building list supplied by the API |
| FR-09 | Compute and display a walking route | pgRouting-backed route endpoint returns a GeoJSON LineString |
| FR-10 | Show route distance and time information | Navigation panel displays distance, walking minutes, current time, and estimated arrival |

### 2.2 Non-functional requirements

- **Mobile usability:** controls and route-planning interface are designed for
  small touch screens, with responsive presentation.
- **Interoperability:** spatial features are exchanged as GeoJSON using
  longitude/latitude coordinates in EPSG:4326.
- **Adaptability:** database geometry and attribute metadata are introspected
  rather than assumed in application code.
- **Query safety:** database table and column identifiers originate from the
  discovered registry; input values are passed as query parameters where
  applicable.
- **Maintainability:** client, API, database scripts, and routing setup are
  separated into workspaces and directories.
- **Availability:** the deployed application should provide dependable access
  to the map and API. This is not yet achieved offline in the current version.

## 3. Methodology

### 3.1 Development approach

The project followed an iterative, database-driven prototyping approach. The
application was developed in stages: inspect and connect to the existing spatial
database; expose layer metadata and features through an API; render and refine
the interactive map; implement search and named building selection; construct
the walking network; add route planning and GPS support; and verify the
production builds and representative live operations.

This is an implementation methodology rather than a controlled research
experiment. No randomised user study, formal questionnaire, or statistically
powered usability evaluation is included in the repository evidence.

### 3.2 Data source and spatial layer discovery

The server queries PostGIS's `geometry_columns` view to identify spatial
tables, geometry columns, geometry types, and spatial reference identifiers.
It also queries PostgreSQL's information schema to find primary keys and
text-like attributes. A name-column heuristic selects a descriptive field from
the available text attributes. For each layer, the server records the feature
count and computes a geographic extent transformed to EPSG:4326.

The live API snapshot taken for this report contains:

| Spatial layer | Geometry type | Features |
|---|---:|---:|
| buildings | Polygon | 178 |
| forest | Polygon | 1 |
| power_poles | Point | 13 |
| recreation | Polygon | 6 |
| roads | LineString | 142 |
| streetlamps | Point | 21 |
| trees | Point | 64 |
| woodland | Polygon | 1 |
| **Total** |  | **426** |

The values are a runtime snapshot, not an assertion that the database is
immutable. The building endpoint returned 72 records with usable names for
navigation at the time of the same check. The difference between the total
building features and named, routable building records is intentional: unnamed
or blank names are not useful as human-facing destinations.

### 3.3 Feature delivery and spatial queries

The client requests map features for the current map viewport. It sends a
bounding box and layer name to the API. The API builds a PostGIS query using
`ST_Intersects` and `ST_MakeEnvelope`, transforming the envelope to the
layer's spatial reference system before testing intersection. Results are
transformed to EPSG:4326 and serialized as GeoJSON. Responses are limited and
can be paginated, avoiding the need to transfer every feature each time the map
moves.

The API uses a layer registry to map public layer names to database tables and
geometry metadata. This prevents a request parameter from directly selecting an
arbitrary SQL table identifier. User-supplied values, such as a feature ID,
bounding-box coordinates, or search text, are handled as query parameters or
validated before use.

### 3.4 Search and named-place filtering

Search requests are debounced in the client to reduce repeated network calls
while the user types. The API examines text columns actually discovered in the
database. For buildings, the selected name column is searched and records are
excluded if the trimmed name is empty or equal to “Unnamed” without regard to
case. The application exposes named buildings separately through the
`/api/buildings` endpoint, with a point-on-surface location suitable for
navigation selection.

### 3.5 Walking-network construction

The walking graph is prepared by the repeatable SQL script
`scripts/setup-routing.sql`. It enables pgRouting and rebuilds a routing-edge
table from LineString records in the campus `roads` table. The process:

1. Forces input road geometries to two dimensions and snaps coordinates to a
   grid of `0.00001` degrees.
2. Unions the road collection and nodes the resulting linework with PostGIS
   operations.
3. Dumps the noded geometry into LineString segments.
4. Assigns each segment a positive cost and reverse cost based on its
   geodesic length in metres.
5. Calls `pgr_createTopology` with a `0.00002` topology tolerance to establish
   graph source and target vertices.
6. Creates a GiST geometry index and B-tree indexes on the source and target
   vertex columns.

The reverse cost is set to the same positive length as the forward cost. The
resulting graph therefore treats campus road segments as bidirectional for
walking, consistent with the project's campus-walking assumption. It does not
model vehicle traffic direction or pedestrian restrictions.

### 3.6 Route computation

When a route is requested, the API validates the origin and destination data,
retrieves the destination's point-on-surface, and resolves a building origin if
one was selected. It locates nearby graph vertices in the largest connected
component, checks that the points are within the configured maximum snapping
distance, and invokes `pgr_dijkstra` with length-based edge costs. The selected
edge geometry is oriented according to traversal direction and joined into a
route LineString; the route response includes start and destination features,
distance in metres, and estimated walking minutes.

Estimated minutes are calculated using a fixed assumed walking speed of
80 metres per minute (4.8 km/h), rounded to at least one minute. This is a
planning estimate, not a personalised or empirically calibrated travel-time
model. During GPS-origin navigation, the browser watches for location updates
and requests a replacement route after movement exceeds the configured
25-metre threshold.

### 3.7 Map and interface implementation

The frontend is a React 18 and TypeScript single-page application built with
Vite. Leaflet provides map interaction and controls; Esri Leaflet Vector
connects the ArcGIS vector basemap to MapLibre GL. MapLibre is used for
basemap rendering and styled overlay layers, including extruded building
polygons, roads, point symbols, woodland/forest tree symbols, floating named
building labels, and animated route beads. The initial map view is centred on
the campus at zoom level 16. The UI provides a layer panel, search results,
GPS locate control, and a route-planning panel.

The map style is a customised “DragonWarrior” style item based on the ArcGIS
World Basemap v2 vector-tile service. The current client resolves the service
and style online; the report does not imply that these resources are cached or
bundled locally.

### 3.8 Technologies

| Component | Technology |
|---|---|
| User interface | React 18, TypeScript, Vite |
| Map interaction | Leaflet |
| Vector basemap and overlay renderer | MapLibre GL, Esri Leaflet Vector |
| API | Node.js, TypeScript, Fastify |
| Database access | PostgreSQL client for Node.js (`pg`) |
| Spatial storage and operations | PostgreSQL, PostGIS |
| Graph routing | pgRouting |
| Interchange format | GeoJSON, EPSG:4326 |

## 4. System Design and Architecture

### 4.1 Architecture overview

The system uses a three-tier client/API/database architecture:

1. **Presentation tier:** React interface running in a mobile or desktop
   browser.
2. **Application tier:** Fastify API responsible for schema discovery,
   validation, search, feature delivery, and route requests.
3. **Data tier:** PostgreSQL/PostGIS campus feature tables and a derived
   pgRouting edge/vertex graph.

The client calls same-origin `/api` endpoints. During local development, Vite
proxies those requests to the API server. The API queries PostGIS and returns
JSON or GeoJSON responses. Hosted ArcGIS vector tiles are loaded separately by
the map renderer.

### 4.2 Main API endpoints

| Endpoint | Method | Purpose |
|---|---|---|
| `/api/health` | GET | Check database connectivity and report layer count |
| `/api/layers` | GET | Return discovered geometry and layer metadata |
| `/api/features/:layer` | GET | Return a GeoJSON FeatureCollection, optionally filtered by bounding box |
| `/api/features/:layer/:id` | GET | Return one feature by primary key |
| `/api/search?q=` | GET | Search available descriptive attributes |
| `/api/buildings` | GET | Return named buildings with route-selection points |
| `/api/route` | POST | Return a walking route from a building or GPS origin to a named building |

### 4.3 Route-data model

The route graph is stored in `public.dekut_routing_edges`, with edge ID,
source and target vertex IDs, forward and reverse costs, and LineString
geometry. pgRouting's topology operation creates the associated
`dekut_routing_edges_vertices_pgr` vertex table. The routing tables are
excluded from ordinary map-layer discovery to prevent graph implementation
details from appearing as user-facing map layers.

## 5. Implementation

The repository is arranged as npm workspaces: `client/` contains the browser
application and `server/` contains the API. SQL setup scripts live in
`scripts/`. The API discovers layers at startup, logs their geometry types,
spatial reference identifiers, counts, primary keys, and selected name fields,
then registers HTTP endpoints against that registry.

On the client, the main application coordinates layer metadata, search state,
selected features, navigation state, routes, and GPS position. The map component
loads visible features using the current map bounds and updates its vector
sources. The navigation planner lets a user select a building or current
position as the origin and a named building as the destination. The route
response is rendered as an animated bead path, while the navigation panel
displays distance and estimated time information.

The database setup scripts support repeatable operations. The spatial-index
script ensures GiST indexes exist on geometry columns. The routing setup script
rebuilds the walking graph and its supporting indexes from the road layer.
These scripts require database privileges sufficient to create extensions,
tables, and indexes.

## 6. Testing and Evaluation

### 6.1 Verification performed

The following verification was performed for this report on 17 December 2026:

| Check | Result |
|---|---|
| Client production build (`npm run build -w client`) | Passed |
| API TypeScript build (`npm run build -w server`) | Passed |
| Live API health check | Returned `ok: true`, database `up`, and 8 layers |
| Live layer registry | Returned the eight layers and counts listed in Section 3 |
| Named-building endpoint | Returned 72 named buildings |
| Representative building-to-building route | Returned a LineString of 639 m and an 8-minute estimate between Ablution Block and ADMAT |

The frontend build emitted a warning that its minified JavaScript bundle exceeds
500 kB. The build still completed successfully. Code splitting or dependency
analysis should be considered for improving load time on mobile connections.

### 6.2 Evaluation limitations

These checks establish that the current code compiles and that selected live
API operations return plausible response shapes. They do not measure route
accuracy against a surveyed reference path, GPS error, map rendering
performance on representative phones, network latency distributions, system
capacity under concurrent users, accessibility, or usability. No formal
participant testing is documented. Route quality depends on the completeness
and topology of the road data and the graph preparation tolerances.

### 6.3 Suggested formal evaluation

Before academic submission or production distribution, the following
evaluation is recommended:

1. **Route correctness:** select representative origin-destination pairs,
   compare calculated routes with manually verified walkable paths, and record
   path connectivity, distance differences, and any unusable segments.
2. **GPS and snapping:** record device location estimates at known campus
   points, compare them with trusted coordinates, and document route snapping
   behaviour under different accuracy conditions.
3. **Performance:** measure API response time, map initialisation time, feature
   payload size, and route computation time over repeated trials and on
   representative mobile devices.
4. **Usability:** recruit representative students, staff, and visitors; define
   task completion, error, and satisfaction measures; obtain required ethics
   approval and informed consent before collecting participant data.
5. **Compatibility:** test current Android browsers, screen sizes, GPS
   permission flows, and poor or absent network connectivity.
6. **Offline package validation:** if offline operation is implemented, test a
   clean install with radios disabled and confirm map tiles, search, and route
   calculation work without contacting the API or basemap service.

## 7. Results

The project produced a working browser-based campus mapping and navigation
system connected to live university spatial data. Its database-driven layer
registry avoids requiring the frontend to know each table's geometry metadata
in advance. Viewport filtering reduces unnecessary map-feature transfer.
Named-building filtering provides a consistent set of human-readable
navigation destinations. A routable campus walking graph is constructed from
the road layer, and a representative live request demonstrated that the API
can return a route between buildings.

The reported eight-minute estimate for the 639-metre test route is generated
from the implementation's fixed 80-metre-per-minute assumption. It should not
be interpreted as a measured travel time. Similarly, the layer feature counts
are observations from the live database at the stated date and may change as
the dataset is maintained.

## 8. Discussion

### 8.1 Achievements

- Integration of an existing spatial database into a mobile-first mapping
  interface.
- Runtime discovery of geometry types, SRIDs, extents, counts, primary keys,
  and descriptive columns.
- Efficient viewport-based feature queries returning GeoJSON.
- Search restricted to available database attributes and human-usable building
  names.
- Walking graph preparation and route computation using PostGIS and pgRouting.
- A route-planning experience that supports both a building origin and browser
  GPS, with current-time and estimated-arrival information.
- Successful frontend and backend production builds and live endpoint checks.

### 8.2 Constraints and limitations

- **Online dependency:** the current client relies on API/database access and
  remote ArcGIS vector tiles.
- **Not yet an APK:** the current codebase is a web application and has not
  been packaged as a native Android application.
- **No offline routing:** route calculation occurs on the server and requires
  the API and database.
- **Fixed walking-speed estimate:** travel time uses a single assumed speed and
  does not account for terrain, accessibility, mobility differences, or stops.
- **Graph quality:** the graph is derived from road LineStrings and uses
  geometric snapping tolerances. Poorly surveyed or disconnected linework can
  cause detours, false connections, or unavailable routes.
- **No detailed route instructions:** the response supplies a route geometry
  and summary, not turn-by-turn directions or spoken guidance.
- **No measured human evaluation:** user acceptance and task effectiveness
  remain unverified.
- **Bundle size:** the client production bundle exceeds Vite's 500 kB warning
  threshold.
- **Basemap packaging:** the map style, fonts, sprites, and vector tiles are
  currently remote. Offline distribution requires a compatible local tile
  source and packaged style resources, in addition to appropriate service
  permissions and attribution.

### 8.3 Future work

1. Package the web application for Android distribution using a WebView-based
   wrapper such as Capacitor, then test installation and GPS on physical
   devices.
2. Export a campus-only vector tile package at an agreed geographic extent and
   zoom range; verify that its style, fonts, sprites, and attribution are
   available locally and that the chosen renderer can read the package.
3. Export named-building data and the walking graph as versioned local assets.
4. Implement offline search and on-device pedestrian routing over the local
   graph, including route recalculation without the API.
5. Establish a repeatable data-update process in which a refreshed APK contains
   the latest tiles and route graph.
6. Improve route-time estimation through measured campus walking speeds or
   user-adjustable pace assumptions.
7. Add route instructions, accessibility attributes, and optional accessible
   route preferences if the underlying data supports them.
8. Conduct formal usability, accuracy, performance, and compatibility tests.
9. Optimise the client bundle and establish production deployment,
   monitoring, database backup, and API security configurations.

## 9. Conclusion

DeKUT Quest demonstrates how an existing PostGIS campus dataset can support a
mobile-first map, named-place search, and walking route planning. The
implementation combines runtime spatial-schema discovery, GeoJSON feature
delivery, a React/Leaflet/MapLibre map interface, and a pgRouting graph derived
from campus roads. Live verification found eight spatial layers, 72 named
buildings suitable for navigation, and a successful representative route
response; both client and API production builds passed.

The project has achieved its principal web-application objectives, but the
current implementation should not be described as offline-capable or as a
released Android APK. Those outcomes require local map resources, local campus
data, on-device routing, packaging, and device-level validation. Further
accuracy and usability studies are also needed before drawing conclusions about
real-world navigation effectiveness.

## References

1. PostgreSQL Global Development Group. *PostgreSQL Documentation*. Available
   at: https://www.postgresql.org/docs/ (accessed 17 December 2026).
2. PostGIS Project Steering Committee. *PostGIS Manual*. Available at:
   https://postgis.net/documentation/ (accessed 17 December 2026).
3. pgRouting Contributors. *pgRouting Documentation*. Available at:
   https://docs.pgrouting.org/ (accessed 17 December 2026).
4. Fastify. *Fastify Documentation*. Available at:
   https://fastify.dev/docs/latest/ (accessed 17 December 2026).
5. React Team. *React Documentation*. Available at:
   https://react.dev/ (accessed 17 December 2026).
6. Leaflet. *Leaflet Documentation*. Available at:
   https://leafletjs.com/reference.html (accessed 17 December 2026).
7. MapLibre. *MapLibre GL JS Documentation*. Available at:
   https://maplibre.org/maplibre-gl-js/docs/ (accessed 17 December 2026).
8. Esri. *ArcGIS REST API Documentation: Vector Tile Services*. Available at:
   https://developers.arcgis.com/rest/services-reference/enterprise/vector-tile-service/
   (accessed 17 December 2026).
9. Esri. *ArcGIS World Basemap v2 Vector Tile Service*. Service metadata
   available at:
   https://basemaps.arcgis.com/arcgis/rest/services/World_Basemap_v2/VectorTileServer?f=pjson
   (accessed 17 December 2026).
10. Mozilla. *Geolocation API*. Available at:
    https://developer.mozilla.org/en-US/docs/Web/API/Geolocation_API
    (accessed 17 December 2026).

## Appendix A: Reproducibility and setup

The repository README describes local setup. In summary, install npm workspace
dependencies, configure `DATABASE_URL` in the root environment file, ensure
spatial indexes are present, enable pgRouting and build the walking network,
then start the API and client with `npm run dev`. The client is served by Vite
on port 5173 and the API on port 3001 in the documented development
configuration. Database credentials must not be included in a submitted report.

## Appendix B: Suggested information to add before submission

- Student, programme, department, supervisor, and submission date.
- The project proposal or approved scope and any changes from it.
- The data owner's permission, dataset creation date, coordinate-reference
  details, and survey accuracy documentation.
- Screenshots and diagrams captured from the final tested version.
- A table of route-validation trials, performance measurements, and user-study
  results if those activities are conducted.
- Any ethics approval, consent process, and participant demographics, where
  applicable.
- The required institutional citation style, declaration, acknowledgements,
  and formatting rules.
