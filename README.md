# Dryft

Dryft is a mobile-friendly, installable web app for checking flood conditions and comparing rain-aware routes around Metro Manila. It combines crowd-reported street conditions, illustrative historical flood hotspots, rainfall estimates, and route elevation to help users spot potential hazards before travelling.

> **Safety notice:** Dryft is an informational aid, not an emergency service or a source of official flood warnings. Its warning tiers are calculated from weather-model data, and hotspot depths may be illustrative. Flood conditions can change quickly. Check current PAGASA and MMDA advisories, follow local authorities, and never enter floodwater based on an app's passability estimate.

## What it does

- **Explore a flood map.** View active flood reports and historical hotspot markers on an OpenStreetMap-based map. Use the filters to see all pins, pins passable or impassable for your selected travel mode, active floods, or historical hotspots.
- **See rain conditions.** The app retrieves current precipitation and recent hourly precipitation for Metro Manila from Open-Meteo and classifies the result into Normal, Yellow, Orange, or Red model-estimate tiers. A built-in simulator can preview the Yellow, Orange, and Red tiers.
- **Compare route options.** Set a destination by searching within Metro Manila or tapping the map. Dryft requests alternate routes from OSRM, checks them against nearby non-clear pins, samples elevation along each route, and ranks options using hazards, elevation, and travel time. If every returned option crosses an impassable pin, it tries additional detours.
- **Navigate.** Follow the selected route with device GPS, spoken turn prompts, flood-ahead alerts, off-route rerouting, and an optional route simulation. Navigation uses browser location and speech capabilities where supported.
- **Contribute reports.** Report a flood depth at the map crosshair, confirm an existing report, or mark a report as dry/subsided. Nearby duplicate flood reports are confirmed instead of being added again.
- **Use cached app data.** The app shell, locally stored flood data, queued contributions, and (when CARTO tiles are used) previously viewed map tiles can remain available offline. Weather, search, radar, and routing require a network connection.

## Project structure

```text
.
├── index.html
├── schema.sql
├── public/
│   ├── manifest.webmanifest
│   └── sw.js
└── src/
    ├── App.jsx
    ├── components/
    ├── data/
    ├── lib/
    └── services/
```

- `src/App.jsx` contains the main map interface and application state.
- `src/components/` contains the logo and navigation HUD.
- `src/data/metroManilaHotspots.js` supplies the bundled set of 12 historical Metro Manila hotspots for first/offline launch.
- `src/lib/` contains rainfall classification, geospatial helpers, passability rules, route planning, Supabase setup, and navigation logic.
- `src/services/floodStorageService.js` manages cached reports, offline writes, synchronization, and Supabase Realtime updates.
- `schema.sql` creates the Supabase tables, policies, functions, and seed hotspot records.
- `public/manifest.webmanifest` and `src/main.jsx` support installing the app and registering the production service worker.

## Requirements

- Node.js and npm (use a current Node.js LTS release).
- A modern browser. Location access requires user permission and generally a secure context (HTTPS, or localhost during development).
- Optional: a Supabase project for shared reports and live synchronization.
- Optional: a CARTO API key for CARTO map tiles. Without one, the app uses OpenStreetMap tiles.

## Run locally

```bash
npm ci
npm run dev
```

Open the local URL printed by Vite. You can run the app without Supabase; it starts with bundled hotspots and uses browser storage for its local data.

### Environment variables

Create a local `.env` file in the project root (it is ignored by Git):

```dotenv
# Optional: enables CARTO basemap tiles. Leave empty to use OpenStreetMap tiles.
VITE_CARTO_API_KEY=

# Optional: enables shared flood reports and realtime synchronization.
VITE_SUPABASE_URL=
VITE_SUPABASE_PUBLISHABLE_KEY=
```

Restart the Vite server after changing environment variables. The Supabase publishable key is intended for browser use; access to database operations is controlled by the policies in `schema.sql`. **Never put a Supabase service-role key or other server secret in a `VITE_` variable.**

### Enable shared reports with Supabase

1. Create a Supabase project.
2. In the Supabase SQL Editor, run the contents of `schema.sql`. The script is designed to be safe to run again; it creates the report and vote tables, row-level security policies, RPC functions, Realtime publication entry, and 12 seed hotspots.
3. In the project's API settings, copy the project URL and publishable key into `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`.
4. Enable anonymous sign-ins in Supabase Auth. Dryft uses anonymous authentication for writes; public reads do not require a sign-in.
5. Restart the app. Reports are written to the local outbox first and synchronized when a connection is available.

The schema allows authenticated clients to insert active flood reports, limits new reports to 20 per user per hour, and routes confirmation/dry votes through database functions. Each user can vote once per report and vote type within a three-hour window. Historical hotspots are readable to clients but are not directly editable by them.

## Commands

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start the Vite development server. |
| `npm test` | Run the Vitest unit tests. |
| `npm run build` | Create the production build in `dist/`. |
| `npm run preview` | Serve the built app locally for a production-build check. |

The service worker is registered only in production builds. To test install/offline behavior, build and preview the app over localhost or deploy it over HTTPS.

## Data, routing, and offline behavior

Dryft uses the following external services:

| Service | Use |
| --- | --- |
| Open-Meteo | Current precipitation, recent hourly precipitation, and route-point elevation. |
| RainViewer | Past radar frames used by radar playback. |
| OSRM public demo server | Alternative route geometry and turn instructions. |
| Nominatim | Destination search, constrained to Metro Manila / the Philippines. |
| OpenStreetMap | Default map tiles and map data attribution. |
| CARTO (optional) | Alternative basemap tiles when `VITE_CARTO_API_KEY` is configured. |
| Supabase (optional) | Shared report storage, anonymous-authenticated writes, and Realtime updates. |

These are third-party services; their availability, limits, and terms may change. The app does not cache weather, geocoding, radar, routing, or Supabase responses as live data. Flood reports and actions are cached locally using IndexedDB when available, with an in-memory fallback. Pending writes are queued for retry when connectivity returns. Active flood reports are considered current for three hours unless updated; this is an app freshness rule, not a guarantee that a report remains accurate.

The service worker caches the app shell and, when CARTO tiles are in use, previously viewed tiles with a bounded cache. It deliberately does not cache OpenStreetMap's standard tile server for offline use. Browser storage can be cleared by the user or browser, and offline map coverage is limited to tiles previously downloaded.

## How route and passability estimates work

Rainfall thresholds are based on current intensity or rolling three-hour accumulation. The higher applicable tier is shown:

| Tier | Current rate | Three-hour accumulation |
| --- | ---: | ---: |
| Yellow | 7.5 mm/hr or more | 15 mm or more |
| Orange | 15 mm/hr or more | 30 mm or more |
| Red | More than 30 mm/hr | More than 65 mm |

The app's passability table maps reported depth to four travel modes: pedestrian, motorcycle, sedan, and SUV. For example, gutter-depth water is marked caution for pedestrians and motorcycles, while knee-depth water is marked impassable for those modes and sedans. These are simplified app classifications, not engineering guidance or a safety guarantee.

Historical hotspots are shown at an illustrative depth when a warning tier is active, capped according to the tier. A recent “mark dry” vote temporarily suppresses that hotspot estimate. Route scores penalize nearby non-clear reports and sampled low-elevation points; they are comparative heuristics, not predictions of road conditions. “Safest” means the best-ranked available route under those heuristics and does not mean safe to travel.

## Development notes

- React 18 and Vite provide the UI and development/build tooling.
- Leaflet and React Leaflet render the interactive map; Tailwind CSS provides styling.
- Vitest runs the unit tests in `src/lib/lib.test.js`.
- The app is currently centered on Metro Manila. The bundled hotspot dataset and geocoding search are region-specific.
- Installable/offline features depend on browser support and permissions. GPS navigation and wake-lock behavior may vary across devices.

