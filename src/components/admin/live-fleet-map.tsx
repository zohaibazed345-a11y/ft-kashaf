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
const MAX_DEAD_RECKON_SEC = 14;
const TRAJECTORY_PREDICTION_SEC = 30;
const EARTH_RADIUS_M = 6_371_000;

export type MapStyleMode = 'hybrid' | 'satellite' | 'street' | 'dark';

interface KinematicState {
  renderLat: number;
  renderLng: number;
  renderHeading: number;
  anchorLat: number;
  anchorLng: number;
  anchorTimeMs: number;
  targetHeading: number;
  speedKmh: number;
  isMoving: boolean;
  isOverspeed: boolean;
  color: string;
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
  if (deg === null || !Number.isFinite(deg)) return '—';
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const idx = Math.round((((deg % 360) + 360) % 360) / 45) % 8;
  return `${Math.round(deg)}° ${dirs[idx]}`;
}

function formatPingAge(sinceIso: string | null, serverNowMs: number, locale: string): string {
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
  const ringShadow = vis.pulse
    ? `0 0 0 6px rgba(239,68,68,0.45), 0 4px 14px rgba(15,23,42,0.6)`
    : selected
      ? `0 0 0 4px rgba(244,124,32,0.55), 0 4px 14px rgba(15,23,42,0.6)`
      : `0 0 0 3px ${vis.ringColor}55, 0 4px 12px rgba(15,23,42,0.5)`;
  const pulseClass = vis.pulse ? 'ft-overspeed-ring' : '';
  const bodyFill =
    unit.vehicle?.vehicleColor?.toLowerCase().includes('grey') ||
    unit.vehicle?.vehicleColor?.toLowerCase().includes('silver')
      ? '#CBD5E1'
      : '#1E293B';

  return `
    <div style="position:relative;display:flex;flex-direction:column;align-items:center;pointer-events:auto;">
      <div class="${pulseClass}" style="width:44px;height:44px;border-radius:9999px;background:rgba(15,23,42,0.82);border:2.5px solid ${vis.ringColor};box-shadow:${ringShadow};display:flex;align-items:center;justify-content:center;backdrop-filter:blur(4px);">
        <div class="ft-staria-rotator" style="width:24px;height:36px;transform:rotate(${headingDeg}deg);will-change:transform;display:flex;align-items:center;justify-content:center;">
          <svg viewBox="0 0 32 52" width="22" height="34" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
            <!-- Hyundai STARIA Top-Down Body -->
            <rect x="4" y="3" width="24" height="46" rx="8" fill="${bodyFill}" stroke="#FFFFFF" stroke-width="1.8"/>
            <!-- Iconic STARIA Full-Width Front LED Light Bar -->
            <rect x="7" y="4.5" width="18" height="2.2" rx="1" fill="#FDE047"/>
            <!-- Panoramic Windshield -->
            <path d="M7.5 11.5 Q16 8.5 24.5 11.5 L23 18.5 Q16 16.8 9 18.5 Z" fill="#38BDF8" fill-opacity="0.88"/>
            <!-- Roof & Subtle Center Spine -->
            <rect x="9" y="20.5" width="14" height="19" rx="3" fill="#0F172A" fill-opacity="0.32"/>
            <!-- Side Mirrors -->
            <rect x="1.5" y="13.5" width="2.8" height="5" rx="1" fill="#E2E8F0"/>
            <rect x="27.7" y="13.5" width="2.8" height="5" rx="1" fill="#E2E8F0"/>
            <!-- Rear Window -->
            <rect x="8.5" y="41.5" width="15" height="4" rx="1.5" fill="#38BDF8" fill-opacity="0.6"/>
            <!-- Parametric Pixel Taillights -->
            <rect x="6" y="46.5" width="4.5" height="2" rx="0.8" fill="#EF4444"/>
            <rect x="21.5" y="46.5" width="4.5" height="2" rx="0.8" fill="#EF4444"/>
          </svg>
        </div>
      </div>
      <div style="margin-top:3px;display:inline-flex;align-items:center;gap:5px;padding:2px 7px;border-radius:9999px;background:rgba(15,23,42,0.92);border:1.2px solid ${vis.ringColor};color:#FFFFFF;font-family:system-ui,-apple-system,sans-serif;font-size:10px;font-weight:800;white-space:nowrap;box-shadow:0 2px 8px rgba(0,0,0,0.45);direction:ltr;">
        <span style="width:6px;height:6px;border-radius:9999px;background:${vis.dotColor};display:inline-block;"></span>
        <span>${plate}</span>
        <span style="color:#CBD5E1;font-weight:700;">${speedNum} km/h</span>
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
  return (
    unit.lastLat !== null &&
    unit.lastLng !== null &&
    Number.isFinite(unit.lastLat) &&
    Number.isFinite(unit.lastLng)
  );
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
  const kinematicsRef = React.useRef<Map<string, KinematicState>>(new Map());
  const trailLayerRef = React.useRef<L.Polyline | null>(null);
  const followLockedRef = React.useRef(false);
  const selectedDriverIdRef = React.useRef<string | null>(selectedDriverId);

  const [mapStyle, setMapStyle] = React.useState<MapStyleMode>('hybrid');
  const [showKsaPois, setShowKsaPois] = React.useState(false);
  const [followLocked, setFollowLocked] = React.useState(false);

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

    // Release camera lock if admin manually drags the map
    map.on('dragstart', () => {
      if (followLockedRef.current) {
        followLockedRef.current = false;
        setFollowLocked(false);
      }
    });

    mapRef.current = map;

    const markersByDriver = markersByDriverRef.current;
    const trajectoryByDriver = trajectoryByDriverRef.current;
    const kinematics = kinematicsRef.current;

    return () => {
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
        }
      ).addTo(map);
    } else {
      baseTileLayerRef.current = L.tileLayer(
        'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
        {
          attribution: '&copy; OpenStreetMap contributors',
          maxZoom: 19,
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
    const validTrail = unit.recentTrail.filter(
      (pt) => Number.isFinite(pt.latitude) && Number.isFinite(pt.longitude)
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

  // 4. Reconcile incoming fleet telemetry into kinematic targets + markers (no abrupt jumping)
  React.useEffect(() => {
    const layer = markersLayerRef.current;
    const map = mapRef.current;
    if (!layer || !map) return;

    const markersByDriver = markersByDriverRef.current;
    const trajectoryByDriver = trajectoryByDriverRef.current;
    const kinematics = kinematicsRef.current;
    const activeIds = new Set<string>();
    const nowClientMs = performance.now();

    for (const unit of fleet) {
      if (!hasValidCoords(unit)) continue;
      activeIds.add(unit.driverId);

      const vis = resolveStatusVisual(unit);
      const speedKmh =
        unit.lastSpeedKmh !== null && Number.isFinite(unit.lastSpeedKmh)
          ? Math.max(0, unit.lastSpeedKmh)
          : 0;
      const isMoving =
        unit.trackingStatus === 'MOVING' &&
        unit.telemetryStatus === 'ONLINE' &&
        speedKmh > 3;
      const overspeed = isUnitOverspeed(unit);
      const targetHeading =
        unit.lastHeading !== null && Number.isFinite(unit.lastHeading)
          ? unit.lastHeading
          : kinematics.get(unit.driverId)?.targetHeading ?? 0;

      const prevKin = kinematics.get(unit.driverId);
      if (prevKin) {
        prevKin.anchorLat = unit.lastLat;
        prevKin.anchorLng = unit.lastLng;
        prevKin.anchorTimeMs = nowClientMs;
        prevKin.targetHeading = targetHeading;
        prevKin.speedKmh = speedKmh;
        prevKin.isMoving = isMoving;
        prevKin.isOverspeed = overspeed;
        prevKin.color = vis.ringColor;
      } else {
        kinematics.set(unit.driverId, {
          renderLat: unit.lastLat,
          renderLng: unit.lastLng,
          renderHeading: targetHeading,
          anchorLat: unit.lastLat,
          anchorLng: unit.lastLng,
          anchorTimeMs: nowClientMs,
          targetHeading,
          speedKmh,
          isMoving,
          isOverspeed: overspeed,
          color: vis.ringColor,
        });
      }

      const kin = kinematics.get(unit.driverId)!;
      const isSelected = selectedDriverId === unit.driverId;
      const existing = markersByDriver.get(unit.driverId);

      if (existing) {
        existing.setIcon(createStariaDivIcon(unit, kin.renderHeading, isSelected));
        existing.setZIndexOffset(isSelected ? 1000 : overspeed ? 500 : 100);
        existing.off('click');
        existing.on('click', () => {
          onSelectDriver(unit.driverId);
          drawTrailForUnit(unit);
        });
      } else {
        const marker = L.marker([kin.renderLat, kin.renderLng], {
          icon: createStariaDivIcon(unit, kin.renderHeading, isSelected),
          zIndexOffset: isSelected ? 1000 : overspeed ? 500 : 100,
        });
        marker.on('click', () => {
          onSelectDriver(unit.driverId);
          drawTrailForUnit(unit);
        });
        marker.addTo(layer);
        markersByDriver.set(unit.driverId, marker);
      }
    }

    // Cleanup removed drivers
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
  }, [fleet, selectedDriverId, onSelectDriver, drawTrailForUnit]);

  // 5. 60fps requestAnimationFrame Dead-Reckoning, Heading Rotation & Predicted 30s Trajectory Loop
  React.useEffect(() => {
    let rafId = 0;
    let lastFrameMs = performance.now();

    const tick = (nowMs: number) => {
      const dtSec = Math.min(0.1, Math.max(0.001, (nowMs - lastFrameMs) / 1000));
      lastFrameMs = nowMs;

      const map = mapRef.current;
      const markersByDriver = markersByDriverRef.current;
      const trajectoryByDriver = trajectoryByDriverRef.current;
      const kinematics = kinematicsRef.current;

      if (map) {
        const alphaPos = 1 - Math.exp(-dtSec * 4.5);
        const alphaRot = 1 - Math.exp(-dtSec * 6.0);

        for (const [driverId, kin] of Array.from(kinematics.entries())) {
          const marker = markersByDriver.get(driverId);
          if (!marker) continue;

          // Predict expected position along velocity vector between GPS pings
          let targetLat = kin.anchorLat;
          let targetLng = kin.anchorLng;
          if (kin.isMoving && kin.speedKmh > 3) {
            const elapsedSec = Math.min(
              MAX_DEAD_RECKON_SEC,
              Math.max(0, (nowMs - kin.anchorTimeMs) / 1000)
            );
            const distM = (kin.speedKmh / 3.6) * elapsedSec;
            [targetLat, targetLng] = projectPoint(
              kin.anchorLat,
              kin.anchorLng,
              kin.targetHeading,
              distM
            );
          }

          // Smooth exponential interpolation (reconciles smoothly with new pings without snapping)
          kin.renderLat += (targetLat - kin.renderLat) * alphaPos;
          kin.renderLng += (targetLng - kin.renderLng) * alphaPos;
          const angleDiff = shortestAngleDelta(kin.renderHeading, kin.targetHeading);
          kin.renderHeading = (kin.renderHeading + angleDiff * alphaRot + 360) % 360;

          marker.setLatLng([kin.renderLat, kin.renderLng]);

          // Direct GPU transform rotation on the STARIA SVG element (zero icon rebuilds at 60fps)
          const el = marker.getElement();
          if (el) {
            const rotator = el.querySelector<HTMLElement>('.ft-staria-rotator');
            if (rotator) {
              rotator.style.transform = `rotate(${kin.renderHeading.toFixed(1)}deg)`;
            }
          }

          // Update subtle 30-second Predicted Trajectory Vector for moving vehicles
          if (kin.isMoving && kin.speedKmh > 3) {
            const predDistM = (kin.speedKmh / 3.6) * TRAJECTORY_PREDICTION_SEC;
            const [predLat, predLng] = projectPoint(
              kin.renderLat,
              kin.renderLng,
              kin.renderHeading,
              predDistM
            );
            const existingTraj = trajectoryByDriver.get(driverId);
            if (existingTraj) {
              existingTraj.setLatLngs([
                [kin.renderLat, kin.renderLng],
                [predLat, predLng],
              ]);
              existingTraj.setStyle({
                color: kin.isOverspeed ? '#EF4444' : '#38BDF8',
              });
            } else {
              const traj = L.polyline(
                [
                  [kin.renderLat, kin.renderLng],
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

          // Smooth camera lock when Follow Vehicle mode is active
          if (followLockedRef.current && selectedDriverIdRef.current === driverId) {
            map.panTo([kin.renderLat, kin.renderLng], { animate: false });
          }
        }
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, []);

  // Zoom controls
  const handleFitAllVehicles = React.useCallback(() => {
    const map = mapRef.current;
    if (!map) return;
    setFollowLocked(false);
    const coords: [number, number][] = fleet
      .filter(hasValidCoords)
      .map((u) => [u.lastLat, u.lastLng]);
    if (coords.length === 0) {
      map.flyTo(KSA_CENTER, KSA_DEFAULT_ZOOM, { duration: 0.7 });
      return;
    }
    if (coords.length === 1) {
      map.flyTo(coords[0], 14, { duration: 0.7 });
      return;
    }
    map.fitBounds(L.latLngBounds(coords), { padding: [56, 56], maxZoom: 15 });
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
        const lat = kin?.renderLat ?? unit.lastLat;
        const lng = kin?.renderLng ?? unit.lastLng;
        mapRef.current.flyTo([lat, lng], Math.max(mapRef.current.getZoom(), 14), {
          duration: 0.75,
        });
      }
    },
    [onSelectDriver, drawTrailForUnit]
  );

  const selectedUnit = React.useMemo(
    () => (selectedDriverId ? fleet.find((u) => u.driverId === selectedDriverId) ?? null : null),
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

          {/* Floating Top-Left Map Style Switcher & KSA Overlay Controls */}
          <div className="pointer-events-none absolute inset-x-3 top-3 z-[450] flex flex-wrap items-center justify-between gap-2">
            {/* Map Style Switcher */}
            <div className="pointer-events-auto inline-flex flex-wrap items-center gap-1 rounded-2xl border border-white/20 bg-slate-900/80 p-1 shadow-xl backdrop-blur-md">
              <span className="hidden items-center gap-1 px-2 text-[11px] font-extrabold text-slate-300 sm:inline-flex">
                <Layers className="h-3.5 w-3.5 text-[#F47C20]" />
              </span>
              {(['hybrid', 'satellite', 'street', 'dark'] as MapStyleMode[]).map((mode) => (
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
              ))}
            </div>

            {/* KSA Checkpoints Overlay + Zoom Shortcuts */}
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

          {/* Glassmorphic Vehicle Telemetry HUD Card (when a vehicle is selected) */}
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
                    {/* HUD Header */}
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

                    {/* Telemetry Grid */}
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

                    {/* Official TGA Operation Card + Nearest Checkpoint */}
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

                    {/* HUD Action Row: Follow Lock, WhatsApp, Call, 1-Tap Kashaf PDF */}
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          const next = !followLocked;
                          setFollowLocked(next);
                          if (next && mapRef.current && hasValidCoords(selectedUnit)) {
                            const kin = kinematicsRef.current.get(selectedUnit.driverId);
                            mapRef.current.flyTo(
                              [
                                kin?.renderLat ?? selectedUnit.lastLat,
                                kin?.renderLng ?? selectedUnit.lastLng,
                              ],
                              Math.max(mapRef.current.getZoom(), 15),
                              { duration: 0.6 }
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
                : 'No live GPS pings recorded yet. Vehicles will appear smoothly at 60fps as telemetry arrives.'}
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
                              transform:
                                unit.lastHeading !== null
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
