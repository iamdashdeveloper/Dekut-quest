import { useCallback, useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import MapView from './map/MapView';
import SearchBar from './components/SearchBar';
import LayerPanel from './components/LayerPanel';
import LocateButton from './components/LocateButton';
import BottomSheet from './components/BottomSheet';
import RoutePlanner from './components/RoutePlanner';
import Toast from './components/Toast';
import { api } from './api';
import type { BuildingPlace, LayerMeta, RouteOrigin, RouteResponse, SearchResult, Selection } from './types';

export default function App() {
  const [layers, setLayers] = useState<LayerMeta[]>([]);
  const [visible, setVisible] = useState<Record<string, boolean>>({});
  const [buildingLabelsVisible, setBuildingLabelsVisible] = useState(false);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SearchResult[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [selected, setSelected] = useState<Selection | null>(null);
  const [focus, setFocus] = useState<Selection | null>(null);
  const [navigationOpen, setNavigationOpen] = useState(false);
  const [buildings, setBuildings] = useState<BuildingPlace[]>([]);
  const [route, setRoute] = useState<RouteResponse | null>(null);
  const [routeOrigin, setRouteOrigin] = useState<RouteOrigin | null>(null);
  const [routeDestinationId, setRouteDestinationId] = useState('');
  const [userLocation, setUserLocation] = useState<{ longitude: number; latitude: number } | null>(null);
  const [routeLoading, setRouteLoading] = useState(false);
  const [fitSignal, setFitSignal] = useState(0);
  const [toast, setToast] = useState<string | null>(null);

  const mapRef = useRef<L.Map | null>(null);
  const toastTimer = useRef<number | undefined>(undefined);
  const lastRoutedLocationRef = useRef<{ longitude: number; latitude: number } | null>(null);
  const reroutingRef = useRef(false);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 4200);
  }, []);

  // Load layer registry from the API on startup.
  useEffect(() => {
    api
      .layers()
      .then((res) => {
        setLayers(res.layers);
        setVisible(Object.fromEntries(res.layers.map((l) => [l.layer, true])));
        return api.buildings();
      })
      .then((res) => setBuildings(res.buildings))
      .catch(() => showToast('Could not reach the campus database API.'));
  }, [showToast]);

  // Debounced spatial search (300 ms).
  useEffect(() => {
    if (!query.trim()) {
      setResults(null);
      setSearching(false);
      return;
    }
    setSearching(true);
    const t = window.setTimeout(() => {
      api
        .search(query)
        .then((r) => {
          setResults(r.results);
          setSearching(false);
        })
        .catch(() => {
          setSearching(false);
          showToast('Search failed — try again.');
        });
    }, 300);
    return () => window.clearTimeout(t);
  }, [query, showToast]);

  const handleMap = useCallback((map: L.Map) => {
    mapRef.current = map;
  }, []);

  const handleSelect = useCallback((s: Selection | null) => {
    setSelected(s);
  }, []);

  const handlePick = useCallback(
    async (r: SearchResult) => {
      try {
        const feature = await api.feature(r.layer, r.id);
        const sel: Selection = { layer: r.layer, feature };
        setSelected(sel);
        setFocus(sel);
        setResults(null);
        setQuery('');
      } catch {
        showToast('Could not load that feature.');
      }
    },
    [showToast],
  );

  const handleRoute = useCallback(async (origin: RouteOrigin, destinationId: string) => {
    if (!destinationId) {
      showToast('Could not identify that destination building.');
      return;
    }
    setRouteLoading(true);
    try {
      const result = await api.route(origin, destinationId);
      setRoute(result);
      setRouteOrigin(origin);
      setRouteDestinationId(destinationId);
      setUserLocation(origin.type === 'gps'
        ? { longitude: origin.longitude, latitude: origin.latitude }
        : null);
      lastRoutedLocationRef.current = origin.type === 'gps'
        ? { longitude: origin.longitude, latitude: origin.latitude }
        : null;
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Could not calculate a walking route.');
    } finally {
      setRouteLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    if (!route || routeOrigin?.type !== 'gps' || !routeDestinationId || !navigator.geolocation) return;
    const watchId = navigator.geolocation.watchPosition(
      (position) => {
        const next = {
          longitude: position.coords.longitude,
          latitude: position.coords.latitude,
        };
        setUserLocation(next);
        const previous = lastRoutedLocationRef.current;
        if (!previous || reroutingRef.current || distanceMeters(previous, next) < 25) return;
        reroutingRef.current = true;
        lastRoutedLocationRef.current = next;
        void api.route({ type: 'gps', ...next }, routeDestinationId)
          .then((updatedRoute) => {
            setRoute((currentRoute) => currentRoute
              ? { ...updatedRoute, route: currentRoute.route }
              : updatedRoute);
          })
          .catch((error: unknown) => showToast(error instanceof Error ? error.message : 'Could not update your walking route.'))
          .finally(() => { reroutingRef.current = false; });
      },
      (error) => {
        if (error.code === error.PERMISSION_DENIED) showToast('Location access was turned off; your last route is still shown.');
      },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 15000 },
    );
    return () => navigator.geolocation.clearWatch(watchId);
  }, [route, routeOrigin, routeDestinationId, showToast]);

  const clearRoute = useCallback(() => {
    setRoute(null);
    setRouteOrigin(null);
    setRouteDestinationId('');
    setUserLocation(null);
    lastRoutedLocationRef.current = null;
  }, []);

  const fitLayer = useCallback((layer: string) => {
    const meta = layers.find((l) => l.layer === layer);
    if (!meta?.extent || !mapRef.current) return;
    mapRef.current.fitBounds(
      [
        [meta.extent[1], meta.extent[0]],
        [meta.extent[3], meta.extent[2]],
      ],
      { padding: [48, 48] },
    );
  }, [layers]);

  const fitAll = useCallback(() => setFitSignal((n) => n + 1), []);

  return (
    <div className="app">
      <MapView
        layersMeta={layers}
        visible={visible}
        selected={selected}
        focus={focus}
        route={route}
        destinationName={buildings.find((building) => building.id === routeDestinationId)?.name ?? null}
        userLocation={userLocation}
        buildingLabelsVisible={buildingLabelsVisible}
        fitSignal={fitSignal}
        onSelect={handleSelect}
        onMap={handleMap}
      />

      <header className="topbar">
        <button
          className="brand pixel-box"
          type="button"
          aria-label="Open DeKUT Quest walking navigation"
          aria-expanded={navigationOpen}
          onClick={() => setNavigationOpen((open) => !open)}
        >
          <span className="brand-title pixel-font">DeKUT QUEST</span>
        </button>
        <SearchBar value={query} searching={searching} onChange={setQuery} />
        <LayerPanel
          layers={layers}
          visible={visible}
          buildingLabelsVisible={buildingLabelsVisible}
          onToggleBuildingLabels={setBuildingLabelsVisible}
          onToggle={(l, v) => setVisible((prev) => ({ ...prev, [l]: v }))}
          onFit={fitLayer}
          onFitAll={fitAll}
        />
      </header>

      <LocateButton map={mapRef.current} onError={showToast} />

      <BottomSheet
        results={results}
        searching={searching}
        onPick={(r) => void handlePick(r)}
        onClose={() => {
          setResults(null);
        }}
      />

      <RoutePlanner
        open={navigationOpen}
        buildings={buildings}
        loading={routeLoading}
        route={route}
        onRoute={(origin, destinationId) => void handleRoute(origin, destinationId)}
        onError={showToast}
        onClear={clearRoute}
        onClose={() => setNavigationOpen(false)}
      />

      {toast && <Toast message={toast} />}
    </div>
  );
}

function distanceMeters(
  a: { longitude: number; latitude: number },
  b: { longitude: number; latitude: number },
): number {
  const radians = (degrees: number) => degrees * Math.PI / 180;
  const dLat = radians(b.latitude - a.latitude);
  const dLon = radians(b.longitude - a.longitude);
  const lat1 = radians(a.latitude);
  const lat2 = radians(b.latitude);
  const haversine = Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 6_371_000 * 2 * Math.atan2(Math.sqrt(haversine), Math.sqrt(1 - haversine));
}
