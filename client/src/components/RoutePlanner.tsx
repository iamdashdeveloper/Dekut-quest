import { useEffect, useMemo, useState, type FormEvent } from 'react';
import type { BuildingPlace, RouteOrigin, RouteResponse } from '../types';

interface Props {
  open: boolean;
  buildings: BuildingPlace[];
  loading: boolean;
  route: RouteResponse | null;
  onRoute: (origin: RouteOrigin, destinationId: string) => void;
  onError: (message: string) => void;
  onClear: () => void;
  onClose: () => void;
  onGuide: () => void;
}

export default function RoutePlanner({ open, buildings, loading, route, onRoute, onError, onClear, onClose, onGuide }: Props) {
  const [originType, setOriginType] = useState<'gps' | 'building'>('gps');
  const [originBuildingId, setOriginBuildingId] = useState('');
  const [destinationId, setDestinationId] = useState('');
  const [clock, setClock] = useState(() => new Date());
  const duplicateNames = useMemo(() => {
    const counts = new Map<string, number>();
    for (const building of buildings) counts.set(building.name, (counts.get(building.name) ?? 0) + 1);
    return counts;
  }, [buildings]);

  useEffect(() => {
    if (!buildings.some((building) => building.id === destinationId)) {
      setDestinationId(buildings[0]?.id ?? '');
    }
    if (!buildings.some((building) => building.id === originBuildingId)) {
      setOriginBuildingId(buildings[0]?.id ?? '');
    }
  }, [buildings, destinationId, originBuildingId]);

  useEffect(() => {
    if (!route || !open) return;
    const timer = window.setInterval(() => setClock(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, [open, route]);

  if (!open) return null;

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!destinationId) {
      onError('Choose a destination building first.');
      return;
    }
    if (originType === 'building') {
      if (!originBuildingId) {
        onError('Choose a starting building first.');
        return;
      }
      if (originBuildingId === destinationId) {
        onError('Choose a different starting building.');
        return;
      }
      onRoute({ type: 'building', id: originBuildingId }, destinationId);
      return;
    }
    if (!navigator.geolocation) {
      onError('Location is not supported by this browser.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (position) => onRoute(
        { type: 'gps', longitude: position.coords.longitude, latitude: position.coords.latitude },
        destinationId,
      ),
      (error) => {
        if (error.code === error.PERMISSION_DENIED) onError('Allow location access to route from your current position.');
        else if (error.code === error.TIMEOUT) onError('Location request timed out. Try again.');
        else onError('Your current location is unavailable.');
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 },
    );
  };

  const arrival = route ? new Date(clock.getTime() + route.estimatedMinutes * 60_000) : null;

  return (
    <div className="bottom-sheet pixel-box route-planner-panel" role="dialog" aria-label="Walking navigation">
      <div className="route-panel-head">
        <div>
          <span className="pixel-font-sm muted">DEKUT QUEST</span>
          <h2 className="pixel-font-sm">PLAN A WALK</h2>
        </div>
        <button className="route-guide-btn pixel-font-sm" type="button" onClick={onGuide}>GUIDE</button>
        <button className="sheet-close icon-btn" aria-label="Close navigation" onClick={onClose}>×</button>
      </div>
      <div className="sheet-body route-planner">
        <form onSubmit={submit}>
          <label className="route-field">
            <span className="pixel-font-sm">START FROM</span>
            <select id="route-origin-type" value={originType} onChange={(event) => setOriginType(event.target.value as 'gps' | 'building')}>
              <option value="gps">My current location</option>
              <option value="building">A campus building</option>
            </select>
          </label>
          {originType === 'building' && (
            <label className="route-field">
              <span className="pixel-font-sm">STARTING BUILDING</span>
              <BuildingSelect id="route-origin-building" value={originBuildingId} buildings={buildings} duplicateNames={duplicateNames} onChange={setOriginBuildingId} />
            </label>
          )}
          <label className="route-field">
            <span className="pixel-font-sm">DESTINATION</span>
            <BuildingSelect id="route-destination" value={destinationId} buildings={buildings} duplicateNames={duplicateNames} onChange={setDestinationId} />
          </label>
          <button id="route-submit" className="pixel-btn pixel-box sheet-zoom route-submit" type="submit" disabled={loading || buildings.length === 0}>
            {loading ? 'PLANNING YOUR WALK…' : route ? 'REPLAN WALK' : 'START QUEST'}
          </button>
        </form>

        {route && arrival && (
          <div className="route-summary route-navigation-profile" role="status">
            <div className="route-distance">
              <strong>{formatDistance(route.distanceMeters)}</strong>
              <span>walking route</span>
            </div>
            <div className="route-times">
              <span><small>WALK</small><strong>{route.estimatedMinutes} min</strong></span>
              <span><small>NOW</small><strong>{formatTime(clock)}</strong></span>
              <span><small>ARRIVE</small><strong>{formatTime(arrival)}</strong></span>
            </div>
            <p className="route-character-status"><span aria-hidden>🧭</span> YOUR QUEST IS UNDERWAY</p>
            <button className="route-clear" type="button" onClick={onClear}>END QUEST</button>
          </div>
        )}
      </div>
    </div>
  );
}

function BuildingSelect({
  id,
  value,
  buildings,
  duplicateNames,
  onChange,
}: {
  id: string;
  value: string;
  buildings: BuildingPlace[];
  duplicateNames: Map<string, number>;
  onChange: (id: string) => void;
}) {
  return (
    <select id={id} value={value} onChange={(event) => onChange(event.target.value)} required>
      <option value="" disabled>Choose a building…</option>
      {buildings.map((building) => (
        <option key={building.id} value={building.id}>
          {building.name}{(duplicateNames.get(building.name) ?? 0) > 1 ? ` · #${building.id}` : ''}
        </option>
      ))}
    </select>
  );
}

function formatDistance(meters: number): string {
  if (meters < 1000) return `${meters} m`;
  return `${(meters / 1000).toFixed(1)} km`;
}

function formatTime(date: Date): string {
  return date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}
