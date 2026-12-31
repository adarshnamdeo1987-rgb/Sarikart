import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AdvancedMarker,
  APIProvider,
  Map as GoogleMap,
  Pin,
} from '@vis.gl/react-google-maps';
import { CheckCircle2, MapPin, Navigation, Radio, Send, Truck } from 'lucide-react';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { db, handleFirestoreError, isFirestoreOfflineError, OperationType } from '../lib/firebase';
import { SATNA_STORE_COORDS } from '../data/storeDefaults';
import type { Order, OrderStatus, PublicTracking, StoreSettings } from '../types';

const MAPS_API_KEY = import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '';

const SATNA_CHECKPOINTS: Array<{
  label: string;
  latOffset: number;
  lngOffset: number;
  eta: number;
}> = [
  { label: 'Jaystambh Chowk Boutique Desk, Satna', latOffset: 0, lngOffset: 0, eta: 35 },
  { label: 'Panna Naka Dispatch Crossing, Satna', latOffset: 0.006, lngOffset: -0.005, eta: 24 },
  { label: 'Civil Lines Road Hub, Satna', latOffset: 0.011, lngOffset: 0.008, eta: 14 },
  { label: 'Rewa Road Bypass Transit, Satna', latOffset: 0.014, lngOffset: 0.015, eta: 8 },
  { label: 'Customer Doorstep — Delivered', latOffset: 0.015, lngOffset: 0.018, eta: 0 },
];

const COURIER_STATUS_OPTIONS: OrderStatus[] = [
  'PLACED',
  'PACKED',
  'DISPATCHED',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
  'RETURN_REQUESTED',
  'RETURNED',
];

interface CourierDispatchPanelProps {
  orders: Order[];
  storeSettings: StoreSettings;
  isErpOperator: boolean;
  onNotify: (msg: string) => void;
}

export const CourierDispatchPanel: React.FC<CourierDispatchPanelProps> = ({
  orders,
  storeSettings,
  isErpOperator,
  onNotify,
}) => {
  const [trackingDocs, setTrackingDocs] = useState<Record<string, PublicTracking>>({});
  const [selectedOrderId, setSelectedOrderId] = useState<string>(orders[0]?.id || '');
  const [statusFilter, setStatusFilter] = useState<'ALL' | OrderStatus>('ALL');

  const [courierName, setCourierName] = useState('SARI-KA Satna Express');
  const [orderStatus, setOrderStatus] = useState<OrderStatus>('OUT_FOR_DELIVERY');
  const [locationLabel, setLocationLabel] = useState('Jaystambh Chowk Boutique Desk, Satna');
  const [etaMinutes, setEtaMinutes] = useState('20');
  const [driverLat, setDriverLat] = useState(String(SATNA_STORE_COORDS.lat));
  const [driverLng, setDriverLng] = useState(String(SATNA_STORE_COORDS.lng));
  const [saving, setSaving] = useState(false);
  const [broadcastingGps, setBroadcastingGps] = useState(false);

  const wsRef = useRef<WebSocket | null>(null);
  const watchIdRef = useRef<number | null>(null);

  useEffect(() => {
    if (!isErpOperator) return;
    const unsub = onSnapshot(
      query(collection(db, 'publicTracking'), limit(50)),
      (snap) => {
        const map: Record<string, PublicTracking> = {};
        snap.docs.forEach((d) => {
          map[d.id] = d.data() as PublicTracking;
        });
        setTrackingDocs(map);
      },
      (err) => {
        if (!isFirestoreOfflineError(err)) {
          handleFirestoreError(err, OperationType.LIST, 'publicTracking');
        }
      }
    );
    return unsub;
  }, [isErpOperator]);

  const filteredOrders = useMemo(() => {
    if (statusFilter === 'ALL') return orders;
    return orders.filter((o) => o.orderStatus === statusFilter);
  }, [orders, statusFilter]);

  const selectedOrder = useMemo(
    () => orders.find((o) => o.id === selectedOrderId) || orders[0] || null,
    [orders, selectedOrderId]
  );

  const activeTracking = selectedOrder ? trackingDocs[selectedOrder.trackingCode] : undefined;

  useEffect(() => {
    if (!selectedOrder) return;
    const t = trackingDocs[selectedOrder.trackingCode];
    setCourierName(t?.courierName || selectedOrder.courierName || 'SARI-KA Satna Express');
    setOrderStatus(selectedOrder.orderStatus);
    setLocationLabel(t?.locationLabel || 'SARI-KA Satna Hub, Jaystambh Chowk');
    setEtaMinutes(String(t?.etaMinutes ?? 20));
    setDriverLat(String(t?.driverLat ?? SATNA_STORE_COORDS.lat));
    setDriverLng(String(t?.driverLng ?? SATNA_STORE_COORDS.lng));
  }, [selectedOrder?.id]);

  // Real-time WebSocket broadcaster for customer tracking screens
  useEffect(() => {
    if (!selectedOrder) return;
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${proto}//${window.location.host}/ws`);
    wsRef.current = ws;
    ws.onopen = () => {
      ws.send(
        JSON.stringify({
          type: 'room:join',
          room: `tracking:${selectedOrder.trackingCode}`,
          role: 'courier',
        })
      );
    };
    return () => {
      ws.close();
    };
  }, [selectedOrder?.trackingCode]);

  useEffect(() => {
    return () => {
      if (watchIdRef.current !== null && navigator.geolocation) {
        navigator.geolocation.clearWatch(watchIdRef.current);
      }
    };
  }, []);

  const pushTrackingUpdate = async (opts?: {
    lat?: number;
    lng?: number;
    label?: string;
    eta?: number;
    nextStatus?: OrderStatus;
  }) => {
    if (!selectedOrder) return;
    const lat = opts?.lat ?? (Number(driverLat) || SATNA_STORE_COORDS.lat);
    const lng = opts?.lng ?? (Number(driverLng) || SATNA_STORE_COORDS.lng);
    const label = (opts?.label ?? locationLabel).trim().slice(0, 160) || 'Satna Local Dispatch';
    const eta = Math.max(0, Math.round(opts?.eta ?? (Number(etaMinutes) || 0)));
    const nextStatus = opts?.nextStatus ?? orderStatus;

    setSaving(true);
    try {
      await updateDoc(doc(db, 'orders', selectedOrder.id), {
        orderStatus: nextStatus,
        courierName: courierName.trim().slice(0, 80) || 'SARI-KA Satna Express',
        updatedAt: serverTimestamp(),
      });

      await setDoc(
        doc(db, 'publicTracking', selectedOrder.trackingCode),
        {
          trackingCode: selectedOrder.trackingCode,
          orderNumber: selectedOrder.orderNumber,
          orderStatus: nextStatus,
          deliveryType: selectedOrder.deliveryType,
          courierName: courierName.trim().slice(0, 80) || 'SARI-KA Satna Express',
          locationLabel: label,
          driverLat: lat,
          driverLng: lng,
          destLat: activeTracking?.destLat ?? SATNA_STORE_COORDS.lat + 0.015,
          destLng: activeTracking?.destLng ?? SATNA_STORE_COORDS.lng + 0.018,
          etaMinutes: nextStatus === 'DELIVERED' ? 0 : eta,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );

      if (wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(
          JSON.stringify({
            type: 'location:update',
            room: `tracking:${selectedOrder.trackingCode}`,
            payload: {
              driverLat: lat,
              driverLng: lng,
              locationLabel: label,
              etaMinutes: nextStatus === 'DELIVERED' ? 0 : eta,
              orderStatus: nextStatus,
            },
          })
        );
      }

      onNotify(
        `Broadcasted live courier update for ${selectedOrder.orderNumber} (${nextStatus.replaceAll('_', ' ')}).`
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `publicTracking/${selectedOrder.trackingCode}`);
    } finally {
      setSaving(false);
    }
  };

  const toggleLiveRiderGps = () => {
    if (broadcastingGps) {
      if (watchIdRef.current !== null && navigator.geolocation) {
        navigator.geolocation.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }
      setBroadcastingGps(false);
      return;
    }

    if (!navigator.geolocation || !selectedOrder) {
      onNotify('Geolocation unavailable in this browser.');
      return;
    }

    setBroadcastingGps(true);
    watchIdRef.current = navigator.geolocation.watchPosition(
      (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(6));
        const lng = Number(pos.coords.longitude.toFixed(6));
        setDriverLat(String(lat));
        setDriverLng(String(lng));
        const label = `Rider Live GPS (${lat.toFixed(4)}, ${lng.toFixed(4)})`;
        setLocationLabel(label);
        void pushTrackingUpdate({ lat, lng, label });
      },
      () => {
        setBroadcastingGps(false);
        onNotify('Unable to access device GPS permission.');
      },
      { enableHighAccuracy: true, maximumAge: 5000 }
    );
  };

  const mapLat = Number(driverLat) || SATNA_STORE_COORDS.lat;
  const mapLng = Number(driverLng) || SATNA_STORE_COORDS.lng;

  return (
    <div className="space-y-6">
      <div className="bg-white border border-[#E5E0D8] p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-2xl font-semibold text-[#1C1917]">
            Courier Live Delivery View &amp; Dispatch Updates
          </h2>
          <p className="text-xs text-[#57534E]">
            Update shipment milestones, rider GPS coordinates, and ETA — changes sync live to customer mobile tracking screens.
          </p>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {(['ALL', 'PLACED', 'PACKED', 'DISPATCHED', 'OUT_FOR_DELIVERY', 'DELIVERED'] as const).map(
            (st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`px-2.5 py-1.5 text-[11px] font-medium border whitespace-nowrap ${
                  statusFilter === st
                    ? 'bg-[#8B1E24] text-white border-[#8B1E24]'
                    : 'bg-white text-[#57534E] border-[#E5E0D8]'
                }`}
              >
                {st.replaceAll('_', ' ')}
              </button>
            )
          )}
        </div>
      </div>

      {orders.length === 0 ? (
        <div className="bg-white border border-[#E5E0D8] p-10 text-center text-sm text-[#57534E]">
          No customer orders yet. Place a storefront or POS order to manage live courier dispatches.
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
          {/* Shipment List + Update Form */}
          <div className="lg:col-span-5 space-y-4">
            <div className="bg-white border border-[#E5E0D8] p-4 space-y-2 max-h-56 overflow-y-auto">
              <p className="text-[11px] font-medium text-[#78716C]">
                Active Shipments ({filteredOrders.length})
              </p>
              {filteredOrders.map((ord) => {
                const isSelected = selectedOrder?.id === ord.id;
                const liveTrack = trackingDocs[ord.trackingCode];
                return (
                  <button
                    key={ord.id}
                    type="button"
                    onClick={() => setSelectedOrderId(ord.id)}
                    className={`w-full text-left p-2.5 border transition-colors ${
                      isSelected
                        ? 'border-[#8B1E24] bg-[#FAF8F5]'
                        : 'border-[#E5E0D8] bg-white hover:border-[#1C1917]'
                    }`}
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-mono font-semibold text-[#1C1917]">
                        {ord.orderNumber} · {ord.trackingCode}
                      </span>
                      <span className="font-mono text-[11px] text-[#8B1E24]">
                        {ord.orderStatus.replaceAll('_', ' ')}
                      </span>
                    </div>
                    <p className="text-[11px] text-[#57534E] mt-0.5 truncate">
                      {ord.customerName} · {liveTrack?.locationLabel || ord.courierName || 'Satna Hub'}
                    </p>
                  </button>
                );
              })}
            </div>

            {selectedOrder && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void pushTrackingUpdate();
                }}
                className="bg-white border border-[#E5E0D8] p-5 space-y-3"
              >
                <div className="flex items-center justify-between">
                  <h3 className="font-display text-xl font-semibold text-[#1C1917]">
                    Update {selectedOrder.orderNumber}
                  </h3>
                  <span className="font-mono text-[11px] text-[#78716C]">
                    {selectedOrder.trackingCode}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] text-[#78716C] mb-1">
                      Delivery Status
                    </label>
                    <select
                      value={orderStatus}
                      onChange={(e) => setOrderStatus(e.target.value as OrderStatus)}
                      className="w-full px-2.5 py-2 border border-[#E5E0D8] bg-white text-xs font-mono"
                    >
                      {COURIER_STATUS_OPTIONS.map((st) => (
                        <option key={st} value={st}>
                          {st}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] text-[#78716C] mb-1">
                      ETA (Minutes)
                    </label>
                    <input
                      type="number"
                      min="0"
                      value={etaMinutes}
                      onChange={(e) => setEtaMinutes(e.target.value)}
                      className="w-full px-2.5 py-2 border border-[#E5E0D8] text-xs font-mono"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] text-[#78716C] mb-1">
                    Courier Partner / Rider Name
                  </label>
                  <input
                    type="text"
                    value={courierName}
                    onChange={(e) => setCourierName(e.target.value)}
                    className="w-full px-3 py-2 border border-[#E5E0D8] text-xs"
                  />
                </div>

                <div>
                  <label className="block text-[11px] text-[#78716C] mb-1">
                    Live Hub / Checkpoint Label
                  </label>
                  <input
                    type="text"
                    value={locationLabel}
                    onChange={(e) => setLocationLabel(e.target.value)}
                    className="w-full px-3 py-2 border border-[#E5E0D8] text-xs"
                  />
                </div>

                {/* Quick Satna Hub Route Presets */}
                <div className="space-y-1">
                  <span className="block text-[10px] text-[#78716C]">
                    Quick Satna Route Checkpoints:
                  </span>
                  <div className="flex flex-wrap gap-1">
                    {SATNA_CHECKPOINTS.map((cp) => (
                      <button
                        key={cp.label}
                        type="button"
                        onClick={() => {
                          const lat = SATNA_STORE_COORDS.lat + cp.latOffset;
                          const lng = SATNA_STORE_COORDS.lng + cp.lngOffset;
                          setLocationLabel(cp.label);
                          setDriverLat(lat.toFixed(6));
                          setDriverLng(lng.toFixed(6));
                          setEtaMinutes(String(cp.eta));
                          if (cp.eta === 0) setOrderStatus('DELIVERED');
                          else if (cp.eta < 30) setOrderStatus('OUT_FOR_DELIVERY');
                        }}
                        className="px-2 py-1 border border-[#E5E0D8] bg-[#FAF8F5] text-[10px] text-[#57534E] hover:border-[#8B1E24]"
                      >
                        <MapPin className="w-2.5 h-2.5 inline mr-1 text-[#8B1E24]" />
                        {cp.label.split(',')[0]}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={driverLat}
                    onChange={(e) => setDriverLat(e.target.value)}
                    placeholder="Latitude"
                    className="px-2.5 py-1.5 border border-[#E5E0D8] text-[11px] font-mono"
                  />
                  <input
                    type="text"
                    value={driverLng}
                    onChange={(e) => setDriverLng(e.target.value)}
                    placeholder="Longitude"
                    className="px-2.5 py-1.5 border border-[#E5E0D8] text-[11px] font-mono"
                  />
                </div>

                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="submit"
                    disabled={saving}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 bg-[#8B1E24] text-white text-xs font-medium hover:bg-[#6E161B] disabled:opacity-60"
                  >
                    <Send className="w-3.5 h-3.5" />
                    {saving ? 'Updating...' : 'Push Live Delivery Update'}
                  </button>
                  <button
                    type="button"
                    onClick={toggleLiveRiderGps}
                    className={`inline-flex items-center gap-1.5 px-3 py-2.5 border text-xs font-medium ${
                      broadcastingGps
                        ? 'bg-[#166534] text-white border-[#166534]'
                        : 'bg-white text-[#1C1917] border-[#E5E0D8] hover:border-[#8B1E24]'
                    }`}
                  >
                    <Radio className="w-3.5 h-3.5" />
                    {broadcastingGps ? 'Live GPS On' : 'Stream GPS'}
                  </button>
                </div>

                {orderStatus !== 'DELIVERED' && (
                  <button
                    type="button"
                    onClick={() =>
                      void pushTrackingUpdate({
                        nextStatus: 'DELIVERED',
                        label: 'Delivered to Customer',
                        eta: 0,
                      })
                    }
                    className="w-full py-2 border border-[#166534] bg-[#F0FDF4] text-[#166534] text-xs font-medium flex items-center justify-center gap-1.5"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Mark Order Delivered Now
                  </button>
                )}
              </form>
            )}
          </div>

          {/* Live Google Map */}
          <div className="lg:col-span-7 bg-white border border-[#E5E0D8] min-h-[460px] flex flex-col">
            <div className="px-4 py-3 border-b border-[#E5E0D8] flex items-center justify-between text-xs">
              <div className="flex items-center gap-2 font-medium text-[#1C1917]">
                <Navigation className="w-3.5 h-3.5 text-[#8B1E24]" />
                <span>{locationLabel}</span>
              </div>
              <span className="font-mono text-[#57534E] tabular-nums">
                {mapLat.toFixed(4)}, {mapLng.toFixed(4)}
              </span>
            </div>

            <div className="flex-1 min-h-[410px]">
              {MAPS_API_KEY ? (
                <APIProvider apiKey={MAPS_API_KEY} language="en" region="IN">
                  <GoogleMap
                    mapId="DEMO_MAP_ID"
                    defaultCenter={SATNA_STORE_COORDS}
                    center={{ lat: mapLat, lng: mapLng }}
                    defaultZoom={13}
                    gestureHandling="greedy"
                    internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
                    style={{ width: '100%', height: '100%', minHeight: '410px' }}
                  >
                    <AdvancedMarker
                      position={SATNA_STORE_COORDS}
                      title={storeSettings.storeName}
                    >
                      <Pin background="#8B1E24" borderColor="#5C1216" glyphColor="#FAF8F5" />
                    </AdvancedMarker>
                    <AdvancedMarker
                      position={{ lat: mapLat, lng: mapLng }}
                      title="Active Courier Rider"
                    >
                      <div className="px-2 py-1 bg-[#1C1917] text-white text-[11px] font-mono border border-[#E2B96F] flex items-center gap-1 shadow">
                        <Truck className="w-3 h-3 text-[#E2B96F]" />
                        {selectedOrder?.orderNumber || 'Rider'}
                      </div>
                    </AdvancedMarker>
                  </GoogleMap>
                </APIProvider>
              ) : (
                <div className="h-full flex items-center justify-center p-6 text-xs text-[#57534E]">
                  Set VITE_GOOGLE_MAPS_API_KEY to preview live map coordinates.
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
