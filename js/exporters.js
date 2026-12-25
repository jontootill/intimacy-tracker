import { setLastExportDate } from "./storage.js";

const CSV_HEADERS = [
  "id",
  "schema_version",
  "date",
  "time_bucket",
  "session_type",
  "initiator",
  "protection",
  "location",
  "positions_pipe",
  "foreplay_pipe",
  "props_pipe",
  "style_pipe",
  "energy_pipe",
  "orgasms_self",
  "orgasms_partner",
  "enjoyment_self",
  "enjoyment_partner",
  "is_backfill",
  "notes"
];

function escapeCsv(value) {
  const str = value === null || value === undefined ? "" : String(value);
  const needsQuotes = /[",\n\r]/.test(str);
  const escaped = str.replace(/"/g, '""');
  return needsQuotes ? `"${escaped}"` : escaped;
}

export function entriesToCsv(entries, { includeNotes = true } = {}) {
  const headers = includeNotes ? CSV_HEADERS : CSV_HEADERS.filter((h) => h !== "notes");
  const rows = entries.map((e) => {
    const record = {
      id: e.id,
      schema_version: e.schemaVersion,
      date: e.date,
      time_bucket: e.timeBucket,
      session_type: e.sessionType,
      initiator: e.initiator,
      protection: e.protection,
      location: Array.isArray(e.location) ? e.location.join("|") : (e.location || ""),
      positions_pipe: (e.positions || []).join("|"),
      foreplay_pipe: (e.foreplay || []).join("|"),
      props_pipe: (e.props || []).join("|"),
      style_pipe: (e.style || []).join("|"),
      energy_pipe: (e.energy || []).join("|"),
      orgasms_self: e.orgasmsSelf,
      orgasms_partner: e.orgasmsPartner,
      enjoyment_self: e.enjoymentSelf,
      enjoyment_partner: e.enjoymentPartner,
      is_backfill: e.isBackfill ? "true" : "false",
      notes: e.notes
    };
    return headers.map((h) => escapeCsv(record[h])).join(",");
  });

  return "\uFEFF" + [headers.join(","), ...rows].join("\r\n");
}

export function downloadFile(content, filename, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
  setLastExportDate();
}

export function exportJsonBackup(entries) {
  const stamp = new Date().toISOString().slice(0, 10);
  downloadFile(JSON.stringify(entries, null, 2), `tracker-backup-${stamp}.json`, "application/json");
}

export function exportCsvLedger(entries, { includeNotes = true } = {}) {
  const stamp = new Date().toISOString().slice(0, 10);
  const suffix = includeNotes ? "full" : "metrics";
  downloadFile(entriesToCsv(entries, { includeNotes }), `tracker-${suffix}-${stamp}.csv`, "text/csv;charset=utf-8;");
}
