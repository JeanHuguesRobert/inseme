import { useEffect, useMemo } from "react";
import { MapContainer, TileLayer, CircleMarker, Popup, useMap } from "react-leaflet";
import "leaflet/dist/leaflet.css";
import { DEFAULT_MAP_CENTER, DEFAULT_MAP_ZOOM } from "../lib/places-seed.js";
import { useI18n } from "../i18n/I18nContext.jsx";

function FocusController({ focus }) {
  const map = useMap();
  useEffect(() => {
    if (focus?.lat != null && focus?.lng != null) {
      map.flyTo([focus.lat, focus.lng], focus.zoom || 12, { duration: 0.6 });
    }
  }, [focus, map]);
  return null;
}

function radiusForCount(count) {
  return Math.min(28, 10 + Math.sqrt(count) * 6);
}

export default function OleoleMap({
  places = [],
  aggregates = [],
  irveStations = [],
  memoryPlaces = [],
  territory = null,
  focus = null,
  onSelectPlace,
  className = "oleole-map",
}) {
  const { t } = useI18n();

  const aggByPlace = useMemo(() => {
    const m = new Map();
    for (const a of aggregates) m.set(a.place_ref, a);
    return m;
  }, [aggregates]);

  function classLabel(classification) {
    const key = `class.${classification}`;
    const translated = t(key);
    return translated === key ? classification : translated;
  }

  return (
    <MapContainer
      center={DEFAULT_MAP_CENTER}
      zoom={DEFAULT_MAP_ZOOM}
      scrollWheelZoom
      className={className}
      style={{ height: "100%", width: "100%", minHeight: 320 }}
    >
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OSM</a>'
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
      />
      <FocusController focus={focus} />

      {irveStations.map((station) => {
        const hot = station.occupied_points > 0;
        const observed = station.known_points > 0;
        const color = hot ? "#d63131" : observed ? "#0a3fa0" : "#6b7280";
        const fill = hot ? "#fbcb1c" : observed ? "#dce8f8" : "#e5e7eb";
        return (
          <CircleMarker
            key={`irve-${station.station_id}`}
            center={[station.lat, station.lng]}
            radius={hot ? 13 : 9}
            pathOptions={{ color, fillColor: fill, fillOpacity: 0.9, weight: 2 }}
          >
            <Popup>
              <div className="oleole-popup">
                <strong>{station.name}</strong>
                <div>{t("map.irvePoints", { count: station.total_points })}</div>
                <div className="oleole-muted">
                  {t(`map.irveActivity.${station.activity_proxy}`)}
                </div>
                {station.known_points > 0 ? (
                  <div className="oleole-muted">
                    {t("map.irveObserved", {
                      known: station.known_points,
                      total: station.total_points,
                    })}
                    {station.occupied_points > 0
                      ? ` · ${t("map.irveOccupied", { count: station.occupied_points })}`
                      : ""}
                  </div>
                ) : null}
                <div className="oleole-disclaimer-sm">{t("map.irveSource")}</div>
              </div>
            </Popup>
          </CircleMarker>
        );
      })}

      {memoryPlaces.map((memory) => (
        <CircleMarker
          key={memory.id}
          center={[memory.lat, memory.lng]}
          radius={5}
          pathOptions={{
            color: "#6b21a8",
            fillColor: "#d8b4fe",
            fillOpacity: 0.8,
            weight: 1.5,
          }}
        >
          <Popup>
            <div className="oleole-popup">
              <strong>{memory.name}</strong>
              <div className="oleole-muted">
                {t("map.memoryPlace", { type: memory.type || memory.status || "lieu" })}
              </div>
              <div className="oleole-territory-link">
                <a href={memory.url} target="_blank" rel="noreferrer">
                  {t("map.livingBookMemory")}
                </a>
              </div>
              {memory.oleole_place_ref ? (
                <div className="oleole-muted">
                  {t("map.memoryLinkedCurrent", { ref: memory.oleole_place_ref })}
                </div>
              ) : null}
              <div className="oleole-disclaimer-sm">{memory.id}</div>
            </div>
          </Popup>
        </CircleMarker>
      ))}

      {places.map((p) => {
        const agg = aggByPlace.get(p.id);
        const hasPresence = Boolean(agg?.count);
        return (
          <CircleMarker
            key={p.id}
            center={[p.lat, p.lng]}
            radius={hasPresence ? radiusForCount(agg.count) : p.classification === "poi" ? 6 : 8}
            pathOptions={{
              color: hasPresence ? "#d63131" : "#1a1a1a",
              fillColor: hasPresence
                ? "#fbcb1c"
                : p.classification === "poi"
                  ? "#0a3fa0"
                  : "#fbf7f0",
              fillOpacity: hasPresence ? 0.75 : 0.55,
              weight: 2,
            }}
            eventHandlers={{
              click: () => onSelectPlace?.(p, agg || null),
            }}
          >
            <Popup>
              <div className="oleole-popup">
                <strong>{p.name}</strong>
                {p.name_co ? <div className="oleole-muted">{p.name_co}</div> : null}
                <div className="oleole-muted">{classLabel(p.classification)}</div>
                {hasPresence ? (
                  <div>
                    <div>{t("map.presenceCount", { count: agg.count })}</div>
                    <div className="oleole-disclaimer-sm">{t("map.aggregateNote")}</div>
                    {(agg.intents?.discovery || agg.intents?.social || agg.intents?.oleole) && (
                      <div className="oleole-intents">
                        {t("map.intents")}
                        {agg.intents.discovery ? ` ${t("map.intent.discovery")}` : ""}
                        {agg.intents.social ? ` ${t("map.intent.social")}` : ""}
                        {agg.intents.oleole ? ` ${t("map.intent.oleole")}` : ""}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="oleole-muted">{t("map.noPresence")}</div>
                )}
                {territory?.places?.[p.id] ? (
                  <div className="oleole-territory-link">
                    <a href={territory.places[p.id]} target="_blank" rel="noreferrer">
                      {t("map.livingBookMemory")}
                    </a>
                  </div>
                ) : null}
                {p.sources?.length ? (
                  <div className="oleole-disclaimer-sm">
                    {t("map.sources", { list: p.sources.map((s) => s.provider).join(", ") })}
                  </div>
                ) : null}
              </div>
            </Popup>
          </CircleMarker>
        );
      })}
    </MapContainer>
  );
}
