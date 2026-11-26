'use client';

import * as React from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Navigation } from 'lucide-react';
import { useLanguage } from '@/components/providers/language-provider';
import {
  formatKashafDateTime,
  formatSpeedKmh,
  getLocalizedLabel,
} from '@/lib/i18n/formatters';
import type { LiveFleetUnit } from '@/app/api/v1/admin/live-fleet/route';

const KSA_CENTER: [number, number] = [24.7136, 46.6753];
const KSA_DEFAULT_ZOOM = 6;

const STATUS_COLORS: Record<LiveFleetUnit['trackingStatus'], string> = {
  MOVING: '#006C35',
  IDLE: '#D97706',
  OFFLINE: '#475569',
};

const TELEMETRY_BADGE_META: Record<
  LiveFleetUnit['telemetryStatus'],
  { color: string; bg: string; labelEn: string; labelAr: string }
> = {
  ONLINE: {
    color: '#065F46',
    bg: '#D1FAE5',
    labelEn: 'ONLINE',
    labelAr: 'متصل',
  },
  SIGNAL_DELAYED: {
    color: '#92400E',
    bg: '#FEF3C7',
    labelEn: 'SIGNAL DELAYED',
    labelAr: 'تأخر الإشارة',
  },
  LOCATION_OFF: {
    color: '#991B1B',
    bg: '#FEE2E2',
    labelEn: 'LOCATION OFF',
    labelAr: 'الموقع مغلق',
  },
  OFFLINE: {
    color: '#334155',
    bg: '#E2E8F0',
    labelEn: 'OFFLINE',
    labelAr: 'غير متصل',
  },
};

function resolveMarkerColor(unit: LiveFleetUnit): string {
  if (unit.telemetryStatus === 'LOCATION_OFF') return '#DC2626';
  if (unit.telemetryStatus === 'SIGNAL_DELAYED') return '#D97706';
  if (unit.telemetryStatus === 'OFFLINE') return '#475569';
  return STATUS_COLORS[unit.trackingStatus];
}

function createTruckMarkerIcon(color: string): L.DivIcon {
  return L.divIcon({
    className: 'ft-kashaf-marker',
    html: `<div style="width:28px;height:28px;border-radius:9999px;background:${color};border:3px solid #FFFFFF;box-shadow:0 2px 6px rgba(15,23,42,0.4);display:flex;align-items:center;justify-content:center;color:#FFFFFF;font-weight:800;font-size:11px;">●</div>`,
    iconSize: [28, 28],
    iconAnchor: [14, 14],
    popupAnchor: [0, -14],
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

export interface LiveFleetMapProps {
  fleet: LiveFleetUnit[];
}

export default function LiveFleetMap({ fleet }: LiveFleetMapProps) {
  const { locale, isRtl, t } = useLanguage();
  const mapContainerRef = React.useRef<HTMLDivElement | null>(null);
  const mapRef = React.useRef<L.Map | null>(null);
  const markersLayerRef = React.useRef<L.LayerGroup | null>(null);
  const markersByDriverRef = React.useRef<Map<string, L.Marker>>(new Map());
  const trailLayerRef = React.useRef<L.Polyline | null>(null);
  const [selectedDriverId, setSelectedDriverId] = React.useState<string | null>(
    null
  );

  // Initialize Leaflet + OpenStreetMap once on client
  React.useEffect(() => {
    if (!mapContainerRef.current || mapRef.current) return;

    const map = L.map(mapContainerRef.current, {
      center: KSA_CENTER,
      zoom: KSA_DEFAULT_ZOOM,
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19,
    }).addTo(map);

    markersLayerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    const markersByDriver = markersByDriverRef.current;
    return () => {
      markersByDriver.clear();
      map.remove();
      mapRef.current = null;
      markersLayerRef.current = null;
      trailLayerRef.current = null;
    };
  }, []);

  const drawTrailForUnit = React.useCallback((unit: LiveFleetUnit) => {
    const map = mapRef.current;
    if (!map) return;

    if (trailLayerRef.current) {
      trailLayerRef.current.remove();
      trailLayerRef.current = null;
    }

    const validTrail = unit.recentTrail.filter(
      (pt) => Number.isFinite(pt.latitude) && Number.isFinite(pt.longitude)
    );

    if (validTrail.length >= 2) {
      const latLngs: [number, number][] = validTrail.map((pt) => [
        pt.latitude,
        pt.longitude,
      ]);
      trailLayerRef.current = L.polyline(latLngs, {
        color: resolveMarkerColor(unit),
        weight: 4,
        opacity: 0.85,
      }).addTo(map);
    }
  }, []);

  // Smoothly update markers in place on every poll without resetting user zoom/pan or open popups
  React.useEffect(() => {
    const layer = markersLayerRef.current;
    if (!layer) return;

    const markersByDriver = markersByDriverRef.current;
    const activeIds = new Set<string>();

    for (const unit of fleet) {
      if (!hasValidCoords(unit)) continue;
      activeIds.add(unit.driverId);

      const driverName = getLocalizedLabel(
        unit.fullNameAr,
        unit.fullNameEn,
        locale
      );
      const plateText = unit.vehicle
        ? `${unit.vehicle.plateNumberEn} / ${unit.vehicle.plateNumberAr}`
        : '-';
      const manifestText = unit.activeManifest
        ? `${unit.activeManifest.manifestNumber} (${unit.activeManifest.originCity} → ${unit.activeManifest.destinationCity})`
        : isRtl
          ? 'لا يوجد كشف نشط'
          : 'No active manifest';
      const speedText = formatSpeedKmh(unit.lastSpeedKmh, locale);
      const seenText = unit.lastSeenAt
        ? formatKashafDateTime(unit.lastSeenAt, locale)
        : '-';
      const badge = TELEMETRY_BADGE_META[unit.telemetryStatus];
      const markerColor = resolveMarkerColor(unit);

      const popupHtml = `
        <div style="min-width:210px;font-family:system-ui,sans-serif;direction:${isRtl ? 'rtl' : 'ltr'};">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
            <div style="font-weight:800;font-size:14px;color:#0F172A;">${driverName}</div>
            <span style="background:${badge.bg};color:${badge.color};padding:2px 7px;border-radius:9999px;font-size:10px;font-weight:800;white-space:nowrap;">${isRtl ? badge.labelAr : badge.labelEn}</span>
          </div>
          <div style="font-size:12px;color:#006C35;font-weight:700;margin-top:2px;">${plateText}</div>
          <div style="font-size:12px;color:#334155;margin-top:4px;">${manifestText}</div>
          <div style="font-size:11px;color:#475569;margin-top:4px;">${speedText} • ${seenText}</div>
        </div>
      `;

      const existing = markersByDriver.get(unit.driverId);
      if (existing) {
        existing.setLatLng([unit.lastLat, unit.lastLng]);
        existing.setIcon(createTruckMarkerIcon(markerColor));
        if (existing.getPopup()) {
          existing.setPopupContent(popupHtml);
        } else {
          existing.bindPopup(popupHtml);
        }
        existing.off('click');
        existing.on('click', () => {
          setSelectedDriverId(unit.driverId);
          drawTrailForUnit(unit);
        });
      } else {
        const marker = L.marker([unit.lastLat, unit.lastLng], {
          icon: createTruckMarkerIcon(markerColor),
        });
        marker.bindPopup(popupHtml);
        marker.on('click', () => {
          setSelectedDriverId(unit.driverId);
          drawTrailForUnit(unit);
        });
        marker.addTo(layer);
        markersByDriver.set(unit.driverId, marker);
      }
    }

    // Remove markers for drivers no longer present or without valid coordinates
    for (const [driverId, marker] of Array.from(markersByDriver.entries())) {
      if (!activeIds.has(driverId)) {
        layer.removeLayer(marker);
        markersByDriver.delete(driverId);
      }
    }

    // Refresh active driver's trail on poll without changing map viewport
    if (selectedDriverId) {
      const selectedUnit = fleet.find((u) => u.driverId === selectedDriverId);
      if (selectedUnit) {
        drawTrailForUnit(selectedUnit);
      } else if (trailLayerRef.current) {
        trailLayerRef.current.remove();
        trailLayerRef.current = null;
      }
    }
  }, [fleet, locale, isRtl, selectedDriverId, drawTrailForUnit]);

  const handleSelectDriver = (unit: LiveFleetUnit) => {
    setSelectedDriverId(unit.driverId);
    drawTrailForUnit(unit);
    if (mapRef.current && hasValidCoords(unit)) {
      mapRef.current.flyTo([unit.lastLat, unit.lastLng], 12, {
        duration: 0.8,
      });
      const marker = markersByDriverRef.current.get(unit.driverId);
      if (marker) {
        marker.openPopup();
      }
    }
  };

  const trackedCount = fleet.filter(hasValidCoords).length;

  return (
    <div className="grid gap-5 lg:grid-cols-3">
      {/* OpenStreetMap Canvas */}
      <div className="relative min-w-0 overflow-hidden rounded-2xl border-2 border-slate-200 lg:col-span-2">
        <div ref={mapContainerRef} className="min-h-[460px] w-full" />
        {trackedCount === 0 && (
          <div className="pointer-events-none absolute inset-x-4 bottom-4 z-[400] rounded-xl border-2 border-slate-300 bg-surface-pure/95 px-4 py-3 text-center text-sm font-bold text-slate-deep shadow">
            {isRtl
              ? 'لا توجد إحداثيات GPS حية بعد. ستظهر المركبات تلقائياً فور إرسال السائقين لإشارات التتبع.'
              : 'No live GPS pings recorded yet. Fleet markers will appear automatically as drivers transmit telemetry.'}
          </div>
        )}
      </div>

      {/* Driver Telemetry Sidebar */}
      <aside className="min-w-0 rounded-2xl border-2 border-slate-200 bg-surface-pure p-4">
        <h2 className="border-b border-slate-200 pb-3 text-base font-extrabold text-slate-deep">
          {isRtl ? 'قائمة السائقين والمركبات' : 'Active Fleet Units'} (
          {fleet.length})
        </h2>

        {fleet.length === 0 ? (
          <p className="py-8 text-center text-sm font-semibold text-slate-500">
            {isRtl
              ? 'لا يوجد سائقون مسجلون في الشركة حتى الآن.'
              : 'No drivers registered for this company yet.'}
          </p>
        ) : (
          <ul className="mt-3 max-h-[400px] space-y-2 overflow-y-auto">
            {fleet.map((unit) => {
              const selected = selectedDriverId === unit.driverId;
              const badge = TELEMETRY_BADGE_META[unit.telemetryStatus];
              const statusColor = STATUS_COLORS[unit.trackingStatus];
              const hasCoords = hasValidCoords(unit);
              return (
                <li key={unit.driverId}>
                  <button
                    type="button"
                    onClick={() => handleSelectDriver(unit)}
                    className={`w-full rounded-xl border-2 p-3 text-start transition-colors ${
                      selected
                        ? 'border-saudi-green bg-saudi-green-light'
                        : 'border-slate-200 bg-surface-muted hover:border-saudi-green'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="min-w-0 flex-1 truncate text-sm font-extrabold text-slate-deep">
                        {getLocalizedLabel(
                          unit.fullNameAr,
                          unit.fullNameEn,
                          locale
                        )}
                      </span>
                      <span
                        className="shrink-0 rounded-full px-2 py-0.5 text-[10px] font-extrabold"
                        style={{ backgroundColor: badge.bg, color: badge.color }}
                      >
                        {isRtl ? badge.labelAr : badge.labelEn}
                      </span>
                    </div>

                    <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-slate-600">
                      <span className="min-w-0 truncate">
                        {unit.vehicle
                          ? `${unit.vehicle.plateNumberEn}`
                          : isRtl
                            ? 'بدون مركبة'
                            : 'No vehicle'}
                        {!hasCoords
                          ? ` • ${isRtl ? 'بدون إحداثيات' : 'No GPS fix'}`
                          : ''}
                      </span>
                      <div className="flex shrink-0 items-center gap-2">
                        <span
                          className="rounded-full px-1.5 py-0.5 text-[10px] font-extrabold text-surface-pure"
                          style={{ backgroundColor: statusColor }}
                        >
                          {t(`gps.${unit.trackingStatus}`)}
                        </span>
                        <span className="flex items-center gap-1">
                          <Navigation className="h-3.5 w-3.5 text-saudi-green" />
                          {formatSpeedKmh(unit.lastSpeedKmh, locale)}
                        </span>
                      </div>
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </aside>
    </div>
  );
}
