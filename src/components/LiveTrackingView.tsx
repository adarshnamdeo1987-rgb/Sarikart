import React, { useEffect, useRef, useState } from 'react';
import {
  AdvancedMarker,
  APIProvider,
  InfoWindow,
  Map as GoogleMap,
  Pin,
  useAdvancedMarkerRef,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import { Navigation, PackageCheck, Radio, Search, Truck } from 'lucide-react';
import { doc, getDoc, serverTimestamp, updateDoc } from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { db } from '../lib/firebase';
import { SATNA_STORE_COORDS } from '../data/storeDefaults';
import type { Order, OrderStatus, PublicTracking, StoreSettings } from '../types';

const MAPS_API_KEY = import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '';

const ORDER_STEPS: OrderStatus[] = [
  'PLACED',
  'PACKED',
  'DISPATCHED',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
];

interface LatLngLiteral {
  lat: number;
  lng: number;
}

interface PolylineLike {
  setOptions: (opts: { strokeColor: string; strokeWeight: number }) => void;
  setMap: (map: unknown) => void;
}

interface RouteLike {
  createPolylines: () => PolylineLike[];
  viewport?: unknown;
  distanceMeters?: number;
  durationMillis?: number;
}

function serializePoint(val: LatLngLiteral | null): string {
  if (!val) return '';
  return `${val.lat.toFixed(5)},${val.lng.toFixed(5)}`;
}

const DeliveryRouteOverlay: React.FC<{
  origin: LatLngLiteral;
  destination: LatLngLiteral;
  onSummary?: (distanceKm: string, durationMins: number) => void;
}> = ({ origin, destination, onSummary }) => {
  const map = useMap();
  const routesLib = useMapsLibrary('routes');
  const polylinesRef = useRef<PolylineLike[]>([]);
  const lastFetchedKeyRef = useRef<string | null>(null);
  const onSummaryRef = useRef(onSummary);

  useEffect(() => {
    onSummaryRef.current = onSummary;
  });

  const originKey = serializePoint(origin);
  const destKey = serializePoint(destination);

  useEffect(() => {
    if (!routesLib || !map || !originKey || !destKey) return;
    const requestKey = `${originKey}->${destKey}`;
    if (lastFetchedKeyRef.current === requestKey) return;
    lastFetchedKeyRef.current = requestKey;
    let cancelled = false;

    polylinesRef.current.forEach((p) => p.setMap(null));
    polylinesRef.current = [];

    const routeClass = (
      routesLib as unknown as {
        Route?: {
          computeRoutes: (req: unknown) => Promise<{ routes?: RouteLike[] }>;
        };
      }
    ).Route;

    if (!routeClass) return;

    routeClass
      .computeRoutes({
        origin,
        destination,
        travelMode: 'DRIVING',
        fields: ['path', 'distanceMeters', 'durationMillis', 'viewport'],
      })
      .then(({ routes }) => {
        if (cancelled || !routes?.length) return;
        const primary = routes[0];
        const created = primary.createPolylines();
        created.forEach((line) => {
          line.setOptions({ strokeColor: '#8B1E24', strokeWeight: 5 });
          line.setMap(map);
        });
        polylinesRef.current = created;
        if (primary.viewport && typeof (map as { fitBounds?: (b: unknown) => void }).fitBounds === 'function') {
          (map as { fitBounds: (b: unknown) => void }).fitBounds(primary.viewport);
        }
        const distKm = ((primary.distanceMeters ?? 0) / 1000).toFixed(1);
        const mins = Math.max(1, Math.round((primary.durationMillis ?? 0) / 60000));
        onSummaryRef.current?.(distKm, mins);
      })
      .catch(() => {
        // Keep key latched so failed or quota-limited route requests do not auto-retry
      });

    return () => {
      cancelled = true;
    };
  }, [routesLib, map, originKey, destKey, origin, destination]);

  useEffect(() => {
    return () => {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
    };
  }, []);

  return null;
};

const StoreMarkerWithInfo: React.FC<{ storeSettings: StoreSettings }> = ({ storeSettings }) => {
  const [markerRef, marker] = useAdvancedMarkerRef();
  const [open, setOpen] = useState(false);

  return (
    <>
      <AdvancedMarker
        ref={markerRef}
        position={SATNA_STORE_COORDS}
        onClick={() => setOpen(true)}
        title="SARI-KA Flagship Boutique, Satna"
      >
        <Pin background="#8B1E24" borderColor="#5C1216" glyphColor="#FAF8F5" scale={1.2} />
      </AdvancedMarker>
      {open && marker && (
        <InfoWindow anchor={marker} onCloseClick={() => setOpen(false)}>
          <div className="p-1 text-xs text-[#1C1917] max-w-[220px]">
            <p className="font-semibold">{storeSettings.storeName}</p>
            <p className="text-[#57534E] mt-0.5">{storeSettings.address}</p>
            <p className="font-mono mt-1">+91 {storeSettings.phone}</p>
          </div>
        </InfoWindow>
      )}
    </>
  );
};

interface LiveTrackingViewProps {
  storeSettings: StoreSettings;
  user: User | null;
  userOrders: Order[];
  initialTrackingCode?: string;
}

export const LiveTrackingView: React.FC<LiveTrackingViewProps> = ({
  storeSettings,
  user,
  userOrders,
  initialTrackingCode,
}) => {
  const [lookupCode, setLookupCode] = useState(initialTrackingCode || '');
  const [tracking, setTracking] = useState<PublicTracking>({
    trackingCode: 'SK-SATNA-LIVE',
    orderNumber: 'SK-DEMO-101',
    orderStatus: 'OUT_FOR_DELIVERY',
    deliveryType: 'SATNA_LOCAL',
    courierName: 'SARI-KA Satna Express',
    locationLabel: 'Jaystambh Chowk Dispatch Hub, Satna',
    driverLat: SATNA_STORE_COORDS.lat + 0.004,
    driverLng: SATNA_STORE_COORDS.lng + 0.005,
    destLat: SATNA_STORE_COORDS.lat + 0.015,
    destLng: SATNA_STORE_COORDS.lng + 0.018,
    etaMinutes: 22,
  });
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [sharingLive, setSharingLive] = useState(false);
  const [routeSummary, setRouteSummary] = useState<{ km: string; mins: number } | null>(null);
  const [wsConnected, setWsConnected] = useState(false);

  const wsRef = useRef<WebSocket | null>(null);
  const watchIdRef = useRef<number | null>(null);

  useEffect(() => {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${proto}//${window.location.host}/ws`);
    wsRef.current = ws;

    ws.onopen = () => {
      setWsConnected(true);
      ws.send(
        JSON.stringify({
          type: 'room:join',
          room: `tracking:${tracking.trackingCode}`,
          role: 'viewer',
        })
      );
    };

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data as string) as {
          type?: string;
          payload?: {
            driverLat?: number;
            driverLng?: number;
            locationLabel?: string;
            etaMinutes?: number;
          };
        };
        if (msg.type === 'location:update' && msg.payload) {
          setTracking((prev) => ({
            ...prev,
            driverLat: msg.payload?.driverLat ?? prev.driverLat,
            driverLng: msg.payload?.driverLng ?? prev.driverLng,
            locationLabel: msg.payload?.locationLabel ?? prev.locationLabel,
            etaMinutes: msg.payload?.etaMinutes ?? prev.etaMinutes,
          }));
        }
      } catch {
        // ignore malformed
      }
    };

    ws.onclose = () => setWsConnected(false);

    return () => {
      ws.close();
    };
  }, [tracking.trackingCode]);

  useEffect(() => {
    return () => {
      if (watchIdRef.current !== null && navigator.geolocation) {
        navigator.geolocation.clearWatch(watchIdRef.current);
      }
    };
  }, []);

  const fetchTrackingRecord = async (code: string) => {
    const clean = code.trim();
    if (!clean) return;
    setLookupError(null);
    try {
      const snap = await getDoc(doc(db, 'publicTracking', clean));
      if (!snap.exists()) {
        setLookupError(`No shipment found for tracking code "${clean}".`);
        return;
      }
      setTracking(snap.data() as PublicTracking);
    } catch {
      setLookupError('Unable to fetch tracking record. Verify code format.');
    }
  };

  const toggleLiveLocationShare = () => {
    if (sharingLive) {
      if (watchIdRef.current !== null && navigator.geolocation) {
        navigator.geolocation.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }
      setSharingLive(false);
      return;
    }

    if (!navigator.geolocation) {
      setLookupError('Geolocation is not supported on this browser.');
      return;
    }

    setSharingLive(true);
    setLookupError(null);
    watchIdRef.current = navigator.geolocation.watchPosition(
      async (pos) => {
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        const nextPayload = {
          driverLat: lat,
          driverLng: lng,
          locationLabel: `Live GPS (${lat.toFixed(4)}, ${lng.toFixed(4)})`,
          etaMinutes: 15,
        };
        setTracking((prev) => ({ ...prev, ...nextPayload }));
        if (wsRef.current?.readyState === WebSocket.OPEN) {
          wsRef.current.send(
            JSON.stringify({
              type: 'location:update',
              room: `tracking:${tracking.trackingCode}`,
              payload: nextPayload,
            })
          );
        }
        if (user && tracking.trackingCode !== 'SK-SATNA-LIVE') {
          try {
            await updateDoc(doc(db, 'publicTracking', tracking.trackingCode), {
              ...nextPayload,
              updatedAt: serverTimestamp(),
            });
          } catch {
            // Skip persistence if user lacks permission on demo code
          }
        }
      },
      () => {
        setLookupError('Location access denied. Enable GPS permissions to broadcast live location.');
        setSharingLive(false);
      },
      { enableHighAccuracy: true, maximumAge: 5000 }
    );
  };

  const activeStepIdx = Math.max(0, ORDER_STEPS.indexOf(tracking.orderStatus));

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      {/* Top Lookup & Quick Select */}
      <div className="bg-white border border-[#E5E0D8] p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <p className="text-xs text-[#8B1E24] font-medium">
            Satna Local Express & Courier Tracking
          </p>
          <h1 className="font-display text-3xl font-semibold text-[#1C1917] mt-1">
            Live Location & Shipment Map
          </h1>
          <p className="text-xs text-[#57534E] mt-1">
            Store Origin: {storeSettings.address}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void fetchTrackingRecord(lookupCode);
            }}
            className="flex gap-2"
          >
            <input
              type="text"
              value={lookupCode}
              onChange={(e) => setLookupCode(e.target.value)}
              placeholder="Enter Tracking Code (TRK_...)"
              className="w-56 px-3 py-2 border border-[#E5E0D8] text-sm font-mono focus:outline-none focus:border-[#8B1E24]"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#8B1E24] text-white text-xs font-medium hover:bg-[#6E161B]"
            >
              <Search className="w-3.5 h-3.5" />
              Track
            </button>
          </form>

          <button
            type="button"
            onClick={toggleLiveLocationShare}
            className={`inline-flex items-center gap-1.5 px-4 py-2 border text-xs font-medium transition-colors ${
              sharingLive
                ? 'bg-[#166534] text-white border-[#166534]'
                : 'bg-white text-[#1C1917] border-[#E5E0D8] hover:border-[#8B1E24]'
            }`}
          >
            <Radio className="w-3.5 h-3.5" />
            {sharingLive ? 'Sharing Live GPS' : 'Share Live Location'}
          </button>
        </div>
      </div>

      {userOrders.length > 0 && (
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          <span className="text-xs text-[#78716C] shrink-0">Your Orders:</span>
          {userOrders.map((ord) => (
            <button
              key={ord.id}
              type="button"
              onClick={() => {
                setLookupCode(ord.trackingCode);
                void fetchTrackingRecord(ord.trackingCode);
              }}
              className="px-3 py-1.5 bg-white border border-[#E5E0D8] text-xs font-mono hover:border-[#8B1E24] whitespace-nowrap shrink-0"
            >
              {ord.orderNumber} · {ord.trackingCode}
            </button>
          ))}
        </div>
      )}

      {lookupError && (
        <div className="p-3 bg-[#FEF2F2] border border-[#FCA5A5] text-xs text-[#991B1B]">
          {lookupError}
        </div>
      )}

      {/* Main Split: Status Timeline + Google Map */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-4 bg-white border border-[#E5E0D8] p-6 space-y-6">
          <div>
            <div className="flex items-center justify-between text-xs text-[#78716C]">
              <span className="font-mono">{tracking.trackingCode}</span>
              <span>{wsConnected ? 'Live Sync Active' : 'Connecting...'}</span>
            </div>
            <h2 className="font-display text-2xl font-semibold text-[#1C1917] mt-1">
              Order {tracking.orderNumber}
            </h2>
            <p className="text-xs text-[#57534E] mt-1">
              {tracking.courierName || 'SARI-KA Local Express'} ·{' '}
              {tracking.deliveryType === 'SATNA_LOCAL' ? 'Satna Local' : 'Courier'}
            </p>
          </div>

          <div className="p-4 bg-[#FAF8F5] border border-[#E5E0D8] space-y-1.5 text-xs">
            <div className="flex items-center gap-2 font-medium text-[#1C1917]">
              <Navigation className="w-3.5 h-3.5 text-[#8B1E24]" />
              <span>{tracking.locationLabel || 'Near Jaystambh Chowk, Satna'}</span>
            </div>
            <p className="text-[#57534E] font-mono tabular-nums">
              {routeSummary
                ? `Route: ${routeSummary.km} km · ETA ~${routeSummary.mins} mins`
                : `Estimated Arrival: ${tracking.etaMinutes ?? 30} mins`}
            </p>
          </div>

          {/* Step-by-Step Courier Timeline */}
          <div className="space-y-3">
            <p className="text-xs font-medium text-[#1C1917]">Courier Milestone Progress</p>
            {ORDER_STEPS.map((st, idx) => {
              const reached = idx <= activeStepIdx;
              return (
                <div key={st} className="flex items-center gap-3 text-xs">
                  <div
                    className={`w-6 h-6 flex items-center justify-center border font-mono ${
                      reached
                        ? 'bg-[#8B1E24] text-white border-[#8B1E24]'
                        : 'bg-white text-[#78716C] border-[#E5E0D8]'
                    }`}
                  >
                    {idx === ORDER_STEPS.length - 1 ? (
                      <PackageCheck className="w-3.5 h-3.5" />
                    ) : (
                      idx + 1
                    )}
                  </div>
                  <div>
                    <p className={reached ? 'font-semibold text-[#1C1917]' : 'text-[#78716C]'}>
                      {st.replaceAll('_', ' ')}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="lg:col-span-8 bg-white border border-[#E5E0D8] min-h-[420px] relative">
          {MAPS_API_KEY ? (
            <APIProvider apiKey={MAPS_API_KEY} language="en" region="IN">
              <GoogleMap
                mapId="DEMO_MAP_ID"
                defaultCenter={SATNA_STORE_COORDS}
                defaultZoom={13}
                gestureHandling="greedy"
                internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
                style={{ width: '100%', height: '100%', minHeight: '420px' }}
              >
                <StoreMarkerWithInfo storeSettings={storeSettings} />

                <AdvancedMarker
                  position={{ lat: tracking.driverLat, lng: tracking.driverLng }}
                  title="Live Courier / Delivery Rider"
                >
                  <div className="px-2 py-1 bg-[#1C1917] text-white text-[11px] font-mono border border-[#E2B96F] flex items-center gap-1 shadow">
                    <Truck className="w-3 h-3 text-[#E2B96F]" />
                    Rider
                  </div>
                </AdvancedMarker>

                {tracking.destLat != null && tracking.destLng != null && (
                  <>
                    <AdvancedMarker
                      position={{ lat: tracking.destLat, lng: tracking.destLng }}
                      title="Delivery Destination"
                    >
                      <Pin background="#166534" borderColor="#14532D" glyphColor="#FFFFFF" />
                    </AdvancedMarker>
                    <DeliveryRouteOverlay
                      origin={{ lat: tracking.driverLat, lng: tracking.driverLng }}
                      destination={{ lat: tracking.destLat, lng: tracking.destLng }}
                      onSummary={(km, mins) => setRouteSummary({ km, mins })}
                    />
                  </>
                )}
              </GoogleMap>
            </APIProvider>
          ) : (
            <div className="h-full flex flex-col items-center justify-center p-8 text-center">
              <p className="font-display text-2xl text-[#1C1917]">Google Maps Key Not Configured</p>
              <p className="text-xs text-[#57534E] mt-2">
                Set VITE_GOOGLE_MAPS_API_KEY in your environment to render the interactive Satna map.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
