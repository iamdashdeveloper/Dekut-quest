import { useCallback, useEffect, useRef } from 'react';
import type { MutableRefObject } from 'react';
import L from 'leaflet';
import { GeoJSONSource } from 'maplibre-gl';
import type { Feature, FeatureCollection, MultiPolygon, Point, Polygon, Position } from 'geojson';
import type { LayerSpecification, Map as MapLibreMap } from 'maplibre-gl';
import * as esriVector from 'esri-leaflet-vector';
import { api } from '../api';
import type { LayerMeta, RouteResponse, Selection } from '../types';

// ArcGIS World Basemap v2 item ID. esri-leaflet-vector resolves its style and service.
const BASEMAP_ITEM_ID = 'eda2ee7fc1494b0b82b0ce7586192614';
const MAP_PITCH = 52;
const MAP_BEARING = -14;
const BASEMAP_ATTRIBUTION =
  'Esri, OpenStreetMap, Garmin, SafeGraph, FAO, METI/NASA, USGS, EPA, NPS, US Census Bureau, USDA';

type EsriVectorTileLayer = L.Layer & {
  once: L.Layer['once'] & ((event: 'ready', callback: () => void) => L.Layer);
  on: L.Layer['on'] & ((event: 'load-error', callback: (event: { value?: unknown }) => void) => L.Layer);
  _maplibreGL: { getMaplibreMap(): MapLibreMap };
};

interface Props {
  layersMeta: LayerMeta[];
  visible: Record<string, boolean>;
  selected: Selection | null;
  focus: Selection | null;
  route: RouteResponse | null;
  destinationName: string | null;
  userLocation: { longitude: number; latitude: number } | null;
  buildingLabelsVisible: boolean;
  fitSignal: number;
  onSelect: (s: Selection | null) => void;
  onMap: (map: L.Map) => void;
}

export default function MapView({
  layersMeta,
  visible,
  selected,
  focus,
  route,
  destinationName,
  userLocation,
  buildingLabelsVisible,
  fitSignal,
  onSelect,
  onMap,
}: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const glMapRef = useRef<MapLibreMap | null>(null);
  const glReadyRef = useRef(false);
  const featureDataRef = useRef(new Map<string, FeatureCollection>());
  const floatingLabelRef = useRef<HTMLDivElement | null>(null);
  const glLayersByMetaRef = useRef(new Map<string, string[]>());
  const metaByGlLayerRef = useRef(new Map<string, LayerMeta>());
  const groupsRef = useRef(new Map<string, L.LayerGroup>());
  const controllersRef = useRef(new Map<string, AbortController>());
  const highlightRef = useRef<L.GeoJSON | null>(null);
  const destinationMarkerRef = useRef<L.Marker | null>(null);

  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;
  const metaRef = useRef(layersMeta);
  metaRef.current = layersMeta;
  const visibleRef = useRef(visible);
  visibleRef.current = visible;
  const buildingLabelsVisibleRef = useRef(buildingLabelsVisible);
  buildingLabelsVisibleRef.current = buildingLabelsVisible;
  const routeRef = useRef(route);
  routeRef.current = route;
  const userLocationRef = useRef(userLocation);
  userLocationRef.current = userLocation;
  const destinationNameRef = useRef(destinationName);
  destinationNameRef.current = destinationName;

  const loadLayer = useCallback(async (meta: LayerMeta) => {
    const map = mapRef.current;
    if (!map) return;
    let group = groupsRef.current.get(meta.layer);
    if (!group) {
      // One Leaflet pane per layer so stacking order is deterministic
      // (vegetation below roads, roads below buildings, points on top).
      const paneName = `quest-${meta.layer}`;
      if (!map.getPane(paneName)) {
        map.createPane(paneName);
        const pane = map.getPane(paneName);
        if (pane) pane.style.zIndex = String(410 + layerRank(meta.layer) * 10);
      }
      group = L.layerGroup();
      group.addTo(map);
      groupsRef.current.set(meta.layer, group);
    }
    const paneName = `quest-${meta.layer}`;
    controllersRef.current.get(meta.layer)?.abort();
    const ctrl = new AbortController();
    controllersRef.current.set(meta.layer, ctrl);

    try {
      const b = map.getBounds();
      const glBounds = glMapRef.current?.getBounds();
      const fc = await api.features(
        meta.layer,
        glBounds
          ? `${glBounds.getWest()},${glBounds.getSouth()},${glBounds.getEast()},${glBounds.getNorth()}`
          : `${b.getWest()},${b.getSouth()},${b.getEast()},${b.getNorth()}`,
        900,
        ctrl.signal,
      );
      if (ctrl.signal.aborted) return;
      featureDataRef.current.set(meta.layer, fc);
      if (glReadyRef.current) {
        const gl = glMapRef.current;
        const source = gl?.getSource(sourceId(meta.layer));
        if (source instanceof GeoJSONSource) source.setData(fc);
        if (gl && isWoodlandLayer(meta.layer)) {
          const treeSource = gl.getSource(`${sourceId(meta.layer)}-tree-points`);
          if (treeSource instanceof GeoJSONSource) {
            treeSource.setData(createWoodlandTreePoints(fc, gl.getZoom()));
          }
        }
      }
      group.clearLayers();
      const isPoint = meta.geomType.toUpperCase().includes('POINT');
      const gj = L.geoJSON(fc as never, {
        pane: paneName,
        ...(isPoint
          ? {
              pointToLayer: (_f: never, latlng: L.LatLng) =>
                L.circleMarker(latlng, { radius: 8, opacity: 0, fillOpacity: 0, pane: paneName }),
            }
          : { style: { opacity: 0, fillOpacity: 0, weight: 10 } }),
      });
      gj.addTo(group);
    } catch (err) {
      if ((err as Error).name !== 'AbortError') console.error('layer load failed:', meta.layer, err);
    }
  }, []);

  // Create map + basemap once.
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = L.map(containerRef.current, {
      zoomControl: false,
      minZoom: 3,
      maxZoom: 21,
      attributionControl: false,
    });
    L.control.zoom({ position: 'bottomright' }).addTo(map);
    const creditsControl = new L.Control({ position: 'bottomleft' });
    creditsControl.onAdd = () => {
      const container = L.DomUtil.create('div', 'map-credits');
      const button = L.DomUtil.create('button', 'map-credits-toggle', container);
      const details = L.DomUtil.create('div', 'map-credits-details', container);
      button.type = 'button';
      button.textContent = '© Map credits';
      button.setAttribute('aria-expanded', 'false');
      button.setAttribute('aria-label', 'Show map attribution');
      details.hidden = true;
      details.innerHTML = `${BASEMAP_ATTRIBUTION} · <a href="https://leafletjs.com" target="_blank" rel="noreferrer">Leaflet</a>`;
      L.DomEvent.disableClickPropagation(container);
      L.DomEvent.on(button, 'click', () => {
        const expanded = button.getAttribute('aria-expanded') === 'true';
        button.setAttribute('aria-expanded', String(!expanded));
        button.setAttribute('aria-label', expanded ? 'Show map attribution' : 'Hide map attribution');
        details.hidden = expanded;
      });
      return container;
    };
    creditsControl.addTo(map);
    const basemap: EsriVectorTileLayer = esriVector.vectorTileLayer(BASEMAP_ITEM_ID, {});
    basemap.once('ready', () => {
      if (mapRef.current !== map) return;
      basemap.addTo(map);
      const gl = basemap._maplibreGL.getMaplibreMap();
      glMapRef.current = gl;
      const initializeOverlays = async () => {
        if (mapRef.current !== map || glMapRef.current !== gl) return;
        try {
          await Promise.all([
            registerSvgImage(gl, 'quest-tree-icon', TREE_SVG),
            registerSvgImage(gl, 'quest-forest-tree-icon', FOREST_TREE_SVG),
            registerSvgImage(gl, 'quest-pole-icon', POWER_POLE_SVG),
            registerSvgImage(gl, 'quest-building-label', BUILDING_LABEL_SVG, {
              stretchX: [[14, 114]],
              stretchY: [[12, 38]],
              content: [10, 7, 118, 40],
            }),
          ]);
        } catch (error) {
          console.error('Could not prepare map symbols:', error);
          return;
        }
        if (mapRef.current !== map || glMapRef.current !== gl) return;
        gl.setPitch(MAP_PITCH);
        gl.setBearing(MAP_BEARING);
        addOverlayLayers(gl, metaRef.current, visibleRef.current, buildingLabelsVisibleRef.current, glLayersByMetaRef, metaByGlLayerRef);
        addRouteLayers(gl);
        glReadyRef.current = true;
        for (const [layer, data] of featureDataRef.current) {
          const source = gl.getSource(sourceId(layer));
          if (source instanceof GeoJSONSource) source.setData(data);
          if (isWoodlandLayer(layer)) {
            const treeSource = gl.getSource(`${sourceId(layer)}-tree-points`);
            if (treeSource instanceof GeoJSONSource) {
              treeSource.setData(createWoodlandTreePoints(data, gl.getZoom()));
            }
          }
        }
        setRouteData(gl, routeRef.current, userLocationRef.current, map.getZoom());
        updateDestinationMarker(map, routeRef.current, destinationNameRef.current, destinationMarkerRef);
      };
      if (gl.loaded()) initializeOverlays();
      else gl.once('load', initializeOverlays);
    });
    basemap.on('load-error', (event: { value?: unknown }) => {
      console.error('Basemap failed to load:', event.value);
    });
    map.setView([-0.397, 36.965], 16);
    map.on('click', (event) => {
      const gl = glMapRef.current;
      if (!gl || !glReadyRef.current) {
        onSelectRef.current(null);
        return;
      }
      const rect = gl.getCanvas().getBoundingClientRect();
      const point: [number, number] = [
        event.originalEvent.clientX - rect.left,
        event.originalEvent.clientY - rect.top,
      ];
      const layerIds = [...metaByGlLayerRef.current.keys()];
      const hit = layerIds.length ? gl.queryRenderedFeatures(point, { layers: layerIds })[0] : undefined;
      const meta = hit ? metaByGlLayerRef.current.get(hit.layer.id) : undefined;
      if (!hit || !meta) {
        onSelectRef.current(null);
        return;
      }
      const props = hit.properties ?? {};
      onSelectRef.current({
        layer: meta.layer,
        feature: {
          type: 'Feature',
          id: hit.id ?? String(props.gid ?? props.fid ?? ''),
          geometry: hit.geometry,
          properties: props,
        },
      });
    });

    mapRef.current = map;
    onMap(map);
    map.on('zoomend', () => {
      const gl = glMapRef.current;
      if (gl && glReadyRef.current) {
        setRouteData(gl, routeRef.current, userLocationRef.current, map.getZoom());
      }
      updateDestinationMarker(map, routeRef.current, destinationNameRef.current, destinationMarkerRef);
    });

    const onMove = debounce(() => {
      for (const m of metaRef.current) {
        if (visibleRef.current[m.layer]) void loadLayer(m);
      }
    }, 350);
    map.on('moveend', onMove);

    return () => {
      map.remove();
      mapRef.current = null;
      glMapRef.current = null;
      glReadyRef.current = false;
      featureDataRef.current.clear();
      glLayersByMetaRef.current.clear();
      metaByGlLayerRef.current.clear();
      groupsRef.current.clear();
      controllersRef.current.clear();
      floatingLabelRef.current?.remove();
      floatingLabelRef.current = null;
      destinationMarkerRef.current?.remove();
      destinationMarkerRef.current = null;
    };
  }, [loadLayer, onMap]);

  // Toggle visibility.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const gl = glMapRef.current;
    if (gl && glReadyRef.current) {
      addOverlayLayers(gl, layersMeta, visible, buildingLabelsVisible, glLayersByMetaRef, metaByGlLayerRef);
      for (const [layer, data] of featureDataRef.current) {
        const source = gl.getSource(sourceId(layer));
        if (source instanceof GeoJSONSource) source.setData(data);
      }
    }
    for (const meta of layersMeta) {
      if (visible[meta.layer]) {
        void loadLayer(meta);
      } else {
        controllersRef.current.get(meta.layer)?.abort();
        groupsRef.current.get(meta.layer)?.clearLayers();
        for (const id of glLayersByMetaRef.current.get(meta.layer) ?? []) {
          if (gl?.getLayer(id)) gl.setLayoutProperty(id, 'visibility', 'none');
        }
      }
    }
  }, [visible, layersMeta, buildingLabelsVisible, loadLayer]);

  // Fit to combined campus extent on first load (and on explicit re-fit).
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !fitSignal) return;
    const ext = unionExtent(layersMeta);
    if (ext) {
      map.fitBounds(
        [
          [ext[1], ext[0]],
          [ext[3], ext[2]],
        ],
        { padding: [48, 48] },
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitSignal]);

  useEffect(() => {
    const gl = glMapRef.current;
    if (!gl || !glReadyRef.current) return;
    const map = mapRef.current;
    if (!map) return;
    const refresh = () => setRouteData(gl, route, userLocation, map.getZoom());
    refresh();
  }, [route, userLocation]);

  useEffect(() => {
    const map = mapRef.current;
    if (map) updateDestinationMarker(map, route, destinationName, destinationMarkerRef);
  }, [route, destinationName]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !route) return;
    const bounds = L.geoJSON(route.route as never).getBounds();
    if (bounds.isValid()) map.fitBounds(bounds, { padding: [80, 80], maxZoom: 19 });
  }, [route?.route]);

  // Highlight selection.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    highlightRef.current?.remove();
    highlightRef.current = null;
    if (!selected) return;
    const meta = metaRef.current.find((item) => item.layer === selected.layer);
    const selectedName = meta?.nameCol
      ? String((selected.feature.properties as Record<string, unknown> | null)?.[meta.nameCol] ?? '').trim()
      : '';
    if (selected.layer.toLowerCase().includes('building') && selectedName && selectedName.toLowerCase() !== 'unnamed') return;
    const isPoint = selected.feature.geometry?.type?.includes('Point') ?? false;
    const hl = L.geoJSON(selected.feature as never, {
      interactive: false,
      ...(isPoint
        ? {
            pointToLayer: (_f: never, ll: L.LatLng) =>
              L.circleMarker(ll, { radius: 9, color: '#ff2e88', weight: 3, fillColor: '#ff2e88', fillOpacity: 0.25 }),
          }
        : { style: { color: '#ff2e88', weight: 3, fillColor: '#ff2e88', fillOpacity: 0.15, dashArray: '6 4' } }),
    });
    hl.addTo(map);
    highlightRef.current = hl;
  }, [selected, buildingLabelsVisible]);

  // Show a gently bobbing game-style name tag on the selected named building.
  useEffect(() => {
    const map = mapRef.current;
    const gl = glMapRef.current;
    const container = containerRef.current;
    floatingLabelRef.current?.remove();
    floatingLabelRef.current = null;
    if (!map || !gl || !container || !buildingLabelsVisible || !selected || !selected.layer.toLowerCase().includes('building')) return;

    const meta = metaRef.current.find((item) => item.layer === selected.layer);
    const name = meta?.nameCol
      ? String((selected.feature.properties as Record<string, unknown> | null)?.[meta.nameCol] ?? '').trim()
      : '';
    if (!name || name.toLowerCase() === 'unnamed') return;
    const featureBounds = L.geoJSON(selected.feature as never).getBounds();
    if (!featureBounds.isValid()) return;

    const label = document.createElement('div');
    label.className = 'quest-floating-building-label';
    label.textContent = name;
    label.setAttribute('aria-label', name);
    container.appendChild(label);
    floatingLabelRef.current = label;

    const anchor = featureBounds.getCenter();
    const position = () => {
      if (mapRef.current !== map || glMapRef.current !== gl || !label.isConnected) return;
      const point = gl.project([anchor.lng, anchor.lat]);
      const canvasRect = gl.getCanvas().getBoundingClientRect();
      const containerRect = container.getBoundingClientRect();
      label.style.left = `${canvasRect.left - containerRect.left + point.x}px`;
      label.style.top = `${canvasRect.top - containerRect.top + point.y}px`;
    };
    position();
    gl.on('render', position);
    map.on('move zoom resize', position);

    return () => {
      gl.off('render', position);
      map.off('move zoom resize', position);
      label.remove();
      if (floatingLabelRef.current === label) floatingLabelRef.current = null;
    };
  }, [selected, buildingLabelsVisible]);

  // Fly to a focused feature (search result pick).
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !focus) return;
    const b = L.geoJSON(focus.feature as never).getBounds();
    if (!b.isValid()) return;
    if (b.getSouthWest().equals(b.getNorthEast())) {
      map.flyTo(b.getCenter(), 18, { duration: 0.8 });
    } else {
      map.flyToBounds(b, { padding: [60, 60], maxZoom: 19, duration: 0.8 });
    }
  }, [focus]);

  return <div ref={containerRef} className="map-container" aria-label="DeKUT campus map" />;
}

function debounce(fn: () => void, ms: number): () => void {
  let t: number | undefined;
  return () => {
    window.clearTimeout(t);
    t = window.setTimeout(fn, ms);
  };
}

function unionExtent(metas: LayerMeta[]): [number, number, number, number] | null {
  let ext: [number, number, number, number] | null = null;
  for (const m of metas) {
    if (!m.extent) continue;
    ext = ext
      ? [Math.min(ext[0], m.extent[0]), Math.min(ext[1], m.extent[1]), Math.max(ext[2], m.extent[2]), Math.max(ext[3], m.extent[3])]
      : [...m.extent];
  }
  return ext;
}

const registeredIcons = new WeakMap<MapLibreMap, Set<string>>();
const registeredImagePromises = new WeakMap<MapLibreMap, Map<string, Promise<void>>>();

const TREE_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="36" height="44" viewBox="0 0 36 44"><path d="M16 28h4v13h-4z" fill="#795438"/><path d="M18 2 4 22h8L5 32h26l-7-10h8z" fill="#2f7048" stroke="#1b4930" stroke-width="2" stroke-linejoin="round"/><path d="m18 7-9 13h7l-6 8h16l-6-8h7z" fill="#5a9b5b"/></svg>';
const FOREST_TREE_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="48" height="52" viewBox="0 0 48 52"><path d="M22 35h4v14h-4z" fill="#694832"/><path d="M24 2 7 26h10L8 38h32l-9-12h10z" fill="#285d3d" stroke="#19432d" stroke-width="2" stroke-linejoin="round"/><path d="M24 8 13 24h8l-7 10h20l-7-10h8z" fill="#4d8950"/></svg>';
const POWER_POLE_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="42" viewBox="0 0 32 42"><path d="M16 8v31M5 11h22M8 16h16M11 11l5-4 5 4M12 16l4-3 4 3" fill="none" stroke="#463b30" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/><circle cx="5" cy="11" r="2" fill="#f3d9a7" stroke="#463b30" stroke-width="1.5"/><circle cx="27" cy="11" r="2" fill="#f3d9a7" stroke="#463b30" stroke-width="1.5"/></svg>';
const BUILDING_LABEL_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="128" height="58" viewBox="0 0 128 58"><path d="M11 3h106a8 8 0 0 1 8 8v29a8 8 0 0 1-8 8H74L64 56 54 48H11a8 8 0 0 1-8-8V11a8 8 0 0 1 8-8z" fill="#fff1c8" stroke="#352d45" stroke-width="4" stroke-linejoin="round"/><path d="M9 10h110M9 40h43" fill="none" stroke="#f6ce83" stroke-width="2"/></svg>';
const ICON_SIZE_BY_ZOOM = [
  'interpolate', ['linear'], ['zoom'], 5, 0.58, 12, 0.82, 17, 1, 21, 1,
] as ['interpolate', ['linear'], ['zoom'], number, number, number, number, number, number, number, number];

/** Stacking order: vegetation below roads, roads below buildings, points on top. */
function layerRank(name: string): number {
  const n = name.toLowerCase();
  if (n.includes('woodland') || n.includes('forest')) return 10;
  if (n.includes('recreation') || n.includes('park')) return 20;
  if (n.includes('parking')) return 30;
  if (n.includes('road')) return 40;
  if (n.includes('building')) return 50;
  if (n.includes('tree')) return 60;
  return 45;
}

function sourceId(layer: string): string {
  return `quest-source-${layer.toLowerCase().replace(/[^a-z0-9_-]/g, '-')}`;
}

function isWoodlandLayer(layer: string): boolean {
  const name = layer.toLowerCase();
  return name.includes('woodland') || name.includes('forest');
}

const ROUTE_SOURCE_ID = 'quest-walking-route';
const ROUTE_BEADS_SOURCE_ID = 'quest-walking-route-beads';
function addRouteLayers(map: MapLibreMap): void {
  if (!map.getSource(ROUTE_SOURCE_ID)) {
    map.addSource(ROUTE_SOURCE_ID, {
      type: 'geojson',
      data: { type: 'FeatureCollection', features: [] },
    });
  }
  if (!map.getSource(ROUTE_BEADS_SOURCE_ID)) {
    map.addSource(ROUTE_BEADS_SOURCE_ID, {
      type: 'geojson',
      data: { type: 'FeatureCollection', features: [] },
    });
  }
  if (!map.getLayer(`${ROUTE_BEADS_SOURCE_ID}-dots`)) {
    map.addLayer({
      id: `${ROUTE_BEADS_SOURCE_ID}-dots`,
      type: 'circle',
      source: ROUTE_BEADS_SOURCE_ID,
      paint: {
        'circle-radius': 3.5,
        'circle-color': ['case', ['get', 'covered'], '#45c477', '#ff4b9b'],
        'circle-stroke-color': '#fff1c8',
        'circle-stroke-width': 1.25,
        'circle-opacity': 1,
        'circle-pitch-alignment': 'viewport',
      },
    });
  }
  if (!map.getLayer(`${ROUTE_SOURCE_ID}-start`)) {
    map.addLayer({
      id: `${ROUTE_SOURCE_ID}-start`,
      type: 'circle',
      source: ROUTE_SOURCE_ID,
      filter: ['==', ['get', 'kind'], 'start'],
      paint: {
        'circle-radius': 4,
        'circle-color': '#3b9b68',
        'circle-stroke-color': '#fff1c8',
        'circle-stroke-width': 1.5,
      },
    });
  }
}

function setRouteData(
  map: MapLibreMap,
  route: RouteResponse | null,
  location: { longitude: number; latitude: number } | null,
  zoom: number,
): void {
  const source = map.getSource(ROUTE_SOURCE_ID);
  if (source instanceof GeoJSONSource) {
    source.setData({
      type: 'FeatureCollection',
      features: route ? [route.start, route.end] : [],
    });
  }
  setRouteBeadsData(map, route, location, zoom);
}

function setRouteBeadsData(
  map: MapLibreMap,
  route: RouteResponse | null,
  location: { longitude: number; latitude: number } | null,
  zoom: number,
): void {
  const source = map.getSource(ROUTE_BEADS_SOURCE_ID);
  if (!(source instanceof GeoJSONSource)) return;
  source.setData({
    type: 'FeatureCollection',
    features: route ? createRouteBeads(route, location, zoom).features : [],
  });
}

function updateDestinationMarker(
  map: L.Map,
  route: RouteResponse | null,
  name: string | null,
  markerRef: MutableRefObject<L.Marker | null>,
): void {
  if (!route || !name) {
    markerRef.current?.remove();
    markerRef.current = null;
    return;
  }
  const [longitude, latitude] = route.end.geometry.coordinates;
  const safeName = escapeHtml(name);
  const icon = L.divIcon({
    className: 'quest-destination-marker',
    html: `<span>${safeName}</span>`,
    iconSize: [Math.min(220, Math.max(90, name.length * 7 + 24)), 34],
    iconAnchor: [Math.min(110, Math.max(45, (name.length * 7 + 24) / 2)), 34],
  });
  if (!markerRef.current) {
    markerRef.current = L.marker([latitude, longitude], {
      icon,
      interactive: false,
      zIndexOffset: 1900,
    }).addTo(map);
  } else {
    markerRef.current.setLatLng([latitude, longitude]);
    markerRef.current.setIcon(icon);
  }
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[character] ?? character);
}

function createRouteBeads(
  route: RouteResponse,
  location: { longitude: number; latitude: number } | null,
  zoom: number,
): FeatureCollection {
  const coordinates = route.route.geometry.coordinates;
  if (coordinates.length < 2) {
    return { type: 'FeatureCollection', features: [] };
  }

  const segmentLengths: number[] = [];
  const cumulative: number[] = [0];
  for (let index = 0; index < coordinates.length - 1; index += 1) {
    const length = distanceMeters(coordinates[index], coordinates[index + 1]);
    segmentLengths.push(length);
    cumulative.push(cumulative[index] + length);
  }
  const totalLength = cumulative[cumulative.length - 1];
  if (totalLength <= 0) return { type: 'FeatureCollection', features: [] };

  let coveredTo = location ? nearestRouteProgress(coordinates, segmentLengths, cumulative, location) : -1;
  if (coveredTo >= 0) coveredTo = Math.min(totalLength, coveredTo + 5);
  const metersPerDot = Math.max(7, Math.min(120, 120 * 2 ** (14 - zoom)));
  const count = Math.min(2500, Math.max(1, Math.ceil(totalLength / metersPerDot)));
  const spacing = totalLength / count;
  const features: FeatureCollection['features'] = [];
  let segmentIndex = 0;

  for (let index = 0; index <= count; index += 1) {
    const distance = Math.min(totalLength, index * spacing);
    while (
      segmentIndex < segmentLengths.length - 1 &&
      distance > cumulative[segmentIndex + 1]
    ) {
      segmentIndex += 1;
    }
    const segmentLength = segmentLengths[segmentIndex];
    if (segmentLength <= 0) continue;
    const segmentProgress = (distance - cumulative[segmentIndex]) / segmentLength;
    const start = coordinates[segmentIndex];
    const end = coordinates[segmentIndex + 1];
    const longitude = start[0] + (end[0] - start[0]) * segmentProgress;
    const latitude = start[1] + (end[1] - start[1]) * segmentProgress;
    features.push({
      type: 'Feature',
      properties: { covered: distance <= coveredTo },
      geometry: { type: 'Point', coordinates: [longitude, latitude] },
    });
  }

  return { type: 'FeatureCollection', features };
}

function nearestRouteProgress(
  coordinates: number[][],
  segmentLengths: number[],
  cumulative: number[],
  location: { longitude: number; latitude: number },
): number {
  let nearestDistanceSquared = Number.POSITIVE_INFINITY;
  let progress = 0;
  for (let index = 0; index < segmentLengths.length; index += 1) {
    const start = coordinates[index];
    const end = coordinates[index + 1];
    const meanLatitude = ((start[1] + end[1] + location.latitude) / 3) * Math.PI / 180;
    const metersPerLongitude = 111_320 * Math.cos(meanLatitude);
    const ax = start[0] * metersPerLongitude;
    const ay = start[1] * 111_320;
    const bx = end[0] * metersPerLongitude;
    const by = end[1] * 111_320;
    const px = location.longitude * metersPerLongitude;
    const py = location.latitude * 111_320;
    const dx = bx - ax;
    const dy = by - ay;
    const lengthSquared = dx * dx + dy * dy;
    if (lengthSquared === 0) continue;
    const fraction = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lengthSquared));
    const offsetX = px - (ax + fraction * dx);
    const offsetY = py - (ay + fraction * dy);
    const distanceSquared = offsetX * offsetX + offsetY * offsetY;
    if (distanceSquared < nearestDistanceSquared) {
      nearestDistanceSquared = distanceSquared;
      progress = cumulative[index] + fraction * segmentLengths[index];
    }
  }
  return nearestDistanceSquared <= 75 ** 2 ? progress : -1;
}

function distanceMeters(start: number[], end: number[]): number {
  const radians = (degrees: number) => degrees * Math.PI / 180;
  const latitudeDelta = radians(end[1] - start[1]);
  const longitudeDelta = radians(end[0] - start[0]);
  const startLatitude = radians(start[1]);
  const endLatitude = radians(end[1]);
  const haversine =
    Math.sin(latitudeDelta / 2) ** 2 +
    Math.cos(startLatitude) * Math.cos(endLatitude) * Math.sin(longitudeDelta / 2) ** 2;
  return 6_371_000 * 2 * Math.atan2(Math.sqrt(haversine), Math.sqrt(1 - haversine));
}

function createWoodlandTreePoints(data: FeatureCollection, zoom: number): FeatureCollection<Point> {
  const spacingMeters = zoom < 12 ? 110 : zoom < 14 ? 78 : zoom < 16 ? 54 : zoom < 18 ? 38 : 28;
  const candidates: Feature<Point>[] = [];
  const candidateLimit = 8000;

  for (const feature of data.features) {
    const geometry = feature.geometry;
    if (!geometry) continue;
    const polygons: Position[][][] = geometry.type === 'Polygon'
      ? [geometry.coordinates]
      : geometry.type === 'MultiPolygon'
        ? geometry.coordinates
        : [];
    for (const rings of polygons) {
      const outerRing = rings[0];
      if (!outerRing?.length) continue;
      const longitudes = outerRing.map((coordinate) => coordinate[0]);
      const latitudes = outerRing.map((coordinate) => coordinate[1]);
      const minLongitude = Math.min(...longitudes);
      const maxLongitude = Math.max(...longitudes);
      const minLatitude = Math.min(...latitudes);
      const maxLatitude = Math.max(...latitudes);
      const latitudeStep = spacingMeters / 111_320;
      const meanLatitude = ((minLatitude + maxLatitude) / 2) * Math.PI / 180;
      const longitudeStep = spacingMeters / (111_320 * Math.max(0.1, Math.cos(meanLatitude)));
      const firstLongitude = Math.floor(minLongitude / longitudeStep) * longitudeStep;
      const firstLatitude = Math.floor(minLatitude / latitudeStep) * latitudeStep;

      for (let latitude = firstLatitude; latitude <= maxLatitude; latitude += latitudeStep) {
        for (let longitude = firstLongitude; longitude <= maxLongitude; longitude += longitudeStep) {
          if (candidates.length >= candidateLimit) break;
          if (!pointInPolygon(longitude, latitude, rings)) continue;
          candidates.push({
            type: 'Feature',
            properties: {},
            geometry: { type: 'Point', coordinates: [longitude, latitude] },
          });
        }
        if (candidates.length >= candidateLimit) break;
      }
      if (candidates.length >= candidateLimit) break;
    }
    if (candidates.length >= candidateLimit) break;
  }

  const maxTrees = 1600;
  const samplingStep = Math.max(1, Math.ceil(candidates.length / maxTrees));
  return {
    type: 'FeatureCollection',
    features: candidates.filter((_candidate, index) => index % samplingStep === 0),
  };
}

function pointInPolygon(longitude: number, latitude: number, rings: Position[][]): boolean {
  if (!rings.length || !pointInRing(longitude, latitude, rings[0])) return false;
  return !rings.slice(1).some((ring) => pointInRing(longitude, latitude, ring));
}

function pointInRing(longitude: number, latitude: number, ring: Position[]): boolean {
  let inside = false;
  for (let current = 0, previous = ring.length - 1; current < ring.length; previous = current++) {
    const [currentLongitude, currentLatitude] = ring[current];
    const [previousLongitude, previousLatitude] = ring[previous];
    const crossesLatitude = (currentLatitude > latitude) !== (previousLatitude > latitude);
    if (
      crossesLatitude &&
      longitude <
        ((previousLongitude - currentLongitude) * (latitude - currentLatitude)) /
          (previousLatitude - currentLatitude) +
          currentLongitude
    ) {
      inside = !inside;
    }
  }
  return inside;
}

function addOverlayLayers(
  map: MapLibreMap,
  metas: LayerMeta[],
  visible: Record<string, boolean>,
  buildingLabelsVisible: boolean,
  layersByMeta: MutableRefObject<Map<string, string[]>>,
  metaByLayer: MutableRefObject<Map<string, LayerMeta>>,
): void {
  for (const meta of [...metas].sort((a, b) => layerRank(a.layer) - layerRank(b.layer))) {
    const source = sourceId(meta.layer);
    if (!map.getSource(source)) {
      map.addSource(source, {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
      });
    }
    if (isWoodlandLayer(meta.layer)) {
      const treeSource = `${source}-tree-points`;
      if (!map.getSource(treeSource)) {
        map.addSource(treeSource, {
          type: 'geojson',
          data: { type: 'FeatureCollection', features: [] },
        });
      }
    }

    let ids = layersByMeta.current.get(meta.layer);
    if (!ids) {
      const specs = featureLayerSpecs(meta);
      ids = [];
      for (const spec of specs) {
        if (!map.getLayer(spec.id)) map.addLayer(spec);
        ids.push(spec.id);
        metaByLayer.current.set(spec.id, meta);
      }
      layersByMeta.current.set(meta.layer, ids);
    }
    for (const id of ids) {
      if (map.getLayer(id)) {
        const isBuildingLabel = id.endsWith('-name-labels');
        const isVisible = visible[meta.layer] !== false && (!isBuildingLabel || buildingLabelsVisible);
        map.setLayoutProperty(id, 'visibility', isVisible ? 'visible' : 'none');
      }
    }
  }
}

function featureLayerSpecs(meta: LayerMeta): LayerSpecification[] {
  const baseId = sourceId(meta.layer);
  const source = baseId;
  const n = meta.layer.toLowerCase();
  const layout = { visibility: 'visible' as const };

  if (n.includes('building')) {
    const layers: LayerSpecification[] = [{
      id: `${baseId}-extrusion`,
      type: 'fill-extrusion',
      source,
      layout,
      paint: {
        'fill-extrusion-color': '#dba779',
        'fill-extrusion-height': 12,
        'fill-extrusion-base': 0,
        'fill-extrusion-opacity': 0.96,
        'fill-extrusion-vertical-gradient': true,
      },
    } as LayerSpecification];
    if (meta.nameCol) {
      layers.push({
        id: `${baseId}-name-labels`,
        type: 'symbol',
        source,
        minzoom: 15,
        filter: [
          'all',
          ['has', meta.nameCol],
          ['!=', ['to-string', ['get', meta.nameCol]], ''],
          ['!=', ['downcase', ['to-string', ['get', meta.nameCol]]], 'unnamed'],
        ],
        layout: {
          ...layout,
          'text-field': ['to-string', ['get', meta.nameCol]],
          'text-font': ['Avenir Next LT Pro Bold'],
          'text-size': 9,
          'text-anchor': 'bottom',
          'text-offset': [0, -0.55],
          'text-max-width': 14,
          'text-allow-overlap': false,
          'text-ignore-placement': false,
          'icon-image': 'quest-building-label',
          'icon-text-fit': 'both',
          'icon-text-fit-padding': [3, 8, 12, 8],
          'icon-anchor': 'bottom',
          'icon-allow-overlap': false,
          'icon-ignore-placement': false,
        },
        paint: {
          'text-color': '#352d45',
          'text-halo-color': '#fff1c8',
          'text-halo-width': 0.6,
        },
      } as LayerSpecification);
    }
    return layers;
  }

  if (n.includes('road') || meta.geomType.toUpperCase().includes('LINE')) {
    return [
      {
        id: `${baseId}-road-edge`,
        type: 'line',
        source,
        layout: { ...layout, 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#897557', 'line-width': 7, 'line-opacity': 0.9 },
      } as LayerSpecification,
      {
        id: `${baseId}-road-surface`,
        type: 'line',
        source,
        layout: { ...layout, 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#ddc69f', 'line-width': 4.5, 'line-opacity': 1 },
      } as LayerSpecification,
    ];
  }

  if (meta.geomType.toUpperCase().includes('POINT')) {
    if (n.includes('tree')) {
      return [{
        id: `${baseId}-symbols`,
        type: 'symbol',
        source,
        layout: {
          ...layout,
          'icon-image': 'quest-tree-icon',
          'icon-size': ICON_SIZE_BY_ZOOM,
          'icon-anchor': 'bottom',
          'icon-allow-overlap': true,
          'icon-ignore-placement': true,
        },
      } as LayerSpecification];
    }
    if (n.includes('power') || n.includes('pole')) {
      return [{
        id: `${baseId}-symbols`,
        type: 'symbol',
        source,
        layout: {
          ...layout,
          'icon-image': 'quest-pole-icon',
          'icon-size': ['interpolate', ['linear'], ['zoom'], 5, 0.62, 12, 0.86, 17, 1, 21, 1],
          'icon-anchor': 'bottom',
          'icon-allow-overlap': true,
          'icon-ignore-placement': true,
        },
      } as LayerSpecification];
    }
    return [{
      id: `${baseId}-points`,
      type: 'circle',
      source,
      layout,
      paint: {
        'circle-radius': 5,
        'circle-color': n.includes('lamp') ? '#f5cb6b' : '#9277ba',
        'circle-stroke-color': '#423753',
        'circle-stroke-width': 1.5,
      },
    } as LayerSpecification];
  }

  const palette = n.includes('woodland') || n.includes('forest')
    ? { fill: '#80a96a', line: '#476941', opacity: 0.68 }
    : n.includes('recreation') || n.includes('park')
      ? { fill: '#7eb7a2', line: '#426f63', opacity: 0.62 }
      : n.includes('parking')
        ? { fill: '#b7a990', line: '#746b5c', opacity: 0.62 }
        : { fill: '#b8aa91', line: '#756953', opacity: 0.58 };
  if (n.includes('woodland') || n.includes('forest')) {
    return [
      {
        id: `${baseId}-polygons`,
        type: 'fill',
        source,
        layout,
        paint: { 'fill-color': palette.fill, 'fill-opacity': 0.68 },
      } as LayerSpecification,
      {
        id: `${baseId}-outlines`,
        type: 'line',
        source,
        layout: { ...layout, 'line-join': 'round' },
        paint: { 'line-color': palette.line, 'line-width': 1.5, 'line-opacity': 0.9 },
      } as LayerSpecification,
      {
        id: `${baseId}-upright-trees`,
        type: 'symbol',
        source: `${baseId}-tree-points`,
        minzoom: 11,
        layout: {
          ...layout,
          'icon-image': 'quest-forest-tree-icon',
          'icon-size': ['interpolate', ['linear'], ['zoom'], 11, 0.22, 15, 0.38, 19, 0.52],
          'icon-anchor': 'bottom',
          'icon-pitch-alignment': 'viewport',
          'icon-rotation-alignment': 'viewport',
          'icon-allow-overlap': true,
          'icon-ignore-placement': true,
        },
      } as LayerSpecification,
    ];
  }
  return [{
    id: `${baseId}-polygons`,
    type: 'fill',
    source,
    layout,
    paint: {
      'fill-color': palette.fill,
      'fill-outline-color': palette.line,
      'fill-opacity': palette.opacity,
    },
  } as LayerSpecification];
}

function registerSvgImage(
  map: MapLibreMap,
  id: string,
  svg: string,
  metadata: Parameters<MapLibreMap['addImage']>[2] = {},
): Promise<void> {
  if (map.hasImage(id)) return Promise.resolve();
  let imagePromises = registeredImagePromises.get(map);
  if (!imagePromises) {
    imagePromises = new Map();
    registeredImagePromises.set(map, imagePromises);
  }
  const existing = imagePromises.get(id);
  if (existing) return existing;

  const promise = new Promise<void>((resolve, reject) => {
    const image = new Image();
    image.onload = () => {
      if (!map.hasImage(id)) map.addImage(id, image, { pixelRatio: 2, ...metadata });
      resolve();
    };
    image.onerror = (error) => reject(new Error(`Could not load map image "${id}": ${String(error)}`));
    image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  });
  imagePromises.set(id, promise);
  void promise.catch(() => imagePromises?.delete(id));
  return promise;
}
