import { CONFIG } from "./config.js";

export function createEntryId() {
  return crypto.randomUUID ? crypto.randomUUID() : `id_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export function migrateEntry(raw) {
  return {
    id: raw.id || createEntryId(),
    schemaVersion: CONFIG.schemaVersion,
    date: raw.date || new Date().toISOString().slice(0, 10),
    timeBucket: raw.timeBucket || "",
    sessionType: raw.sessionType || "partnered",
    initiator: raw.initiator || "",
    protection: raw.protection || "",
    location: raw.location || "",
    positions: Array.isArray(raw.positions) ? raw.positions : [],
    foreplay: Array.isArray(raw.foreplay) ? raw.foreplay : [],
    props: Array.isArray(raw.props) ? raw.props : [],
    style: Array.isArray(raw.style) ? raw.style : [],
    energy: Array.isArray(raw.energy) ? raw.energy.slice(0, CONFIG.maxEnergySelections) : [],
    orgasmsSelf: raw.orgasmsSelf ?? "",
    orgasmsPartner: raw.orgasmsPartner ?? "",
    enjoymentSelf: raw.enjoymentSelf ?? "",
    enjoymentPartner: raw.enjoymentPartner ?? "",
    isBackfill: Boolean(raw.isBackfill),
    notes: raw.notes || ""
  };
}

export function loadEntries() {
  try {
    const parsed = JSON.parse(localStorage.getItem(CONFIG.storageKey) || "[]");
    return Array.isArray(parsed) ? parsed.map(migrateEntry) : [];
  } catch {
    return [];
  }
}

export function saveEntries(entries) {
  localStorage.setItem(CONFIG.storageKey, JSON.stringify(entries));
}

export function mergeEntriesById(existing, incoming) {
  const map = new Map(existing.map((e) => [e.id, e]));
  for (const item of incoming) {
    const migrated = migrateEntry(item);
    map.set(migrated.id, migrated);
  }
  return Array.from(map.values()).sort((a, b) => b.date.localeCompare(a.date));
}

export function setLastExportDate(iso = new Date().toISOString()) {
  localStorage.setItem(CONFIG.metaKey, JSON.stringify({ lastExport: iso }));
}

export function getLastExportDate() {
  try {
    return JSON.parse(localStorage.getItem(CONFIG.metaKey) || "{}").lastExport || null;
  } catch {
    return null;
  }
}
