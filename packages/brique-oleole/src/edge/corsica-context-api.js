/* eslint-env deno */
/**
 * Shared Corsica territorial-context endpoint.
 *
 * The request carries only a coarse foreground coordinate or a public place
 * centre. It creates no identity, cookie, presence claim, or location record.
 */

import { isCorsicaCoordinate } from "../lib/context-location.js";

const OPEN_METEO_URL = "https://api.open-meteo.com/v1/forecast";
const AGENDA_URL = "https://agenda.corsica/flux/corte.ics";
const EDF_URL = "https://opendata-corse.edf.fr/data-fair/api/v1/datasets/ecorsicawatt/lines";
const EDF_TTL_MS = 15 * 60 * 1000;
const MOBILITY_URL =
  "https://ctc.plateforme-2cloud.com/api/gtfsrt/2.0/tripupdates/CTC-2298-2048-0876/bin";
const MOBILITY_TTL_MS = 2 * 60 * 1000;
const AGENDA_TTL_MS = 15 * 60 * 1000;
let agendaCache = { fetched_at: 0, items: null };
let energyCache = { fetched_at: 0, observation: null };
let mobilityCache = { fetched_at: 0, observation: null };

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "Access-Control-Allow-Headers": "Content-Type",
      "Access-Control-Allow-Methods": "GET, OPTIONS",
    },
  });
}

function numberParam(params, key) {
  const value = Number(params.get(key));
  return Number.isFinite(value) ? value : null;
}

async function fetchCorsicaEnergy(now = new Date()) {
  const age = Date.now() - energyCache.fetched_at;
  if (energyCache.observation && age < EDF_TTL_MS) return energyCache.observation;
  const start = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  const end = new Date(now.getTime() + 2 * 60 * 60 * 1000);
  const qs = `dateheure:[${start.toISOString().slice(0, 10)} TO ${end.toISOString().slice(0, 10)}]`;
  const url = new URL(EDF_URL);
  url.searchParams.set("size", "96");
  url.searchParams.set("sort", "-dateheure");
  url.searchParams.set("qs", qs);
  url.searchParams.set(
    "select",
    "dateheure,signal,signal_horaire_couleur,signal_horaire_taux_recharge_conseille"
  );
  const response = await fetch(url, { headers: { Accept: "application/json" } });
  if (!response.ok) throw new Error(`edf_${response.status}`);
  const payload = await response.json();
  const rows = Array.isArray(payload.results) ? payload.results : [];
  const nowMs = now.getTime();
  const candidates = rows
    .map((row) => ({ ...row, timestamp_ms: Date.parse(row.dateheure) }))
    .filter((row) => Number.isFinite(row.timestamp_ms) && row.timestamp_ms <= nowMs)
    .sort((a, b) => b.timestamp_ms - a.timestamp_ms);
  const latest = candidates[0];
  if (!latest) return null;
  const observation = {
    status: "available",
    value: latest.signal_horaire_couleur || latest.signal,
    signal: latest.signal,
    color: latest.signal_horaire_couleur || null,
    recharge_percent: latest.signal_horaire_taux_recharge_conseille ?? null,
    observed_at: latest.dateheure,
    scope: "Corse",
    resolution: "regional",
    epistemic_type: "observation",
    source: {
      provider: "EDF Corse / eCorsicaWatt",
      url: "https://opendata-corse.edf.fr/datasets/ecorsicawatt",
      api: EDF_URL,
      licence: "Licence Ouverte / Open Licence 2.0",
    },
  };
  energyCache = { fetched_at: Date.now(), observation };
  return observation;
}

function readProtoVarint(bytes, offset) {
  let value = 0n;
  let shift = 0n;
  let i = offset;
  while (i < bytes.length) {
    const b = bytes[i++];
    value |= BigInt(b & 0x7f) << shift;
    if (!(b & 0x80)) return { value, offset: i };
    shift += 7n;
    if (shift > 63n) break;
  }
  return { value: 0n, offset: bytes.length };
}

function skipProto(bytes, wire, offset) {
  if (wire === 0) return readProtoVarint(bytes, offset).offset;
  if (wire === 1) return Math.min(bytes.length, offset + 8);
  if (wire === 2) {
    const length = readProtoVarint(bytes, offset);
    return Math.min(bytes.length, length.offset + Number(length.value));
  }
  if (wire === 5) return Math.min(bytes.length, offset + 4);
  return bytes.length;
}

function inspectGtfsRtFeed(buffer) {
  const bytes = new Uint8Array(buffer);
  let offset = 0;
  let headerTimestamp = null;
  let entityCount = 0;
  while (offset < bytes.length) {
    const key = readProtoVarint(bytes, offset);
    offset = key.offset;
    const field = Number(key.value >> 3n);
    const wire = Number(key.value & 7n);
    if (field === 1 && wire === 2) {
      const length = readProtoVarint(bytes, offset);
      offset = length.offset + Number(length.value);
      continue;
    }
    if (field === 2 && wire === 2) {
      entityCount += 1;
    }
    if (field === 1 && wire === 0) {
      const value = readProtoVarint(bytes, offset);
      offset = value.offset;
      continue;
    }
    offset = skipProto(bytes, wire, offset);
  }
  // The GTFS-RT FeedHeader timestamp is nested in field 1; parse it separately.
  offset = 0;
  while (offset < bytes.length && headerTimestamp === null) {
    const key = readProtoVarint(bytes, offset);
    offset = key.offset;
    const field = Number(key.value >> 3n);
    const wire = Number(key.value & 7n);
    if (field === 1 && wire === 2) {
      const length = readProtoVarint(bytes, offset);
      const end = length.offset + Number(length.value);
      let inner = length.offset;
      while (inner < end) {
        const innerKey = readProtoVarint(bytes, inner);
        inner = innerKey.offset;
        const innerField = Number(innerKey.value >> 3n);
        const innerWire = Number(innerKey.value & 7n);
        if (innerField === 3 && innerWire === 0) {
          const timestamp = readProtoVarint(bytes, inner);
          headerTimestamp = Number(timestamp.value) * 1000;
          break;
        }
        inner = skipProto(bytes, innerWire, inner);
      }
      offset = end;
      continue;
    }
    offset = skipProto(bytes, wire, offset);
  }
  return {
    bytes: bytes.length,
    entity_count: entityCount,
    observed_at: headerTimestamp ? new Date(headerTimestamp).toISOString() : null,
  };
}

async function fetchCorsicaMobility(now = new Date()) {
  const age = Date.now() - mobilityCache.fetched_at;
  if (mobilityCache.observation && age < MOBILITY_TTL_MS) return mobilityCache.observation;
  const response = await fetch(MOBILITY_URL, { headers: { Accept: "application/octet-stream" } });
  if (!response.ok) throw new Error(`mobility_${response.status}`);
  const parsed = inspectGtfsRtFeed(await response.arrayBuffer());
  const observation = {
    status: "available",
    scope: "Corse",
    resolution: "regional",
    epistemic_type: "observation",
    realtime: true,
    feed_entities: parsed.entity_count,
    observed_at: parsed.observed_at,
    fetched_at: now.toISOString(),
    source: {
      provider: "Via Strada / Collectivité de Corse",
      url: "https://transport.data.gouv.fr/datasets/gtfs-transport-via-strada",
      api: MOBILITY_URL,
      format: "GTFS-RT trip updates",
      licence: "Licence Ouverte / Open Licence 2.0",
    },
  };
  mobilityCache = { fetched_at: Date.now(), observation };
  return observation;
}

function unfoldIcs(text) {
  return text.replace(/\r?\n[ \t]/g, "");
}

function unescapeIcs(value = "") {
  return value
    .replace(/\\n/g, "\n")
    .replace(/\\,/g, ",")
    .replace(/\\;/g, ";")
    .replace(/\\\\/g, "\\");
}

function parseIcsDate(value = "") {
  const clean = value.trim();
  if (/^\d{8}$/.test(clean)) {
    const y = Number(clean.slice(0, 4));
    const m = Number(clean.slice(4, 6)) - 1;
    const d = Number(clean.slice(6, 8));
    return Date.UTC(y, m, d);
  }
  const match = clean.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z)?$/);
  if (!match) return NaN;
  const [, y, mo, d, h, mi, sec, z] = match;
  if (z) return Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi), Number(sec));
  // agenda.corsica publishes Europe/Paris local times. The one-hour/two-hour
  // DST distinction is derived from the calendar date without inventing a
  // source timestamp.
  const utc = new Date(
    Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi), Number(sec))
  );
  const month = Number(mo);
  const dst = month >= 4 && month <= 9;
  return utc.getTime() - (dst ? 2 : 1) * 60 * 60 * 1000;
}

function parseCorteIcs(text) {
  const events = [];
  const blocks = unfoldIcs(text)
    .split(/BEGIN:VEVENT\r?\n/)
    .slice(1);
  for (const raw of blocks) {
    const block = raw.split(/\r?\nEND:VEVENT/, 1)[0];
    const values = {};
    for (const line of block.split(/\r?\n/)) {
      const idx = line.indexOf(":");
      if (idx < 0) continue;
      const key = line.slice(0, idx).split(";", 1)[0];
      values[key] = unescapeIcs(line.slice(idx + 1));
    }
    if (!values.SUMMARY || !values.DTSTART) continue;
    events.push({
      title: values.SUMMARY,
      url: values.URL || "https://agenda.corsica/sortir/corte",
      start: values.DTSTART,
      end: values.DTEND || values.DTSTART,
      venue: values.LOCATION || null,
      category: values.CATEGORIES || null,
      source: "agenda.corsica",
      start_ms: parseIcsDate(values.DTSTART),
      end_ms: parseIcsDate(values.DTEND || values.DTSTART),
    });
  }
  return events;
}

async function fetchCorteEvents(now = new Date()) {
  const age = Date.now() - agendaCache.fetched_at;
  if (agendaCache.items && age < AGENDA_TTL_MS) return agendaCache.items;
  const response = await fetch(AGENDA_URL, {
    headers: { Accept: "text/calendar" },
  });
  if (!response.ok) throw new Error(`agenda_${response.status}`);
  const feed = await response.text();
  const currentMs = now.getTime();
  const horizonMs = currentMs + 7 * 24 * 60 * 60 * 1000;
  const items = parseCorteIcs(feed)
    .filter((item) => Number.isFinite(item.start_ms))
    .filter((item) => item.end_ms >= currentMs && item.start_ms <= horizonMs)
    .sort((a, b) => a.start_ms - b.start_ms)
    .slice(0, 8)
    .map(({ start_ms, end_ms, ...item }) => item);
  agendaCache = { fetched_at: Date.now(), items };
  return items;
}

function weatherCode(code) {
  const labels = {
    0: "clear",
    1: "mostly-clear",
    2: "partly-cloudy",
    3: "overcast",
    45: "fog",
    48: "rime-fog",
    51: "light-drizzle",
    53: "drizzle",
    55: "heavy-drizzle",
    61: "light-rain",
    63: "rain",
    65: "heavy-rain",
    71: "light-snow",
    73: "snow",
    75: "heavy-snow",
    80: "rain-showers",
    81: "rain-showers",
    82: "heavy-showers",
    95: "thunderstorm",
    96: "thunderstorm-hail",
    99: "heavy-thunderstorm-hail",
  };
  return labels[code] || "unknown";
}

export default async function handler(req) {
  if (req.method === "OPTIONS") return json({ ok: true });
  if (req.method !== "GET") return json({ error: "method_not_allowed" }, 405);

  const url = new URL(req.url);
  const lat = numberParam(url.searchParams, "lat");
  const lng = numberParam(url.searchParams, "lng");
  if (!isCorsicaCoordinate(lat, lng)) {
    return json({ error: "corsica_location_required" }, 400);
  }

  const upstream = new URL(OPEN_METEO_URL);
  upstream.searchParams.set("latitude", String(lat));
  upstream.searchParams.set("longitude", String(lng));
  upstream.searchParams.set(
    "current",
    "temperature_2m,apparent_temperature,weather_code,wind_speed_10m"
  );
  upstream.searchParams.set("timezone", "Europe/Paris");

  try {
    const [weatherResult, eventsResult, energyResult, mobilityResult] = await Promise.allSettled([
      fetch(upstream, { headers: { Accept: "application/json" } }),
      fetchCorteEvents(),
      fetchCorsicaEnergy(),
      fetchCorsicaMobility(),
    ]);
    if (weatherResult.status !== "fulfilled" || !weatherResult.value.ok) {
      return json({ error: "atmosphere_source_unavailable" }, 503);
    }
    const source = await weatherResult.value.json();
    const current = source.current;
    if (!current) return json({ error: "atmosphere_source_unavailable" }, 503);
    const events = eventsResult.status === "fulfilled" ? eventsResult.value : [];
    const energy = energyResult.status === "fulfilled" ? energyResult.value : null;
    const mobility = mobilityResult.status === "fulfilled" ? mobilityResult.value : null;
    if (eventsResult.status === "rejected")
      console.error("Agenda source unavailable", { message: eventsResult.reason?.message });
    if (energyResult.status === "rejected")
      console.error("EDF source unavailable", { message: energyResult.reason?.message });
    if (mobilityResult.status === "rejected")
      console.error("Mobility source unavailable", { message: mobilityResult.reason?.message });
    return json({
      ok: true,
      context: {
        location: { lat, lng, precision: url.searchParams.get("precision") || "coarse" },
        atmosphere: {
          epistemic_type: "observation",
          observed_at: current.time,
          fetched_at: new Date().toISOString(),
          freshness: "live",
          values: {
            temperature_c: current.temperature_2m,
            apparent_temperature_c: current.apparent_temperature,
            wind_kmh: current.wind_speed_10m,
            condition: weatherCode(current.weather_code),
          },
          source: {
            provider: "Open-Meteo",
            url: "https://open-meteo.com/",
            licence: "CC BY 4.0",
            note: "Prototype source; availability and terms must be reviewed before a public-scale release.",
          },
        },
        mobility: mobility || { status: "unknown", reason: "source_unavailable", scope: "Corse" },
        energy: energy || { status: "unknown", reason: "source_unavailable", scope: "Corse" },
        charging: { status: "unknown", reason: "irve_source_not_connected" },
        events: {
          status: events.length ? "available" : "none",
          count: events.length,
          scope: "municipality",
          window: "next_7_days",
          items: events,
          source: { provider: "agenda.corsica", url: AGENDA_URL },
        },
      },
    });
  } catch (error) {
    console.error("Corsica context source failed", { message: error?.message });
    return json({ error: "territorial_context_source_unavailable" }, 503);
  }
}
