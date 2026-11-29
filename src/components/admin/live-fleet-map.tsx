'use client';

import * as React from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  Compass,
  Crosshair,
  ExternalLink,
  FileText,
  Gauge,
  Globe2,
  Layers,
  Lock,
  MapPin,
  Maximize2,
  MessageCircle,
  Navigation,
  Phone,
  ShieldCheck,
  Unlock,
  X,
} from 'lucide-react';
import { useLanguage } from '@/components/providers/language-provider';
import { formatSpeedKmh, getLocalizedLabel } from '@/lib/i18n/formatters';
import {
  KSA_MAP_POIS,
  findNearestKsaPoi,
  type KsaPoiKind,
} from '@/lib/compliance/ksa-map-pois';
import type { LiveFleetUnit } from '@/app/api/v1/admin/live-fleet/route';

const KSA_CENTER: [number, number] = [23.8859, 45.0792];
const KSA_DEFAULT_ZOOM = 6;
const OVERSPEED_KMH = 135;
const MAX_EXTRAPOLATION_SEC = 12;
const STALE_PING_AGE_SEC = 45;
const STALE_WAYPOINT_MAX_AGE_MS = 6_000;
const TRAJECTORY_PREDICTION_SEC = 30;
const EARTH_RADIUS_M = 6_371_000;
const TELEPORT_SNAP_METERS = 5_000;
const MAX_WAYPOINT_QUEUE = 25;
// 1x1 transparent GIF for resilient keyless tile fallback (no broken tile icons)
const TRANSPARENT_TILE_DATA_URI =
  'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

function isValidGpsCoord(
  lat: number | null | undefined,
  lng: number | null | undefined
): boolean {
  if (typeof lat !== 'number' || typeof lng !== 'number') return false;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return false;
  // Reject (0, 0) Null Island corrupt GPS fixes
  if (Math.abs(lat) < 0.0001 && Math.abs(lng) < 0.0001) return false;
  return true;
}

function isValidHeading(heading: number | null | undefined): heading is number {
  return typeof heading === 'number' && Number.isFinite(heading) && heading >= 0;
}

export type MapStyleMode = 'hybrid' | 'satellite' | 'street' | 'dark';

interface QueuedWaypoint {
  lat: number;
  lng: number;
  heading: number | null;
  speedMps: number;
  recordedAtMs: number;
}

interface VehicleKinematicState {
  currentLat: number;
  currentLng: number;
  currentHeading: number;
  targetLat: number;
  targetLng: number;
  targetHeading: number;
  velocityMps: number;
  waypointsQueue: QueuedWaypoint[];
  lastQueuedRecordedAtMs: number;
  lastPingTs: number;
  lastPingAgeSeconds: number | null;
  isMoving: boolean;
  isOverspeed: boolean;
  ringColor: string;
  // Cached child DOM references — created ONCE per marker, never recreated via setIcon()
  rotatorEl: HTMLElement | null;
  ringEl: HTMLElement | null;
  pillEl: HTMLElement | null;
  dotEl: HTMLElement | null;
  plateEl: HTMLElement | null;
  speedEl: HTMLElement | null;
}

function haversineMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return EARTH_RADIUS_M * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function bearingBetweenDeg(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const toDeg = (r: number) => (r * 180) / Math.PI;
  const phi1 = toRad(lat1);
  const phi2 = toRad(lat2);
  const deltaLambda = toRad(lng2 - lng1);
  const y = Math.sin(deltaLambda) * Math.cos(phi2);
  const x =
    Math.cos(phi1) * Math.sin(phi2) -
    Math.sin(phi1) * Math.cos(phi2) * Math.cos(deltaLambda);
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

function projectPoint(
  latDeg: number,
  lngDeg: number,
  bearingDeg: number,
  distanceMeters: number
): [number, number] {
  if (!Number.isFinite(distanceMeters) || distanceMeters <= 0) {
    return [latDeg, lngDeg];
  }
  const toRad = (d: number) => (d * Math.PI) / 180;
  const toDeg = (r: number) => (r * 180) / Math.PI;
  const delta = distanceMeters / EARTH_RADIUS_M;
  const theta = toRad(bearingDeg);
  const phi1 = toRad(latDeg);
  const lambda1 = toRad(lngDeg);

  const sinPhi2 =
    Math.sin(phi1) * Math.cos(delta) +
    Math.cos(phi1) * Math.sin(delta) * Math.cos(theta);
  const phi2 = Math.asin(Math.max(-1, Math.min(1, sinPhi2)));
  const y = Math.sin(theta) * Math.sin(delta) * Math.cos(phi1);
  const x = Math.cos(delta) - Math.sin(phi1) * Math.sin(phi2);
  const lambda2 = lambda1 + Math.atan2(y, x);
  return [toDeg(phi2), ((toDeg(lambda2) + 540) % 360) - 180];
}

function shortestAngleDelta(fromDeg: number, toDeg: number): number {
  return ((toDeg - fromDeg + 540) % 360) - 180;
}

function headingToCardinal(deg: number | null): string {
  if (!isValidHeading(deg)) return '—';
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const idx = Math.round((((deg % 360) + 360) % 360) / 45) % 8;
  return `${Math.round(deg)}° ${dirs[idx]}`;
}

function formatPingAge(
  sinceIso: string | null,
  serverNowMs: number,
  locale: string
): string {
  if (!sinceIso) {
    if (locale === 'ar-SA') return 'لا توجد إشارة';
    if (locale === 'ur-PK') return 'کوئی سگنل نہیں';
    return 'No signal';
  }
  const ms = Date.parse(sinceIso);
  if (Number.isNaN(ms)) return '—';
  const sec = Math.max(0, Math.floor((serverNowMs - ms) / 1000));
  if (sec < 60) {
    if (locale === 'ar-SA') return `منذ ${sec} ث`;
    if (locale === 'ur-PK') return `${sec} سیکنڈ پہلے`;
    return `${sec}s ago`;
  }
  const mins = Math.floor(sec / 60);
  if (mins < 60) {
    if (locale === 'ar-SA') return `منذ ${mins} د`;
    if (locale === 'ur-PK') return `${mins} منٹ پہلے`;
    return `${mins}m ago`;
  }
  const hrs = Math.floor(mins / 60);
  if (locale === 'ar-SA') return `منذ ${hrs} س`;
  if (locale === 'ur-PK') return `${hrs} گھنٹے پہلے`;
  return `${hrs}h ago`;
}

function isUnitOverspeed(unit: LiveFleetUnit): boolean {
  return (
    unit.trackingStatus === 'MOVING' &&
    unit.lastSpeedKmh !== null &&
    unit.lastSpeedKmh >= OVERSPEED_KMH
  );
}

function resolveStatusVisual(unit: LiveFleetUnit): {
  ringColor: string;
  dotColor: string;
  pulse: boolean;
  labelEn: string;
  labelAr: string;
  labelUr: string;
} {
  if (isUnitOverspeed(unit)) {
    return {
      ringColor: '#EF4444',
      dotColor: '#EF4444',
      pulse: true,
      labelEn: 'OVERSPEED',
      labelAr: 'تجاوز السرعة',
      labelUr: 'تیز رفتاری',
    };
  }
  if (unit.telemetryStatus === 'LOCATION_OFF') {
    return {
      ringColor: '#DC2626',
      dotColor: '#DC2626',
      pulse: false,
      labelEn: 'LOCATION OFF',
      labelAr: 'الموقع مغلق',
      labelUr: 'لوکیشن بند',
    };
  }
  if (unit.telemetryStatus === 'OFFLINE' || unit.trackingStatus === 'OFFLINE') {
    return {
      ringColor: '#64748B',
      dotColor: '#94A3B8',
      pulse: false,
      labelEn: 'OFFLINE',
      labelAr: 'غير متصل',
      labelUr: 'آف لائن',
    };
  }
  if (unit.telemetryStatus === 'SIGNAL_DELAYED' || unit.trackingStatus === 'IDLE') {
    return {
      ringColor: '#F59E0B',
      dotColor: '#F59E0B',
      pulse: false,
      labelEn: unit.telemetryStatus === 'SIGNAL_DELAYED' ? 'DELAYED' : 'IDLE',
      labelAr: unit.telemetryStatus === 'SIGNAL_DELAYED' ? 'تأخر الإشارة' : 'متوقف',
      labelUr: unit.telemetryStatus === 'SIGNAL_DELAYED' ? 'تاخیر' : 'رکا ہوا',
    };
  }
  return {
    ringColor: '#10B981',
    dotColor: '#10B981',
    pulse: false,
    labelEn: 'MOVING',
    labelAr: 'متحرك',
    labelUr: 'رواں دواں',
  };
}

function buildRingShadow(
  ringColor: string,
  pulse: boolean,
  selected: boolean
): string {
  if (pulse) {
    return '0 0 0 6px rgba(239,68,68,0.45), 0 4px 14px rgba(15,23,42,0.6)';
  }
  if (selected) {
    return '0 0 0 4px rgba(244,124,32,0.65), 0 4px 14px rgba(15,23,42,0.6)';
  }
  return `0 0 0 3px ${ringColor}55, 0 4px 12px rgba(15,23,42,0.5)`;
}

function buildStariaMarkerHtml(
  unit: LiveFleetUnit,
  headingDeg: number,
  selected: boolean
): string {
  const vis = resolveStatusVisual(unit);
  const plate = unit.vehicle?.plateNumberEn || 'STARIA';
  const speedNum =
    unit.lastSpeedKmh !== null && Number.isFinite(unit.lastSpeedKmh)
      ? Math.round(unit.lastSpeedKmh)
      : 0;
  const ringShadow = buildRingShadow(vis.ringColor, vis.pulse, selected);
  const pulseClass = vis.pulse ? 'ft-overspeed-ring' : '';
  const bodyFill =
    unit.vehicle?.vehicleColor?.toLowerCase().includes('grey') ||
    unit.vehicle?.vehicleColor?.toLowerCase().includes('silver')
      ? '#CBD5E1'
      : '#1E293B';

  return `
    <div style="position:relative;display:flex;flex-direction:column;align-items:center;pointer-events:auto;">
      <div class="ft-staria-ring ${pulseClass}" style="width:44px;height:44px;border-radius:9999px;background:rgba(15,23,42,0.82);border:2.5px solid ${vis.ringColor};box-shadow:${ringShadow};display:flex;align-items:center;justify-content:center;backdrop-filter:blur(4px);">
        <div class="ft-staria-rotator" style="width:24px;height:36px;transform:rotate(${headingDeg}deg);will-change:transform;display:flex;align-items:center;justify-content:center;">
          <svg viewBox="0 0 32 52" width="22" height="34" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
            <rect x="4" y="3" width="24" height="46" rx="8" fill="${bodyFill}" stroke="#FFFFFF" stroke-width="1.8"/>
            <rect x="7" y="4.5" width="18" height="2.2" rx="1" fill="#FDE047"/>
            <path d="M7.5 11.5 Q16 8.5 24.5 11.5 L23 18.5 Q16 16.8 9 18.5 Z" fill="#38BDF8" fill-opacity="0.88"/>
            <rect x="9" y="20.5" width="14" height="19" rx="3" fill="#0F172A" fill-opacity="0.32"/>
            <rect x="1.5" y="13.5" width="2.8" height="5" rx="1" fill="#E2E8F0"/>
            <rect x="27.7" y="13.5" width="2.8" height="5" rx="1" fill="#E2E8F0"/>
            <rect x="8.5" y="41.5" width="15" height="4" rx="1.5" fill="#38BDF8" fill-opacity="0.6"/>
            <rect x="6" y="46.5" width="4.5" height="2" rx="0.8" fill="#EF4444"/>
            <rect x="21.5" y="46.5" width="4.5" height="2" rx="0.8" fill="#EF4444"/>
          </svg>
        </div>
      </div>
      <div class="ft-staria-pill" style="margin-top:3px;display:inline-flex;align-items:center;gap:5px;padding:2px 7px;border-radius:9999px;background:rgba(15,23,42,0.92);border:1.2px solid ${vis.ringColor};color:#FFFFFF;font-family:system-ui,-apple-system,sans-serif;font-size:10px;font-weight:800;white-space:nowrap;box-shadow:0 2px 8px rgba(0,0,0,0.45);direction:ltr;">
        <span class="ft-staria-dot" style="width:6px;height:6px;border-radius:9999px;background:${vis.dotColor};display:inline-block;"></span>
        <span class="ft-staria-plate">${plate}</span>
        <span class="ft-staria-speed" style="color:#CBD5E1;font-weight:700;">${speedNum} km/h</span>
      </div>
    </div>
  `;
}

function createStariaDivIcon(
  unit: LiveFleetUnit,
  headingDeg: number,
  selected: boolean
): L.DivIcon {
  return L.divIcon({
    className: 'ft-kashaf-staria-marker',
    html: buildStariaMarkerHtml(unit, headingDeg, selected),
    iconSize: [110, 68],
    iconAnchor: [55, 22],
  });
}

function cacheMarkerDomRefs(marker: L.Marker, kin: VehicleKinematicState): void {
  const el = marker.getElement();
  if (!el) return;
  kin.rotatorEl = el.querySelector<HTMLElement>('.ft-staria-rotator');
  kin.ringEl = el.querySelector<HTMLElement>('.ft-staria-ring');
  kin.pillEl = el.querySelector<HTMLElement>('.ft-staria-pill');
  kin.dotEl = el.querySelector<HTMLElement>('.ft-staria-dot');
  kin.plateEl = el.querySelector<HTMLElement>('.ft-staria-plate');
  kin.speedEl = el.querySelector<HTMLElement>('.ft-staria-speed');
}

function updateMarkerDomInPlace(
  marker: L.Marker,
  kin: VehicleKinematicState,
  unit: LiveFleetUnit,
  selected: boolean
): void {
  if (!kin.rotatorEl || !kin.ringEl || !kin.speedEl) {
    cacheMarkerDomRefs(marker, kin);
  }
  const vis = resolveStatusVisual(unit);
  const plate = unit.vehicle?.plateNumberEn || 'STARIA';
  const speedNum =
    unit.lastSpeedKmh !== null && Number.isFinite(unit.lastSpeedKmh)
      ? Math.round(unit.lastSpeedKmh)
      : 0;

  if (kin.plateEl && kin.plateEl.textContent !== plate) {
    kin.plateEl.textContent = plate;
  }
  const speedText = `${speedNum} km/h`;
  if (kin.speedEl && kin.speedEl.textContent !== speedText) {
    kin.speedEl.textContent = speedText;
  }
  if (kin.dotEl) {
    kin.dotEl.style.background = vis.dotColor;
  }
  if (kin.pillEl) {
    kin.pillEl.style.borderColor = vis.ringColor;
  }
  if (kin.ringEl) {
    kin.ringEl.style.borderColor = vis.ringColor;
    kin.ringEl.style.boxShadow = buildRingShadow(vis.ringColor, vis.pulse, selected);
    kin.ringEl.classList.toggle('ft-overspeed-ring', vis.pulse);
  }
}

function createPoiIcon(kind: KsaPoiKind): L.DivIcon {
  const palette: Record<KsaPoiKind, { bg: string; label: string }> = {
    HUB: { bg: '#162657', label: 'H' },
    CHECKPOINT: { bg: '#D97706', label: 'C' },
    MIQAT: { bg: '#006C35', label: 'M' },
    BORDER: { bg: '#7C3AED', label: 'B' },
  };
  const cfg = palette[kind];
  return L.divIcon({
    className: 'ft-ksa-poi-marker',
    html: `<div style="width:20px;height:20px;border-radius:6px;background:${cfg.bg};border:2px solid #FFFFFF;color:#FFFFFF;font-size:10px;font-weight:900;display:flex;align-items:center;justify-content:center;box-shadow:0 2px 6px rgba(0,0,0,0.45);">${cfg.label}</div>`,
    iconSize: [20, 20],
    iconAnchor: [10, 10],
  });
}

function hasValidCoords(unit: LiveFleetUnit): unit is LiveFleetUnit & {
  lastLat: number;
  lastLng: number;
} {
  return isValidGpsCoord(unit.lastLat, unit.lastLng);
}

function formatWhatsAppUrl(mobile: string): string {
  const digits = mobile.replace(/\D/g, '');
  const normalized = digits.startsWith('05')
    ? `966${digits.slice(1)}`
    : digits.startsWith('5') && digits.length === 9
      ? `966${digits}`
      : digits;
  return `https://wa.me/${normalized}`;
}

export interface LiveFleetMapProps {
  fleet: LiveFleetUnit[];
  serverNowMs: number;
  selectedDriverId: string | null;
  onSelectDriver: (driverId: string | null) => void;
}

export default function LiveFleetMap({
  fleet,
  serverNowMs,
  selectedDriverId,
  onSelectDriver,
}: LiveFleetMapProps) {
  const { locale, isRtl } = useLanguage();
  const mapContainerRef = React.useRef<HTMLDivElement | null>(null);
  const mapRef = React.useRef<L.Map | null>(null);
  const baseTileLayerRef = React.useRef<L.TileLayer | null>(null);
  const labelOverlayLayerRef = React.useRef<L.TileLayer | null>(null);
  const markersLayerRef = React.useRef<L.LayerGroup | null>(null);
  const poiLayerRef = React.useRef<L.LayerGroup | null>(null);
  const markersByDriverRef = React.useRef<Map<string, L.Marker>>(new Map());
  const trajectoryByDriverRef = React.useRef<Map<string, L.Polyline>>(new Map());
  const kinematicsRef = React.useRef<Map<string, VehicleKinematicState>>(new Map());
  const trailLayerRef = React.useRef<L.Polyline | null>(null);
  const followLockedRef = React.useRef(false);
  const selectedDriverIdRef = React.useRef<string | null>(selectedDriverId);
  const onSelectDriverRef = React.useRef(onSelectDriver);
  const fleetByIdRef = React.useRef<Map<string, LiveFleetUnit>>(new Map());

  const [mapStyle, setMapStyle] = React.useState<MapStyleMode>('hybrid');
  const [showKsaPois, setShowKsaPois] = React.useState(false);
  const [followLocked, setFollowLocked] = React.useState(false);

  React.useEffect(() => {
    onSelectDriverRef.current = onSelectDriver;
  }, [onSelectDriver]);

  React.useEffect(() => {
    selectedDriverIdRef.current = selectedDriverId;
    if (!selectedDriverId) {
      setFollowLocked(false);
      followLockedRef.current = false;
    }
  }, [selectedDriverId]);

  React.useEffect(() => {
    followLockedRef.current = followLocked;
  }, [followLocked]);

  // 1. Initialize Leaflet canvas once
  React.useEffect(() => {
    if (!mapContainerRef.current || mapRef.current) return;

    const map = L.map(mapContainerRef.current, {
      center: KSA_CENTER,
      zoom: KSA_DEFAULT_ZOOM,
      minZoom: 5,
      maxZoom: 19,
      zoomControl: false,
    });

    L.control.zoom({ position: 'bottomright' }).addTo(map);

    markersLayerRef.current = L.layerGroup().addTo(map);
    poiLayerRef.current = L.layerGroup();

    // Release camera lock cleanly if admin manually drags the map
    map.on('dragstart', () => {
      if (followLockedRef.current) {
        followLockedRef.current = false;
        setFollowLocked(false);
      }
    });

    mapRef.current = map;

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined' && mapContainerRef.current) {
      resizeObserver = new ResizeObserver(() => {
        map.invalidateSize({ animate: false });
      });
      resizeObserver.observe(mapContainerRef.current);
    }

    const markersByDriver = markersByDriverRef.current;
    const trajectoryByDriver = trajectoryByDriverRef.current;
    const kinematics = kinematicsRef.current;

    return () => {
      resizeObserver?.disconnect();
      markersByDriver.clear();
      trajectoryByDriver.clear();
      kinematics.clear();
      map.remove();
      mapRef.current = null;
      baseTileLayerRef.current = null;
      labelOverlayLayerRef.current = null;
      markersLayerRef.current = null;
      poiLayerRef.current = null;
      trailLayerRef.current = null;
    };
  }, []);

  // 2. Switch high-res tile layers smoothly when mapStyle changes
  React.useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (baseTileLayerRef.current) {
      map.removeLayer(baseTileLayerRef.current);
      baseTileLayerRef.current = null;
    }
    if (labelOverlayLayerRef.current) {
      map.removeLayer(labelOverlayLayerRef.current);
      labelOverlayLayerRef.current = null;
    }

    if (mapStyle === 'satellite' || mapStyle === 'hybrid') {
      baseTileLayerRef.current = L.tileLayer(
        'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
        {
          attribution: 'Tiles &copy; Esri &mdash; World Imagery',
          maxZoom: 19,
          errorTileUrl: TRANSPARENT_TILE_DATA_URI,
        }
      ).addTo(map);

      if (mapStyle === 'hybrid') {
        labelOverlayLayerRef.current = L.tileLayer(
          'https://{s}.basemaps.cartocdn.com/rastertiles/voyager_only_labels/{z}/{x}/{y}{r}.png',
          {
            attribution: '&copy; CARTO',
            subdomains: 'abcd',
            maxZoom: 19,
            opacity: 0.92,
            errorTileUrl: TRANSPARENT_TILE_DATA_URI,
          }
        ).addTo(map);
      }
    } else if (mapStyle === 'dark') {
      baseTileLayerRef.current = L.tileLayer(
        'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png',
        {
          attribution: '&copy; OpenStreetMap &copy; CARTO',
          subdomains: 'abcd',
          maxZoom: 19,
          errorTileUrl: TRANSPARENT_TILE_DATA_URI,
        }
      ).addTo(map);
    } else {
      baseTileLayerRef.current = L.tileLayer(
        'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
        {
          attribution: '&copy; OpenStreetMap contributors',
          maxZoom: 19,
          errorTileUrl: TRANSPARENT_TILE_DATA_URI,
        }
      ).addTo(map);
    }
  }, [mapStyle]);

  // 3. Toggleable KSA Checkpoints & Hubs overlay layer
  React.useEffect(() => {
    const map = mapRef.current;
    const poiLayer = poiLayerRef.current;
    if (!map || !poiLayer) return;

    poiLayer.clearLayers();
    if (!showKsaPois) {
      if (map.hasLayer(poiLayer)) {
        map.removeLayer(poiLayer);
      }
      return;
    }

    for (const poi of KSA_MAP_POIS) {
      const poiLabel =
        locale === 'ar-SA'
          ? poi.nameAr
          : locale === 'ur-PK'
            ? poi.nameUr
            : poi.nameEn;
      const m = L.marker([poi.lat, poi.lng], {
        icon: createPoiIcon(poi.kind),
        interactive: true,
      });
      m.bindTooltip(
        `<div style="font-weight:800;font-size:11px;">${poiLabel}</div><div style="font-size:10px;opacity:0.8;">${poi.kind} • ${poi.region}</div>`,
        { direction: 'top', offset: [0, -8] }
      );
      m.addTo(poiLayer);
    }
    if (!map.hasLayer(poiLayer)) {
      poiLayer.addTo(map);
    }
  }, [showKsaPois, locale]);

  // Helper to draw selected driver's breadcrumb trail
  const drawTrailForUnit = React.useCallback((unit: LiveFleetUnit | null) => {
    const map = mapRef.current;
    if (!map) return;

    if (trailLayerRef.current) {
      trailLayerRef.current.remove();
      trailLayerRef.current = null;
    }

    if (!unit) return;
    const validTrail = unit.recentTrail.filter((pt) =>
      isValidGpsCoord(pt.latitude, pt.longitude)
    );

    if (validTrail.length >= 2) {
      const latLngs: [number, number][] = validTrail.map((pt) => [
        pt.latitude,
        pt.longitude,
      ]);
      const vis = resolveStatusVisual(unit);
      trailLayerRef.current = L.polyline(latLngs, {
        color: vis.ringColor,
        weight: 4,
        opacity: 0.9,
        lineJoin: 'round',
      }).addTo(map);
    }
  }, []);

  // 4. Ingest incoming telemetry into persistent waypoint queues — NEVER recreate L.DivIcon!
  React.useEffect(() => {
    const layer = markersLayerRef.current;
    const map = mapRef.current;
    if (!layer || !map) return;

    const markersByDriver = markersByDriverRef.current;
    const trajectoryByDriver = trajectoryByDriverRef.current;
    const kinematics = kinematicsRef.current;
    const fleetById = fleetByIdRef.current;
    fleetById.clear();

    const activeIds = new Set<string>();
    const nowClientMs = performance.now();

    for (const unit of fleet) {
      fleetById.set(unit.driverId, unit);
      if (!hasValidCoords(unit)) continue;
      activeIds.add(unit.driverId);

      const vis = resolveStatusVisual(unit);
      const speedKmh =
        unit.lastSpeedKmh !== null && Number.isFinite(unit.lastSpeedKmh)
          ? Math.max(0, unit.lastSpeedKmh)
          : 0;
      const velocityMps = speedKmh / 3.6;
      const pingAgeSec =
        typeof unit.lastPingAgeSeconds === 'number' &&
        Number.isFinite(unit.lastPingAgeSeconds)
          ? unit.lastPingAgeSeconds
          : null;
      const isStalePing = pingAgeSec !== null && pingAgeSec > STALE_PING_AGE_SEC;
      // Strictly disable motion/extrapolation when parked (<= 3 km/h) or stale (> 45s) or offline
      const isMoving =
        unit.trackingStatus === 'MOVING' &&
        unit.telemetryStatus === 'ONLINE' &&
        !isStalePing &&
        speedKmh > 3;
      const overspeed = isUnitOverspeed(unit);
      const latestRecordedAtMs = unit.lastLocationAt
        ? Date.parse(unit.lastLocationAt)
        : unit.lastSeenAt
          ? Date.parse(unit.lastSeenAt)
          : Date.now();
      const safeLatestTs = Number.isNaN(latestRecordedAtMs)
        ? Date.now()
        : latestRecordedAtMs;

      const existingKinHeading = kinematics.get(unit.driverId)?.targetHeading;
      const initialHeading = isValidHeading(unit.lastHeading)
        ? unit.lastHeading
        : isValidHeading(existingKinHeading)
          ? existingKinHeading
          : 0;

      let kin = kinematics.get(unit.driverId);

      if (!kin) {
        // First time seeing this vehicle — initialize smoothly at latest position
        kin = {
          currentLat: unit.lastLat,
          currentLng: unit.lastLng,
          currentHeading: initialHeading,
          targetLat: unit.lastLat,
          targetLng: unit.lastLng,
          targetHeading: initialHeading,
          velocityMps,
          waypointsQueue: [],
          lastQueuedRecordedAtMs: safeLatestTs,
          lastPingTs: nowClientMs,
          lastPingAgeSeconds: pingAgeSec,
          isMoving,
          isOverspeed: overspeed,
          ringColor: vis.ringColor,
          rotatorEl: null,
          ringEl: null,
          pillEl: null,
          dotEl: null,
          plateEl: null,
          speedEl: null,
        };
        kinematics.set(unit.driverId, kin);
      } else {
        const distFromCurrent = haversineMeters(
          kin.currentLat,
          kin.currentLng,
          unit.lastLat,
          unit.lastLng
        );

        if (!isMoving) {
          // Parked or stale/offline: anchor cleanly to exact last reported coordinate with zero drift
          kin.currentLat = unit.lastLat;
          kin.currentLng = unit.lastLng;
          kin.targetLat = unit.lastLat;
          kin.targetLng = unit.lastLng;
          kin.waypointsQueue = [];
          kin.lastQueuedRecordedAtMs = Math.max(
            kin.lastQueuedRecordedAtMs,
            safeLatestTs
          );
          if (isValidHeading(unit.lastHeading)) {
            kin.targetHeading = unit.lastHeading;
          }
        } else if (distFromCurrent > TELEPORT_SNAP_METERS) {
          // Huge jump (e.g., returned online in another city): snap cleanly without flying across map
          kin.currentLat = unit.lastLat;
          kin.currentLng = unit.lastLng;
          kin.targetLat = unit.lastLat;
          kin.targetLng = unit.lastLng;
          kin.currentHeading = initialHeading;
          kin.targetHeading = initialHeading;
          kin.waypointsQueue = [];
          kin.lastQueuedRecordedAtMs = safeLatestTs;
          kin.lastPingTs = nowClientMs;
        } else {
          // Enqueue only valid, fresh trail breadcrumbs so exact road curves replay seamlessly
          let pushedAny = false;
          for (const pt of unit.recentTrail) {
            if (!isValidGpsCoord(pt.latitude, pt.longitude)) {
              continue;
            }
            const ptTs = Date.parse(pt.recordedAt);
            if (!Number.isNaN(ptTs) && ptTs > kin.lastQueuedRecordedAtMs) {
              const prevRef =
                kin.waypointsQueue.length > 0
                  ? kin.waypointsQueue[kin.waypointsQueue.length - 1]
                  : { lat: kin.currentLat, lng: kin.currentLng };
              const segDist = haversineMeters(
                prevRef.lat,
                prevRef.lng,
                pt.latitude,
                pt.longitude
              );
              if (segDist >= 2) {
                kin.waypointsQueue.push({
                  lat: pt.latitude,
                  lng: pt.longitude,
                  heading: isValidHeading(pt.heading) ? pt.heading : null,
                  speedMps:
                    pt.speedKmh !== null && Number.isFinite(pt.speedKmh)
                      ? Math.max(0, pt.speedKmh / 3.6)
                      : velocityMps,
                  recordedAtMs: ptTs,
                });
                pushedAny = true;
              }
              kin.lastQueuedRecordedAtMs = ptTs;
            }
          }

          // Ensure latest ping itself is queued if distinct from last queued point
          const lastQueued =
            kin.waypointsQueue.length > 0
              ? kin.waypointsQueue[kin.waypointsQueue.length - 1]
              : { lat: kin.targetLat, lng: kin.targetLng };
          const tailDist = haversineMeters(
            lastQueued.lat,
            lastQueued.lng,
            unit.lastLat,
            unit.lastLng
          );
          if (
            tailDist >= 2 &&
            (safeLatestTs >= kin.lastQueuedRecordedAtMs || !pushedAny)
          ) {
            kin.waypointsQueue.push({
              lat: unit.lastLat,
              lng: unit.lastLng,
              heading: isValidHeading(unit.lastHeading) ? unit.lastHeading : null,
              speedMps: velocityMps,
              recordedAtMs: safeLatestTs,
            });
            kin.lastQueuedRecordedAtMs = Math.max(
              kin.lastQueuedRecordedAtMs,
              safeLatestTs
            );
            pushedAny = true;
          }

          if (kin.waypointsQueue.length > MAX_WAYPOINT_QUEUE) {
            kin.waypointsQueue.splice(
              0,
              kin.waypointsQueue.length - MAX_WAYPOINT_QUEUE
            );
          }

          if (pushedAny) {
            kin.lastPingTs = nowClientMs;
          }
          kin.targetLat = unit.lastLat;
          kin.targetLng = unit.lastLng;
          if (isValidHeading(unit.lastHeading)) {
            kin.targetHeading = unit.lastHeading;
          }
        }

        kin.velocityMps = velocityMps;
        kin.lastPingAgeSeconds = pingAgeSec;
        kin.isMoving = isMoving;
        kin.isOverspeed = overspeed;
        kin.ringColor = vis.ringColor;
      }

      const isSelected = selectedDriverId === unit.driverId;
      const existing = markersByDriver.get(unit.driverId);

      if (existing) {
        // NEVER call setIcon() — mutate cached child DOM nodes in place!
        updateMarkerDomInPlace(existing, kin, unit, isSelected);
        existing.setZIndexOffset(isSelected ? 1000 : overspeed ? 500 : 100);
      } else {
        // Create L.Marker & L.DivIcon ONCE per driverId
        const marker = L.marker([kin.currentLat, kin.currentLng], {
          icon: createStariaDivIcon(unit, kin.currentHeading, isSelected),
          zIndexOffset: isSelected ? 1000 : overspeed ? 500 : 100,
        });
        marker.on('click', () => {
          onSelectDriverRef.current(unit.driverId);
          const latestUnit = fleetByIdRef.current.get(unit.driverId) ?? unit;
          drawTrailForUnit(latestUnit);
        });
        marker.addTo(layer);
        cacheMarkerDomRefs(marker, kin);
        markersByDriver.set(unit.driverId, marker);
      }
    }

    // Remove markers for drivers no longer in filtered fleet or without coords
    for (const [driverId, marker] of Array.from(markersByDriver.entries())) {
      if (!activeIds.has(driverId)) {
        layer.removeLayer(marker);
        markersByDriver.delete(driverId);
        kinematics.delete(driverId);
        const traj = trajectoryByDriver.get(driverId);
        if (traj) {
          traj.remove();
          trajectoryByDriver.delete(driverId);
        }
      }
    }

    const selectedUnit = selectedDriverId
      ? fleet.find((u) => u.driverId === selectedDriverId) ?? null
      : null;
    drawTrailForUnit(selectedUnit);
  }, [fleet, selectedDriverId, drawTrailForUnit]);

  // 5. Single Continuous 60fps requestAnimationFrame Waypoint + Velocity Extrapolation Loop
  React.useEffect(() => {
    let rafId = 0;
    let lastFrameMs = performance.now();

    const pruneStaleBacklogAfterSleep = () => {
      const nowWallMs = Date.now();
      const nowPerfMs = performance.now();
      for (const kin of Array.from(kinematicsRef.current.values())) {
        const hadStale = kin.waypointsQueue.some(
          (wp) => nowWallMs - wp.recordedAtMs > STALE_WAYPOINT_MAX_AGE_MS
        );
        if (hadStale) {
          kin.waypointsQueue = kin.waypointsQueue.filter(
            (wp) => nowWallMs - wp.recordedAtMs <= STALE_WAYPOINT_MAX_AGE_MS
          );
          if (kin.waypointsQueue.length === 0) {
            kin.currentLat = kin.targetLat;
            kin.currentLng = kin.targetLng;
          }
          kin.lastPingTs = nowPerfMs;
        }
      }
      lastFrameMs = nowPerfMs;
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        pruneStaleBacklogAfterSleep();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    const tick = (nowMs: number) => {
      const rawDtSec = (nowMs - lastFrameMs) / 1000;
      if (rawDtSec > 6) {
        pruneStaleBacklogAfterSleep();
      }
      const dt = Math.min(0.1, Math.max(0.001, rawDtSec));
      lastFrameMs = nowMs;

      const map = mapRef.current;
      const markersByDriver = markersByDriverRef.current;
      const trajectoryByDriver = trajectoryByDriverRef.current;
      const kinematics = kinematicsRef.current;

      if (map) {
        const rotAlpha = 1 - Math.exp(-dt * 7.5);

        for (const [driverId, kin] of Array.from(kinematics.entries())) {
          const marker = markersByDriver.get(driverId);
          if (!marker) continue;

          const stalePing =
            kin.lastPingAgeSeconds !== null &&
            kin.lastPingAgeSeconds > STALE_PING_AGE_SEC;

          if (kin.waypointsQueue.length > 0 && kin.isMoving && !stalePing) {
            // Mode A: Glide continuously along queued waypoints at actual velocity (+ gentle catch-up boost)
            const backlogBoost =
              1 + Math.min(1.6, (kin.waypointsQueue.length - 1) * 0.25);
            let remainingStepM =
              Math.max(kin.velocityMps, kin.waypointsQueue[0].speedMps, 4.0) *
              backlogBoost *
              dt;

            while (kin.waypointsQueue.length > 0 && remainingStepM > 0) {
              const wp = kin.waypointsQueue[0];
              const distM = haversineMeters(
                kin.currentLat,
                kin.currentLng,
                wp.lat,
                wp.lng
              );

              if (distM > 2.5) {
                kin.targetHeading = bearingBetweenDeg(
                  kin.currentLat,
                  kin.currentLng,
                  wp.lat,
                  wp.lng
                );
              } else if (isValidHeading(wp.heading)) {
                kin.targetHeading = wp.heading;
              }

              if (remainingStepM >= distM) {
                kin.currentLat = wp.lat;
                kin.currentLng = wp.lng;
                remainingStepM -= distM;
                kin.waypointsQueue.shift();
              } else {
                const segBearing =
                  distM > 0.5
                    ? bearingBetweenDeg(kin.currentLat, kin.currentLng, wp.lat, wp.lng)
                    : kin.currentHeading;
                const [nextLat, nextLng] = projectPoint(
                  kin.currentLat,
                  kin.currentLng,
                  segBearing,
                  remainingStepM
                );
                kin.currentLat = nextLat;
                kin.currentLng = nextLng;
                remainingStepM = 0;
              }
            }
          } else if (kin.isMoving && !stalePing && kin.velocityMps > 3 / 3.6) {
            // Mode B: Caught up to latest ping — seamlessly extrapolate forward along currentHeading
            // for up to 12 seconds so the vehicle NEVER freezes between GPS updates!
            const elapsedSec = (nowMs - kin.lastPingTs) / 1000;
            if (elapsedSec >= 0 && elapsedSec <= MAX_EXTRAPOLATION_SEC) {
              // Gentle ease-down only in final 2 seconds (10s..12s) if signal hasn't arrived yet
              const taper =
                elapsedSec > MAX_EXTRAPOLATION_SEC - 2
                  ? Math.max(0, (MAX_EXTRAPOLATION_SEC - elapsedSec) / 2)
                  : 1;
              const stepM = kin.velocityMps * taper * dt;
              if (stepM > 0.01) {
                const [extLat, extLng] = projectPoint(
                  kin.currentLat,
                  kin.currentLng,
                  kin.currentHeading,
                  stepM
                );
                kin.currentLat = extLat;
                kin.currentLng = extLng;
              }
            }
          }

          // Shortest-angle smooth heading interpolation (no 360-degree flips)
          const angleDelta = shortestAngleDelta(
            kin.currentHeading,
            kin.targetHeading
          );
          kin.currentHeading =
            (kin.currentHeading + angleDelta * rotAlpha + 360) % 360;

          // Direct marker coordinate update (zero React re-renders, zero setIcon)
          marker.setLatLng([kin.currentLat, kin.currentLng]);

          // Direct GPU transform rotation on cached rotator DOM node
          if (!kin.rotatorEl) {
            cacheMarkerDomRefs(marker, kin);
          }
          if (kin.rotatorEl) {
            kin.rotatorEl.style.transform = `rotate(${kin.currentHeading.toFixed(1)}deg)`;
          }

          // Update subtle 30-second Predicted Trajectory Vector for moving vehicles
          if (kin.isMoving && !stalePing && kin.velocityMps > 3 / 3.6) {
            const predDistM = kin.velocityMps * TRAJECTORY_PREDICTION_SEC;
            const [predLat, predLng] = projectPoint(
              kin.currentLat,
              kin.currentLng,
              kin.currentHeading,
              predDistM
            );
            const existingTraj = trajectoryByDriver.get(driverId);
            if (existingTraj) {
              existingTraj.setLatLngs([
                [kin.currentLat, kin.currentLng],
                [predLat, predLng],
              ]);
              existingTraj.setStyle({
                color: kin.isOverspeed ? '#EF4444' : '#38BDF8',
              });
            } else {
              const traj = L.polyline(
                [
                  [kin.currentLat, kin.currentLng],
                  [predLat, predLng],
                ],
                {
                  color: kin.isOverspeed ? '#EF4444' : '#38BDF8',
                  weight: 3,
                  opacity: 0.85,
                  dashArray: '6 6',
                }
              ).addTo(map);
              trajectoryByDriver.set(driverId, traj);
            }
          } else {
            const existingTraj = trajectoryByDriver.get(driverId);
            if (existingTraj) {
              existingTraj.remove();
              trajectoryByDriver.delete(driverId);
            }
          }

          // Google Maps-style continuous 60fps camera follow (animate: false prevents pan cancellation)
          if (
            followLockedRef.current &&
            selectedDriverIdRef.current === driverId
          ) {
            map.setView([kin.currentLat, kin.currentLng], map.getZoom(), {
              animate: false,
            });
          }
        }
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.cancelAnimationFrame(rafId);
    };
  }, []);

  // Zoom controls
  const handleFitAllVehicles = React.useCallback(() => {
    const map = mapRef.current;
    if (!map) return;
    setFollowLocked(false);
    const coords: [number, number][] = fleet
      .filter(hasValidCoords)
      .map((u) => {
        const kin = kinematicsRef.current.get(u.driverId);
        return [kin?.currentLat ?? u.lastLat, kin?.currentLng ?? u.lastLng];
      });
    if (coords.length === 0) {
      map.flyTo(KSA_CENTER, KSA_DEFAULT_ZOOM, { duration: 0.7 });
      return;
    }
    if (coords.length === 1) {
      map.flyTo(coords[0], 14, { duration: 0.7 });
      return;
    }
    const bounds = L.latLngBounds(coords);
    if (!bounds.isValid() || bounds.getSouthWest().equals(bounds.getNorthEast())) {
      map.flyTo(coords[0], 14, { duration: 0.7 });
      return;
    }
    map.fitBounds(bounds, { padding: [56, 56], maxZoom: 15 });
  }, [fleet]);

  const handleFocusKsa = React.useCallback(() => {
    const map = mapRef.current;
    if (!map) return;
    setFollowLocked(false);
    map.flyTo(KSA_CENTER, KSA_DEFAULT_ZOOM, { duration: 0.7 });
  }, []);

  const handleFocusUnit = React.useCallback(
    (unit: LiveFleetUnit) => {
      onSelectDriver(unit.driverId);
      drawTrailForUnit(unit);
      if (mapRef.current && hasValidCoords(unit)) {
        const kin = kinematicsRef.current.get(unit.driverId);
        const lat = kin?.currentLat ?? unit.lastLat;
        const lng = kin?.currentLng ?? unit.lastLng;
        mapRef.current.flyTo([lat, lng], Math.max(mapRef.current.getZoom(), 14), {
          duration: 0.75,
        });
      }
    },
    [onSelectDriver, drawTrailForUnit]
  );

  const selectedUnit = React.useMemo(
    () =>
      selectedDriverId
        ? fleet.find((u) => u.driverId === selectedDriverId) ?? null
        : null,
    [fleet, selectedDriverId]
  );

  const nearestPoi = React.useMemo(() => {
    if (!selectedUnit || !hasValidCoords(selectedUnit)) return null;
    return findNearestKsaPoi(selectedUnit.lastLat, selectedUnit.lastLng);
  }, [selectedUnit]);

  const trackedCount = fleet.filter(hasValidCoords).length;

  const mapStyleLabels: Record<MapStyleMode, string> = {
    hybrid:
      locale === 'ar-SA'
        ? 'قمر صناعي + مسميات'
        : locale === 'ur-PK'
          ? 'ہائبرڈ ارتھ'
          : 'Hybrid Earth',
    satellite:
      locale === 'ar-SA'
        ? 'قمر صناعي'
        : locale === 'ur-PK'
          ? 'سیٹلائٹ'
          : 'Satellite',
    street:
      locale === 'ar-SA'
        ? 'خريطة الطرق'
        : locale === 'ur-PK'
          ? 'اسٹریٹ میپ'
          : 'Street',
    dark:
      locale === 'ar-SA'
        ? 'الوضع الليلي'
        : locale === 'ur-PK'
          ? 'ڈارک کمانڈ'
          : 'Dark Command',
  };

  return (
    <div className="space-y-4">
      <style jsx global>{`
        @keyframes ftOverspeedPulse {
          0%, 100% { box-shadow: 0 0 0 4px rgba(239, 68, 68, 0.55), 0 4px 14px rgba(15, 23, 42, 0.6); }
          50% { box-shadow: 0 0 0 11px rgba(239, 68, 68, 0.15), 0 4px 14px rgba(15, 23, 42, 0.6); }
        }
        .ft-overspeed-ring {
          animation: ftOverspeedPulse 1.2s ease-in-out infinite;
        }
        .ft-kashaf-staria-marker,
        .ft-ksa-poi-marker {
          background: transparent !important;
          border: none !important;
        }
      `}</style>

      <div className="grid gap-4 lg:grid-cols-4">
        {/* Main Earth-View Command Map Canvas */}
        <div className="relative min-w-0 overflow-hidden rounded-3xl border-2 border-slate-200 bg-slate-950 shadow-lg lg:col-span-3">
          <div ref={mapContainerRef} className="h-[560px] w-full sm:h-[620px]" />

          {/* Floating Top Map Style Switcher & KSA Overlay Controls */}
          <div className="pointer-events-none absolute inset-x-3 top-3 z-[450] flex flex-wrap items-center justify-between gap-2">
            <div className="pointer-events-auto inline-flex flex-wrap items-center gap-1 rounded-2xl border border-white/20 bg-slate-900/80 p-1 shadow-xl backdrop-blur-md">
              <span className="hidden items-center gap-1 px-2 text-[11px] font-extrabold text-slate-300 sm:inline-flex">
                <Layers className="h-3.5 w-3.5 text-[#F47C20]" />
              </span>
              {(['hybrid', 'satellite', 'street', 'dark'] as MapStyleMode[]).map(
                (mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setMapStyle(mode)}
                    className={`rounded-xl px-2.5 py-1.5 text-[11px] font-extrabold transition-all ${
                      mapStyle === mode
                        ? 'bg-[#F47C20] text-white shadow'
                        : 'text-slate-200 hover:bg-white/10'
                    }`}
                  >
                    {mapStyleLabels[mode]}
                  </button>
                )
              )}
            </div>

            <div className="pointer-events-auto flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setShowKsaPois((prev) => !prev)}
                className={`inline-flex items-center gap-1.5 rounded-2xl border px-3 py-2 text-[11px] font-extrabold shadow-lg backdrop-blur-md transition-all ${
                  showKsaPois
                    ? 'border-emerald-400 bg-emerald-600/90 text-white'
                    : 'border-white/20 bg-slate-900/80 text-slate-100 hover:bg-slate-800/90'
                }`}
              >
                <MapPin className="h-3.5 w-3.5" />
                <span>
                  {locale === 'ar-SA'
                    ? 'نقاط التفتيش والمحطات'
                    : locale === 'ur-PK'
                      ? 'چیک پوسٹس اور مراکز'
                      : 'KSA Checkpoints'}
                </span>
              </button>

              <button
                type="button"
                onClick={handleFitAllVehicles}
                className="inline-flex items-center gap-1.5 rounded-2xl border border-white/20 bg-slate-900/80 px-3 py-2 text-[11px] font-extrabold text-slate-100 shadow-lg backdrop-blur-md hover:bg-slate-800/90"
              >
                <Maximize2 className="h-3.5 w-3.5 text-[#F47C20]" />
                <span>
                  {locale === 'ar-SA'
                    ? 'إظهار الكل'
                    : locale === 'ur-PK'
                      ? 'سب گاڑیاں'
                      : 'Fit All'}
                </span>
              </button>

              <button
                type="button"
                onClick={handleFocusKsa}
                className="inline-flex items-center gap-1.5 rounded-2xl border border-white/20 bg-slate-900/80 px-3 py-2 text-[11px] font-extrabold text-slate-100 shadow-lg backdrop-blur-md hover:bg-slate-800/90"
              >
                <Globe2 className="h-3.5 w-3.5 text-sky-400" />
                <span>
                  {locale === 'ar-SA'
                    ? 'المملكة'
                    : locale === 'ur-PK'
                      ? 'سعودی عرب'
                      : 'Focus KSA'}
                </span>
              </button>
            </div>
          </div>

          {/* Glassmorphic Vehicle Telemetry HUD Card */}
          {selectedUnit && (
            <div className="pointer-events-auto absolute bottom-3 start-3 z-[460] w-[calc(100%-24px)] max-w-md rounded-2xl border border-white/20 bg-slate-950/88 p-4 text-white shadow-2xl backdrop-blur-xl">
              {(() => {
                const vis = resolveStatusVisual(selectedUnit);
                const statusLabel =
                  locale === 'ar-SA'
                    ? vis.labelAr
                    : locale === 'ur-PK'
                      ? vis.labelUr
                      : vis.labelEn;
                const nearestLabel = nearestPoi
                  ? locale === 'ar-SA'
                    ? nearestPoi.poi.nameAr
                    : locale === 'ur-PK'
                      ? nearestPoi.poi.nameUr
                      : nearestPoi.poi.nameEn
                  : null;
                return (
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="truncate text-sm font-extrabold text-white">
                            {getLocalizedLabel(
                              selectedUnit.fullNameAr,
                              selectedUnit.fullNameEn,
                              locale
                            )}
                          </h3>
                          <span
                            className="rounded-full px-2 py-0.5 text-[10px] font-extrabold text-white"
                            style={{ backgroundColor: vis.ringColor }}
                          >
                            {statusLabel}
                          </span>
                        </div>
                        <p className="mt-0.5 text-xs font-bold text-slate-300" dir="ltr">
                          {selectedUnit.vehicle
                            ? `${selectedUnit.vehicle.plateNumberEn} • ${selectedUnit.vehicle.plateNumberAr}`
                            : '—'}
                          {selectedUnit.vehicle?.vehicleModel
                            ? ` • ${selectedUnit.vehicle.vehicleModel}`
                            : ''}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setFollowLocked(false);
                          onSelectDriver(null);
                        }}
                        aria-label="Close HUD"
                        className="rounded-lg p-1 text-slate-400 hover:bg-white/10 hover:text-white"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>

                    <div className="grid grid-cols-3 gap-2 rounded-xl bg-white/5 p-2.5 text-xs">
                      <div>
                        <div className="flex items-center gap-1 text-[10px] font-bold text-slate-400">
                          <Gauge className="h-3 w-3 text-[#F47C20]" />
                          <span>
                            {locale === 'ar-SA'
                              ? 'السرعة'
                              : locale === 'ur-PK'
                                ? 'رفتار'
                                : 'Speed'}
                          </span>
                        </div>
                        <div
                          className={`mt-0.5 text-sm font-extrabold ${
                            isUnitOverspeed(selectedUnit) ? 'text-red-400' : 'text-white'
                          }`}
                          dir="ltr"
                        >
                          {formatSpeedKmh(selectedUnit.lastSpeedKmh, locale)}
                        </div>
                      </div>

                      <div>
                        <div className="flex items-center gap-1 text-[10px] font-bold text-slate-400">
                          <Compass className="h-3 w-3 text-sky-400" />
                          <span>
                            {locale === 'ar-SA'
                              ? 'الاتجاه'
                              : locale === 'ur-PK'
                                ? 'سمت'
                                : 'Heading'}
                          </span>
                        </div>
                        <div className="mt-0.5 text-sm font-extrabold text-white" dir="ltr">
                          {headingToCardinal(selectedUnit.lastHeading)}
                        </div>
                      </div>

                      <div>
                        <div className="text-[10px] font-bold text-slate-400">
                          {locale === 'ar-SA'
                            ? 'آخر إشارة'
                            : locale === 'ur-PK'
                              ? 'آخری سگنل'
                              : 'Last Ping'}
                        </div>
                        <div className="mt-0.5 text-sm font-extrabold text-emerald-300">
                          {formatPingAge(selectedUnit.lastSeenAt, serverNowMs, locale)}
                        </div>
                      </div>
                    </div>

                    <div className="space-y-1.5 text-xs">
                      <div className="flex items-center justify-between gap-2 rounded-xl bg-white/5 px-2.5 py-1.5">
                        <span className="inline-flex items-center gap-1.5 font-bold text-slate-300">
                          <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
                          {locale === 'ar-SA'
                            ? 'بطاقة التشغيل (TGA)'
                            : locale === 'ur-PK'
                              ? 'TGA آپریشن کارڈ'
                              : 'TGA Operation Card'}
                        </span>
                        <span className="font-extrabold text-emerald-300" dir="ltr">
                          {selectedUnit.vehicle?.operatingCardNumber || '—'}
                        </span>
                      </div>

                      {nearestPoi && nearestLabel && (
                        <div className="flex items-center justify-between gap-2 rounded-xl bg-white/5 px-2.5 py-1.5">
                          <span className="inline-flex min-w-0 items-center gap-1.5 truncate font-bold text-slate-300">
                            <MapPin className="h-3.5 w-3.5 shrink-0 text-[#F47C20]" />
                            <span className="truncate">{nearestLabel}</span>
                          </span>
                          <span className="shrink-0 font-extrabold text-sky-300" dir="ltr">
                            {nearestPoi.distanceKm.toFixed(1)} km
                          </span>
                        </div>
                      )}

                      {selectedUnit.activeManifest && (
                        <div className="flex items-center justify-between gap-2 rounded-xl bg-white/5 px-2.5 py-1.5">
                          <span className="min-w-0 truncate font-bold text-slate-300">
                            {selectedUnit.activeManifest.originCity} →{' '}
                            {selectedUnit.activeManifest.destinationCity}
                          </span>
                          <span className="shrink-0 text-[11px] font-extrabold text-[#F47C20]">
                            {selectedUnit.activeManifest.manifestNumber}
                          </span>
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          const next = !followLocked;
                          setFollowLocked(next);
                          if (next && mapRef.current && hasValidCoords(selectedUnit)) {
                            const kin = kinematicsRef.current.get(selectedUnit.driverId);
                            mapRef.current.setView(
                              [
                                kin?.currentLat ?? selectedUnit.lastLat,
                                kin?.currentLng ?? selectedUnit.lastLng,
                              ],
                              Math.max(mapRef.current.getZoom(), 15),
                              { animate: false }
                            );
                          }
                        }}
                        className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-extrabold transition-all ${
                          followLocked
                            ? 'bg-emerald-500 text-slate-950 shadow-lg shadow-emerald-500/30'
                            : 'bg-[#F47C20] text-white hover:bg-[#e06d14]'
                        }`}
                      >
                        {followLocked ? (
                          <Lock className="h-3.5 w-3.5" />
                        ) : (
                          <Unlock className="h-3.5 w-3.5" />
                        )}
                        <span>
                          {followLocked
                            ? locale === 'ar-SA'
                              ? 'تتبع مفعل'
                              : locale === 'ur-PK'
                                ? 'فالو لاک فعال'
                                : 'Following'
                            : locale === 'ar-SA'
                              ? 'تتبع المركبة'
                              : locale === 'ur-PK'
                                ? 'گاڑی فالو کریں'
                                : 'Follow Vehicle'}
                        </span>
                      </button>

                      {selectedUnit.mobileNumber && (
                        <>
                          <a
                            href={formatWhatsAppUrl(selectedUnit.mobileNumber)}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 rounded-xl bg-emerald-600/90 px-2.5 py-2 text-xs font-extrabold text-white hover:bg-emerald-500"
                            title="WhatsApp Driver"
                          >
                            <MessageCircle className="h-3.5 w-3.5" />
                            <span>WA</span>
                          </a>
                          <a
                            href={`tel:${selectedUnit.mobileNumber}`}
                            className="inline-flex items-center gap-1 rounded-xl bg-white/10 px-2.5 py-2 text-xs font-extrabold text-white hover:bg-white/20"
                            title="Call Driver"
                          >
                            <Phone className="h-3.5 w-3.5" />
                          </a>
                        </>
                      )}

                      {selectedUnit.activeManifest?.pdfBlobUrl ? (
                        <a
                          href={selectedUnit.activeManifest.pdfBlobUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 rounded-xl bg-sky-500/90 px-2.5 py-2 text-xs font-extrabold text-slate-950 hover:bg-sky-400"
                        >
                          <FileText className="h-3.5 w-3.5" />
                          <span>PDF</span>
                        </a>
                      ) : selectedUnit.activeManifest?.sha256Hash ? (
                        <a
                          href={`/api/v1/verify/${selectedUnit.activeManifest.sha256Hash}`}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 rounded-xl bg-sky-500/90 px-2.5 py-2 text-xs font-extrabold text-slate-950 hover:bg-sky-400"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                          <span>Kashaf</span>
                        </a>
                      ) : null}
                    </div>
                  </div>
                );
              })()}
            </div>
          )}

          {trackedCount === 0 && (
            <div className="pointer-events-none absolute inset-x-4 bottom-4 z-[440] rounded-2xl border border-white/20 bg-slate-900/90 px-4 py-3 text-center text-sm font-bold text-slate-100 shadow-xl backdrop-blur">
              {isRtl
                ? 'لا توجد إحداثيات GPS حية بعد. ستظهر المركبات تلقائياً فور إرسال السائقين لإشارات التتبع.'
                : 'No live GPS pings recorded yet. Vehicles will glide continuously at 60fps as telemetry arrives.'}
            </div>
          )}
        </div>

        {/* Fleet Units Sidebar */}
        <aside className="min-w-0 rounded-3xl border-2 border-slate-200 bg-surface-pure p-4 shadow-sm">
          <div className="flex items-center justify-between border-b border-slate-200 pb-3">
            <h2 className="text-sm font-extrabold text-slate-deep">
              {locale === 'ar-SA'
                ? 'مركبات الأسطول'
                : locale === 'ur-PK'
                  ? 'فلیٹ گاڑیاں'
                  : 'Fleet Units'}{' '}
              ({fleet.length})
            </h2>
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-extrabold text-emerald-700">
              <Crosshair className="h-3 w-3" />
              {trackedCount} GPS
            </span>
          </div>

          {fleet.length === 0 ? (
            <p className="py-10 text-center text-sm font-semibold text-slate-500">
              {locale === 'ar-SA'
                ? 'لا توجد مركبات مطابقة للفلتر.'
                : locale === 'ur-PK'
                  ? 'اس فلٹر میں کوئی گاڑی نہیں ملی۔'
                  : 'No vehicles match the active filter.'}
            </p>
          ) : (
            <ul className="mt-3 max-h-[540px] space-y-2 overflow-y-auto pe-1">
              {fleet.map((unit) => {
                const selected = selectedDriverId === unit.driverId;
                const vis = resolveStatusVisual(unit);
                const statusLabel =
                  locale === 'ar-SA'
                    ? vis.labelAr
                    : locale === 'ur-PK'
                      ? vis.labelUr
                      : vis.labelEn;
                const hasCoords = hasValidCoords(unit);

                return (
                  <li key={unit.driverId}>
                    <button
                      type="button"
                      onClick={() => handleFocusUnit(unit)}
                      className={`w-full rounded-2xl border-2 p-3 text-start transition-all ${
                        selected
                          ? 'border-[#162657] bg-[#EEF2FF] shadow-sm'
                          : 'border-slate-200 bg-surface-muted/60 hover:border-[#F47C20]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="min-w-0 flex-1 truncate text-xs font-extrabold text-slate-deep">
                          {getLocalizedLabel(unit.fullNameAr, unit.fullNameEn, locale)}
                        </span>
                        <span
                          className="shrink-0 rounded-full px-2 py-0.5 text-[10px] font-extrabold text-white"
                          style={{ backgroundColor: vis.ringColor }}
                        >
                          {statusLabel}
                        </span>
                      </div>

                      <div className="mt-1 flex items-center justify-between gap-2 text-[11px] font-bold text-slate-600">
                        <span className="truncate" dir="ltr">
                          {unit.vehicle?.plateNumberEn || '—'}
                          {unit.vehicle?.operatingCardNumber
                            ? ` • ${unit.vehicle.operatingCardNumber}`
                            : ''}
                        </span>
                      </div>

                      <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px] font-bold text-slate-500">
                        <span>{formatPingAge(unit.lastSeenAt, serverNowMs, locale)}</span>
                        <span className="inline-flex items-center gap-1 font-extrabold text-slate-deep">
                          <Navigation
                            className="h-3 w-3 text-[#162657]"
                            style={{
                              transform: isValidHeading(unit.lastHeading)
                                ? `rotate(${unit.lastHeading}deg)`
                                : undefined,
                            }}
                          />
                          {hasCoords
                            ? formatSpeedKmh(unit.lastSpeedKmh, locale)
                            : locale === 'ar-SA'
                              ? 'بدون GPS'
                              : locale === 'ur-PK'
                                ? 'کوئی GPS نہیں'
                                : 'No GPS'}
                        </span>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </aside>
      </div>
    </div>
  );
}
