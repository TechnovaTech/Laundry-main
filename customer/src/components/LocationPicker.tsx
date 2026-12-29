import { useEffect, useRef, useState } from 'react';
import { Crosshair, MapPin, Loader2, Maximize2, Check } from 'lucide-react';
import { Capacitor } from '@capacitor/core';
import { Geolocation } from '@capacitor/geolocation';

export interface PickedLocation {
  latitude: number;
  longitude: number;
  /**
   * Whether the customer put this pin here, as opposed to the screen having
   * geocoded their typed address for them.
   *
   * Both produce coordinates, but only one of them is a person saying "yes,
   * that is my door". The caller requires this before it will save.
   */
  confirmed?: boolean;
}

interface LocationPickerProps {
  /** Typed address, used only to centre the map the first time. */
  address: { street?: string; city?: string; state?: string; pincode?: string };
  value?: PickedLocation | null;
  onChange: (location: PickedLocation) => void;
}

const MAPS_KEY = import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined;
const SCRIPT_ID = 'google-maps-js';

/** Loads the Maps JS API once and resolves when google.maps is ready. */
function loadGoogleMaps(): Promise<void> {
  if (typeof window === 'undefined') return Promise.reject(new Error('no window'));
  if ((window as any).google?.maps) return Promise.resolve();
  if (!MAPS_KEY) return Promise.reject(new Error('Maps key missing'));

  const existing = document.getElementById(SCRIPT_ID) as HTMLScriptElement | null;
  if (existing) {
    return new Promise((resolve, reject) => {
      existing.addEventListener('load', () => resolve());
      existing.addEventListener('error', () => reject(new Error('Maps failed to load')));
    });
  }

  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.id = SCRIPT_ID;
    script.src = `https://maps.googleapis.com/maps/api/js?key=${MAPS_KEY}&libraries=geocoding`;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('Maps failed to load'));
    document.head.appendChild(script);
  });
}

// Bengaluru, so the map opens somewhere sensible while we work out the real spot
const FALLBACK = { lat: 12.9716, lng: 77.5946 };

const LocationPicker = ({ address, value, onChange }: LocationPickerProps) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<any>(null);
  const markerRef = useRef<any>(null);

  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const [locating, setLocating] = useState(false);
  // A 224px map is a hard place to put a pin on a door. Full screen is the
  // same map, same marker -- only the box around it grows.
  const [expanded, setExpanded] = useState(false);

  const publish = (lat: number, lng: number, confirmed: boolean) => {
    onChange({
      latitude: Number(lat.toFixed(6)),
      longitude: Number(lng.toFixed(6)),
      confirmed,
    });
  };

  const moveTo = (lat: number, lng: number, confirmed: boolean, recentre = true) => {
    if (!mapRef.current || !markerRef.current) return;
    const point = { lat, lng };
    markerRef.current.setPosition(point);
    if (recentre) mapRef.current.panTo(point);
    publish(lat, lng, confirmed);
  };

  /** Keeps the pin where it is and records that the customer accepted it. */
  const confirmHere = () => {
    const position = markerRef.current?.getPosition?.();
    if (position) publish(position.lat(), position.lng(), true);
    else if (value) publish(value.latitude, value.longitude, true);
  };

  // Build the map once the script is in
  useEffect(() => {
    let cancelled = false;

    loadGoogleMaps()
      .then(() => {
        if (cancelled || !containerRef.current) return;
        const google = (window as any).google;

        const start = value?.latitude && value?.longitude
          ? { lat: value.latitude, lng: value.longitude }
          : FALLBACK;

        const map = new google.maps.Map(containerRef.current, {
          center: start,
          zoom: value ? 17 : 12,
          disableDefaultUI: true,
          zoomControl: true,
          gestureHandling: 'greedy',
        });

        const marker = new google.maps.Marker({
          position: start,
          map,
          draggable: true,
          title: 'Drag to your exact location',
        });

        // Dragging the pin or tapping the map is the customer placing it, so
        // either one counts as the confirmation by itself.
        marker.addListener('dragend', () => {
          const p = marker.getPosition();
          if (p) publish(p.lat(), p.lng(), true);
        });
        map.addListener('click', (e: any) => {
          if (e.latLng) moveTo(e.latLng.lat(), e.latLng.lng(), true, false);
        });

        mapRef.current = map;
        markerRef.current = marker;
        setReady(true);

        // Nothing pinned yet: centre on the typed address so the pin starts close
        if (!value?.latitude) {
          const parts = [address.street, address.city, address.state, address.pincode, 'India']
            .map((p) => (p || '').trim())
            .filter(Boolean);
          if (parts.length > 1) {
            new google.maps.Geocoder().geocode({ address: parts.join(', ') }, (results: any, status: string) => {
              if (cancelled) return;
              if (status === 'OK' && results?.[0]?.geometry?.location) {
                const loc = results[0].geometry.location;
                map.setZoom(16);
                // confirmed: false -- this is a starting guess from the typed
                // address, which is the very thing that put a captain a street
                // away. The customer still has to accept or move it.
                moveTo(loc.lat(), loc.lng(), false);
              }
            });
          }
        }
      })
      .catch((e) => !cancelled && setError(e.message || 'Could not load the map'));

    return () => { cancelled = true; };
    // Built once; later address edits should not rebuild the map under the pin
  }, []);

  /**
   * Grows or shrinks the map.
   *
   * The container element never moves in the tree -- only its classes change --
   * so the Google map instance bound to it survives. It does have to be told
   * the box changed, and re-centred, or the pin ends up off the edge.
   */
  const setSize = (next: boolean) => {
    setExpanded(next);
    window.setTimeout(() => {
      const map = mapRef.current;
      const marker = markerRef.current;
      if (!map || !marker) return;
      const google = (window as any).google;
      google?.maps?.event?.trigger(map, 'resize');
      const position = marker.getPosition();
      if (position) map.panTo(position);
      if (next && map.getZoom() < 17) map.setZoom(17);
    }, 80);
  };

  // Nothing behind the full-screen map should scroll under it.
  useEffect(() => {
    if (!expanded) return;
    const root = document.getElementById('root');
    const previous = { body: document.body.style.overflow, root: root?.style.overflow };
    document.body.style.overflow = 'hidden';
    if (root) root.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previous.body;
      if (root) root.style.overflow = previous.root ?? '';
    };
  }, [expanded]);

  /**
   * Finds the customer and drops the pin on them.
   *
   * Inside the app this goes through the Capacitor plugin rather than
   * `navigator.geolocation`. The WebView's own call can never succeed on
   * Android unless the runtime permission has been granted, and nothing was
   * ever asking for it -- the app did not even appear in Android's location
   * list, so a customer who turned location on in Settings saw no change. The
   * plugin is what raises that prompt. In a browser there is no plugin and no
   * runtime permission, so the standard API is used directly.
   */
  const useMyLocation = async () => {
    setError('');
    setLocating(true);

    const place = (latitude: number, longitude: number) => {
      setLocating(false);
      if (mapRef.current) mapRef.current.setZoom(18);
      moveTo(latitude, longitude, true);
    };

    if (Capacitor.isNativePlatform()) {
      try {
        let status = await Geolocation.checkPermissions();
        if (status.location !== 'granted' && status.coarseLocation !== 'granted') {
          status = await Geolocation.requestPermissions({ permissions: ['location'] });
        }
        if (status.location !== 'granted' && status.coarseLocation !== 'granted') {
          setLocating(false);
          setError('Location permission was denied. Allow it in Settings, or drag the pin instead.');
          return;
        }
        const position = await Geolocation.getCurrentPosition({
          enableHighAccuracy: true,
          timeout: 15000,
          maximumAge: 0,
        });
        place(position.coords.latitude, position.coords.longitude);
      } catch (e: any) {
        setLocating(false);
        // A phone with location services switched off at the system level
        // reports this rather than a permission refusal.
        const message = String(e?.message || '');
        setError(
          /denied|permission/i.test(message)
            ? 'Location permission was denied. Allow it in Settings, or drag the pin instead.'
            : /disabled|unavailable|provider/i.test(message)
              ? 'Turn on Location in your phone settings, or drag the pin to your door.'
              : 'Could not get your location. Drag the pin to set it.'
        );
      }
      return;
    }

    if (!navigator.geolocation) {
      setLocating(false);
      setError('This device cannot share its location.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => place(pos.coords.latitude, pos.coords.longitude),
      (err) => {
        setLocating(false);
        setError(
          err.code === err.PERMISSION_DENIED
            ? 'Location permission was denied. Allow it, or drag the pin instead.'
            : 'Could not get your location. Drag the pin to set it.'
        );
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
    );
  };

  return (
    <div
      className={
        expanded
          ? 'fixed inset-0 z-[60] bg-white flex flex-col'
          : 'bg-white rounded-2xl p-4 shadow-lg'
      }
      style={
        expanded
          ? {
              paddingTop: 'env(safe-area-inset-top, 0px)',
              paddingBottom: 'env(safe-area-inset-bottom, 0px)',
            }
          : undefined
      }
    >
      <div className={expanded ? 'flex items-start justify-between gap-3 px-4 pt-3 pb-2' : ''}>
        <div className="min-w-0">
          <h3 className="text-base font-bold text-black mb-1 flex items-center gap-2">
            <MapPin className="w-4 h-4 flex-shrink-0" style={{ color: '#452D9B' }} />
            Pin your exact location
          </h3>
          <p className="text-xs text-gray-600 mb-3">
            Drag the pin to your door. This is the point your captain will navigate to.
          </p>
        </div>
        {expanded && (
          <button
            type="button"
            onClick={() => setSize(false)}
            className="flex-shrink-0 h-9 px-4 rounded-full text-white text-sm font-semibold flex items-center gap-1.5"
            style={{ background: 'linear-gradient(to right, #452D9B, #07C8D0)' }}
          >
            <Check className="w-4 h-4" />
            Done
          </button>
        )}
      </div>

      <div
        className={
          expanded
            ? 'relative flex-1 border-y border-gray-200 bg-gray-100'
            : 'relative h-56 rounded-xl overflow-hidden border border-gray-200 bg-gray-100'
        }
      >
        <div ref={containerRef} className="w-full h-full" />
        {!ready && !error && (
          <div className="absolute inset-0 flex items-center justify-center text-sm text-gray-500">
            Loading map...
          </div>
        )}
        {error && (
          <div className="absolute inset-x-2 bottom-2 rounded-lg bg-white/95 px-3 py-2 text-center text-xs text-gray-700 shadow pointer-events-none">
            {error}
          </div>
        )}
      </div>

      {/* Below the map, not on it. Google draws its own panels over the top
          right corner -- a watermark, and a dialog when something is wrong
          with the key -- and a control hidden under one of those is a control
          nobody finds. */}
      {!expanded && (
        <button
          type="button"
          onClick={() => setSize(true)}
          disabled={!ready || !!error}
          className="mt-2 w-full h-10 rounded-xl border border-gray-200 bg-gray-50 text-xs font-semibold text-black flex items-center justify-center gap-1.5 disabled:opacity-50"
        >
          <Maximize2 className="w-3.5 h-3.5" style={{ color: '#452D9B' }} />
          Open full screen to place the pin
        </button>
      )}

      <div className={expanded ? 'px-4 pt-3' : ''}>
        <button
          type="button"
          onClick={useMyLocation}
          disabled={locating || !ready}
          className="w-full mt-3 h-11 rounded-2xl font-semibold text-white text-sm flex items-center justify-center gap-2 disabled:opacity-60"
          style={{ background: 'linear-gradient(to right, #452D9B, #07C8D0)' }}
        >
          {locating
            ? <><Loader2 className="w-4 h-4 animate-spin" /> Finding you...</>
            : <><Crosshair className="w-4 h-4" /> Use my current location</>}
        </button>

        {/* A pin that landed here on its own is not yet an answer. One tap
            accepts it; dragging it accepts it too. Saving is blocked until one
            of those happens. */}
        {value?.latitude && !value.confirmed && (
          <button
            type="button"
            onClick={confirmHere}
            disabled={!ready}
            className="w-full mt-2 h-11 rounded-2xl font-semibold text-white text-sm flex items-center justify-center gap-2 disabled:opacity-60"
            style={{ background: 'linear-gradient(to right, #452D9B, #07C8D0)' }}
          >
            <Check className="w-4 h-4" />
            Confirm this is my location
          </button>
        )}

        {value?.latitude && value.confirmed ? (
          <p className="text-[11px] text-green-700 mt-2 text-center font-semibold">
            Location confirmed — {value.latitude.toFixed(5)}, {value.longitude.toFixed(5)}
          </p>
        ) : value?.latitude ? (
          <p className="text-[11px] mt-2 text-center" style={{ color: '#b45309' }}>
            This pin was placed from your typed address. Check it, then confirm — or
            drag it to your door.
          </p>
        ) : (
          <p className="text-[11px] text-gray-500 mt-2 text-center">
            No pin set yet — your captain will only have the typed address.
          </p>
        )}
      </div>
    </div>
  );
};

export default LocationPicker;
