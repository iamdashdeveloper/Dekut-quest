import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import { icons } from '../icons';

interface Props {
  map: L.Map | null;
  onError: (msg: string) => void;
}

interface Fix { lat: number; lng: number; acc: number; }

const pinIcon = L.divIcon({
  className: 'locate-pin',
  iconSize: [22, 22],
  iconAnchor: [11, 11],
});

export default function LocateButton({ map, onError }: Props) {
  const [fix, setFix] = useState<Fix | null>(null);
  const [busy, setBusy] = useState(false);
  const markerRef = useRef<L.Marker | null>(null);
  const circleRef = useRef<L.Circle | null>(null);

  useEffect(() => {
    if (!map || !fix) return;
    if (!markerRef.current) {
      markerRef.current = L.marker([fix.lat, fix.lng], { icon: pinIcon, interactive: false, zIndexOffset: 1000 }).addTo(map);
      circleRef.current = L.circle([fix.lat, fix.lng], {
        radius: Math.max(fix.acc, 5),
        className: 'accuracy-circle',
        interactive: false,
      }).addTo(map);
    } else {
      markerRef.current.setLatLng([fix.lat, fix.lng]);
      circleRef.current?.setLatLng([fix.lat, fix.lng]);
      circleRef.current?.setRadius(Math.max(fix.acc, 5));
    }
  }, [map, fix]);

  const locate = () => {
    if (!map) return;
    // Re-tap recenteres on the existing fix instead of re-requesting GPS.
    if (fix) {
      map.setView([fix.lat, fix.lng], Math.max(map.getZoom(), 17));
      return;
    }
    if (!('geolocation' in navigator)) {
      onError('Geolocation is not supported by this browser.');
      return;
    }
    setBusy(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setBusy(false);
        const f = { lat: pos.coords.latitude, lng: pos.coords.longitude, acc: pos.coords.accuracy || 30 };
        setFix(f);
        map.setView([f.lat, f.lng], 17);
      },
      (err) => {
        setBusy(false);
        if (err.code === err.POSITION_UNAVAILABLE) onError('Your position is unavailable right now.');
        else if (err.code === err.TIMEOUT) onError('Location request timed out — try again.');
        else onError('Location permission denied. Enable it in your browser settings and retry.');
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 60_000 },
    );
  };

  return (
    <button
      className="locate-btn pixel-box"
      aria-label={fix ? 'Recenter on my location' : 'Show my location'}
      onClick={locate}
      disabled={!map || busy}
    >
      <img src={icons.locate} alt="" aria-hidden />
    </button>
  );
}
