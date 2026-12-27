import { CONFIG } from "./config.js";
import { loadEntries, saveEntries, mergeEntriesById, createEntryId, getLastExportDate } from "./storage.js";
import { exportJsonBackup, exportCsvLedger } from "./exporters.js";
import {
  renderHeatmap,
  renderVariableChart,
  renderVariableTrendChart,
  renderDayOfMonthChart,
  renderMonthOfYearChart,
  resetTrendChartVisibility,
  renderCalendar,
  renderSummaryStats
} from "./charts.js";

const DEFAULT_PERIODS = [
  { id: "7d", label: "7 days" },
  { id: "28d", label: "28 days" },
  { id: "3m", label: "3 months" },
  { id: "6m", label: "6 months" },
  { id: "year", label: "This year" },
  { id: "all", label: "All time" }
];

const TIME_BUCKET_MAP = {
  "early morning": "Early Morning",
  "early_morning": "Early Morning",
  "morning": "Morning",
  "afternoon": "Afternoon",
  "evening": "Evening",
  "late night": "Late Night",
  "late_night": "Late Night"
};

function normalizeTimeBucket(val) {
  const raw = String(val || "").trim();
  if (!raw) return "";
  return TIME_BUCKET_MAP[raw.toLowerCase()] || raw;
}

function getLocalIsoToday(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

const now = new Date();
let entries = loadEntries();
let selectedEntryId = null;
let editingEntryId = null;
let activeTab = "log";
let calYear = now.getFullYear();
let calMonth = now.getMonth();
let selectedCalendarDate = null;

const selectedYearsByScope = {
  summary: [],
  heatmap: [],
  explorer: [],
  dom: [],
  moy: []
};

const state = {
  sessionType: "partnered",
  timeBucket: CONFIG.timeBuckets[3],
  initiator: "Mutual",
  protection: "Condom",
  location: [CONFIG.locationOptions[0]],
  positions: [],
  foreplay: [],
  props: [],
  style: [],
  energy: [],
  orgasmsSelf: "",
  orgasmsPartner: "",
  enjoymentSelf: "",
  enjoymentPartner: ""
};

const $ = (sel) => document.querySelector(sel);

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function getPeriodOptions() {
  const base = Array.isArray(CONFIG.chartPeriods) && CONFIG.chartPeriods.length > 0
    ? CONFIG.chartPeriods
    : DEFAULT_PERIODS;
  const extras = [
    { id: "years", label: "Calendar years" },
    { id: "custom", label: "Custom dates" }
  ];
  const merged = [...base];
  for (const extra of extras) {
    if (!merged.some((p) => p.id === extra.id)) {
      merged.push(extra);
    }
  }
  return merged;
}

function populatePeriodSelects() {
  const periods = getPeriodOptions();
  const configs = [
    { sel: "#heatmapPeriod", fallback: "28d" },
    { sel: "#explorerPeriod", fallback: "28d" },
    { sel: "#dayOfMonthPeriod", fallback: "all" },
    { sel: "#monthOfYearPeriod", fallback: "all" }
  ];

  for (const { sel, fallback } of configs) {
    const select = $(sel);
    if (!select) continue;
    const previous = select.value;
    select.innerHTML = periods
      .map((p) => `<option value="${p.id}">${p.label}</option>`)
      .join("");
    if (previous && periods.some((p) => p.id === previous)) {
      select.value = previous;
    } else if (periods.some((p) => p.id === fallback)) {
      select.value = fallback;
    } else if (periods.some((p) => p.id === "28d")) {
      select.value = "28d";
    }
    select.removeEventListener("change", refreshDashboard);
    select.addEventListener("change", refreshDashboard);
  }
}

function getAvailableYears(allEntries, nowDate = new Date()) {
  const years = new Set([String(nowDate.getFullYear())]);
  for (const e of allEntries || []) {
    const match = String(e?.date || "").match(/^(\d{4})-\d{2}-\d{2}$/);
    if (match) years.add(match[1]);
  }
  return [...years].sort((a, b) => b.localeCompare(a));
}

function renderYearPills(container, scopeKey, allEntries, onChange) {
  if (!container) return;
  const available = getAvailableYears(allEntries);
  const chosen = selectedYearsByScope[scopeKey] || [];

  container.innerHTML = "";
  for (const yr of available) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "chip year-pill";
    const active = chosen.includes(yr);
    btn.setAttribute("aria-pressed", String(active));
    btn.textContent = `'${yr.slice(2)}`;
    btn.title = yr;
    btn.addEventListener("click", () => {
      selectedYearsByScope[scopeKey] = active
        ? chosen.filter((y) => y !== yr)
        : [...chosen, yr].sort();
      onChange?.();
    });
    container.appendChild(btn);
  }

  if (chosen.length > 0) {
    const clearBtn = document.createElement("button");
    clearBtn.type = "button";
    clearBtn.className = "chip year-pill-clear";
    clearBtn.textContent = "Clear";
    clearBtn.addEventListener("click", () => {
      selectedYearsByScope[scopeKey] = [];
      onChange?.();
    });
    container.appendChild(clearBtn);
  }
}

function setActiveTab(tab) {
  activeTab = tab;
  document.querySelectorAll(".tab-btn").forEach((btn) => {
    btn.setAttribute("aria-selected", String(btn.dataset.tab === tab));
  });
  document.querySelectorAll("[data-view]").forEach((el) => {
    el.hidden = el.dataset.view !== tab;
  });
  if (tab === "charts") {
    refreshDashboard();
  }
}

function resetEditMode({ switchToCharts = false } = {}) {
  editingEntryId = null;

  const submitBtn = $("#entryForm button[type='submit']");
  if (submitBtn) submitBtn.textContent = "Save Entry";

  $("#cancelEditBtn")?.remove();

  if ($("#entryDate")) {
    $("#entryDate").value = getLocalIsoToday();
  }
  if ($("#notesInput")) $("#notesInput").value = "";
  if ($("#backfillToggle")) $("#backfillToggle").checked = false;

  state.sessionType = "partnered";
  state.timeBucket = CONFIG.timeBuckets[3];
  state.initiator = "Mutual";
  state.protection = CONFIG.protectionOptions[0] || "Condom";
  state.location = [CONFIG.locationOptions[0]];
  state.positions = [];
  state.foreplay = [];
  state.props = [];
  state.style = [];
  state.energy = [];
  state.orgasmsSelf = "";
  state.orgasmsPartner = "";
  state.enjoymentSelf = "";
  state.enjoymentPartner = "";

  renderForm();
  if (switchToCharts) {
    setActiveTab("charts");
  }
}

function renderChips(container, options, selectedList, { max = Infinity, onChange }) {
  if (!container) return;
  container.innerHTML = "";
  for (const opt of options) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "chip";
    const active = selectedList.includes(opt);
    btn.setAttribute("aria-pressed", String(active));
    btn.textContent = opt;
    btn.addEventListener("click", () => {
      if (max === 1) {
        selectedList.splice(0, selectedList.length, opt);
      } else if (active) {
        selectedList.splice(selectedList.indexOf(opt), 1);
      } else if (selectedList.length < max) {
        selectedList.push(opt);
      }
      onChange?.(opt);
      renderForm();
    });
    container.appendChild(btn);
  }
}

function renderOptionalSingleChips(container, options, currentValue, onSelect) {
  if (!container) return;
  container.innerHTML = "";
  for (const opt of options) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "chip";
    const active = String(currentValue) === String(opt);
    btn.setAttribute("aria-pressed", String(active));
    btn.textContent = opt;
    btn.addEventListener("click", () => {
      onSelect(active ? "" : String(opt));
      renderForm();
    });
    container.appendChild(btn);
  }
}

function renderStarRating(container, currentValue, onSelect) {
  if (!container) return;
  const selected = Number(currentValue) || 0;
  container.innerHTML = "";

  for (let n = 1; n <= 5; n++) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "star-btn";
    btn.setAttribute("role", "radio");
    btn.setAttribute("aria-checked", String(n <= selected));
    btn.setAttribute("aria-label", `${n} out of 5 stars`);
    btn.textContent = n <= selected ? "★" : "☆";
    btn.addEventListener("click", () => {
      onSelect(selected === n ? "" : String(n));
      renderForm();
    });
    container.appendChild(btn);
  }
}

function getEffectiveHiddenFields(sessionType) {
  const hidden = new Set(CONFIG.hiddenFieldsByType[sessionType] || []);
  if (sessionType === "partnered" || sessionType === "mutual_solo") {
    hidden.delete("protection");
  }
  return hidden;
}

function applyVisibilityRules() {
  const hidden = getEffectiveHiddenFields(state.sessionType);

  document.querySelectorAll("[data-field]").forEach((el) => {
    const field = el.dataset.field;
    const isHidden = hidden.has(field);
    el.hidden = isHidden;
    if (isHidden && field === "protection") {
      state.protection = "";
    }
  });

  if (!hidden.has("protection") && !state.protection) {
    state.protection = CONFIG.protectionOptions[0] || "Condom";
  }
}

function renderForm() {
  const currentTypeLabel = CONFIG.sessionTypes.find((t) => t.id === state.sessionType)?.label;

  renderChips($("#sessionTypeChips"), CONFIG.sessionTypes.map((t) => t.label), [currentTypeLabel], {
    max: 1,
    onChange: (label) => {
      const found = CONFIG.sessionTypes.find((t) => t.label === label);
      if (found) {
        state.sessionType = found.id;
        state.positions = [];
      }
    }
  });

  renderChips($("#timeBucketChips"), CONFIG.timeBuckets, [state.timeBucket], {
    max: 1,
    onChange: (opt) => { state.timeBucket = opt; }
  });

  renderChips($("#initiatorChips"), CONFIG.initiatorOptions, [state.initiator], {
    max: 1,
    onChange: (opt) => { state.initiator = opt; }
  });

  renderChips($("#protectionChips"), CONFIG.protectionOptions, [state.protection], {
    max: 1,
    onChange: (opt) => { state.protection = opt; }
  });

  renderChips($("#locationChips"), CONFIG.locationOptions, state.location, {});

  renderOptionalSingleChips($("#orgasmsSelfChips"), ["0", "1", "2", "3"], state.orgasmsSelf, (val) => {
    state.orgasmsSelf = val;
  });
  renderOptionalSingleChips($("#orgasmsPartnerChips"), ["0", "1", "2", "3"], state.orgasmsPartner, (val) => {
    state.orgasmsPartner = val;
  });

  renderStarRating($("#enjoymentSelfStars"), state.enjoymentSelf, (val) => {
    state.enjoymentSelf = val;
  });
  renderStarRating($("#enjoymentPartnerStars"), state.enjoymentPartner, (val) => {
    state.enjoymentPartner = val;
  });

  const posPool = CONFIG.positionsByType[state.sessionType] || CONFIG.positionsByType.partnered;
  renderChips($("#positionChips"), posPool, state.positions, {});
  renderChips($("#foreplayChips"), CONFIG.foreplayOptions, state.foreplay, {});
  renderChips($("#propsChips"), CONFIG.propsOptions, state.props, {});

  if (CONFIG.styleOptions && $("#styleChips")) {
    renderChips($("#styleChips"), CONFIG.styleOptions, state.style, {});
  }

  renderChips($("#energyChips"), CONFIG.energyOptions, state.energy, {
    max: CONFIG.maxEnergySelections
  });

  applyVisibilityRules();
}

function sortedEntries() {
  return [...entries].sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));
}

function renderEntryDetail() {
  const detail = $("#entryDetail");
  if (!detail) return;

  const entry = entries.find((e) => e.id === selectedEntryId);
  if (!entry) {
    detail.hidden = true;
    detail.innerHTML = "";
    return;
  }

  const fmtList = (arr) => (Array.isArray(arr) && arr.length ? arr.join(", ") : "—");
  const fmtVal = (v) => (v === "" || v === null || v === undefined ? "—" : v);
  const typeLabel = CONFIG.sessionTypes.find((t) => t.id === entry.sessionType)?.label || entry.sessionType;

  detail.hidden = false;
  detail.innerHTML = `
    <div class="card-head">
      <h3>Entry Details</h3>
      <div class="actions">
        <button type="button" id="editSelectedEntryBtn">Edit Entry</button>
        <button type="button" id="deleteSelectedEntryBtn">Delete Entry</button>
        <button type="button" id="closeEntryDetailBtn">Close</button>
      </div>
    </div>
    <div class="entry-detail-grid">
      <div><strong>Date:</strong> ${escapeHtml(fmtVal(entry.date))}</div>
      <div><strong>Time:</strong> ${escapeHtml(fmtVal(entry.timeBucket))}</div>
      <div><strong>Type:</strong> ${escapeHtml(fmtVal(typeLabel))}</div>
      <div><strong>Initiator:</strong> ${escapeHtml(fmtVal(entry.initiator))}</div>
      <div><strong>Protection:</strong> ${escapeHtml(fmtVal(entry.protection))}</div>
      <div><strong>Location:</strong> ${escapeHtml(Array.isArray(entry.location) ? fmtList(entry.location) : fmtVal(entry.location))}</div>
      <div><strong>Positions:</strong> ${escapeHtml(fmtList(entry.positions))}</div>
      <div><strong>Foreplay:</strong> ${escapeHtml(fmtList(entry.foreplay))}</div>
      <div><strong>Props:</strong> ${escapeHtml(fmtList(entry.props))}</div>
      <div><strong>Style:</strong> ${escapeHtml(fmtList(entry.style))}</div>
      <div><strong>Energy:</strong> ${escapeHtml(fmtList(entry.energy))}</div>
      <div><strong>Orgasms (self / partner):</strong> ${escapeHtml(fmtVal(entry.orgasmsSelf))} / ${escapeHtml(fmtVal(entry.orgasmsPartner))}</div>
      <div><strong>Enjoyment (self / partner):</strong> ${escapeHtml(fmtVal(entry.enjoymentSelf))} / ${escapeHtml(fmtVal(entry.enjoymentPartner))}</div>
      <div><strong>Backfill:</strong> ${entry.isBackfill ? "Yes" : "No"}</div>
      <div><strong>ID:</strong> <code>${escapeHtml(entry.id)}</code></div>
    </div>
    <div class="entry-detail-notes"><strong>Notes:</strong> ${escapeHtml(entry.notes || "—")}</div>
  `;

  $("#closeEntryDetailBtn")?.addEventListener("click", () => {
    selectedEntryId = null;
    renderEntryList();
    renderEntryDetail();
  });

  $("#editSelectedEntryBtn")?.addEventListener("click", () => {
    editingEntryId = entry.id;

    if ($("#entryDate")) $("#entryDate").value = entry.date || "";
    if ($("#notesInput")) $("#notesInput").value = entry.notes || "";
    if ($("#backfillToggle")) $("#backfillToggle").checked = Boolean(entry.isBackfill);

    state.sessionType = entry.sessionType || "partnered";
    state.timeBucket = entry.timeBucket || CONFIG.timeBuckets[3];
    state.initiator = entry.initiator || "Mutual";
    state.protection = entry.protection || "None";
    state.location = Array.isArray(entry.location)
      ? [...entry.location]
      : (entry.location ? [entry.location] : []);
    state.positions = Array.isArray(entry.positions) ? [...entry.positions] : [];
    state.foreplay = Array.isArray(entry.foreplay) ? [...entry.foreplay] : [];
    state.props = Array.isArray(entry.props) ? [...entry.props] : [];
    state.style = Array.isArray(entry.style) ? [...entry.style] : [];
    state.energy = Array.isArray(entry.energy) ? [...entry.energy] : [];
    state.orgasmsSelf = entry.orgasmsSelf ?? "";
    state.orgasmsPartner = entry.orgasmsPartner ?? "";
    state.enjoymentSelf = entry.enjoymentSelf ?? "";
    state.enjoymentPartner = entry.enjoymentPartner ?? "";

    const submitBtn = $("#entryForm button[type='submit']");
    if (submitBtn) submitBtn.textContent = "Save Changes";

    if (submitBtn && !$("#cancelEditBtn")) {
      const cancelBtn = document.createElement("button");
      cancelBtn.type = "button";
      cancelBtn.id = "cancelEditBtn";
      cancelBtn.textContent = "Cancel Edit";
      cancelBtn.addEventListener("click", () => resetEditMode({ switchToCharts: true }));
      submitBtn.insertAdjacentElement("afterend", cancelBtn);
    }

    renderForm();
    setActiveTab("log");
    window.scrollTo({ top: 0, behavior: "smooth" });
  });

  $("#deleteSelectedEntryBtn")?.addEventListener("click", () => {
    entries = entries.filter((e) => e.id !== entry.id);
    saveEntries(entries);
    selectedEntryId = null;
    refreshDashboard();
  });
}

function renderEntryList() {
  const list = $("#entryList");
  const countEl = $("#entryCountStatus");
  if (!list) return;

  const ordered = sortedEntries();
  if (countEl) {
    countEl.textContent = `${ordered.length} ${ordered.length === 1 ? "entry" : "entries"}`;
  }

  if (ordered.length === 0) {
    list.innerHTML = `<p class="status">No entries logged yet.</p>`;
    renderEntryDetail();
    return;
  }

  list.innerHTML = ordered
    .map((e) => {
      const selected = e.id === selectedEntryId;
      const typeLabel = CONFIG.sessionTypes.find((t) => t.id === e.sessionType)?.label || e.sessionType;
      const tags = [
        ...(e.positions || []),
        ...(e.foreplay || []),
        ...(e.props || []),
        ...(e.style || []),
        ...(e.energy || [])
      ];
      const summary = tags.length ? tags.slice(0, 5).join(" · ") : "No tags";
      const backfillBadge = e.isBackfill ? " · Backfill" : "";

      return `
        <button type="button" class="entry-item" role="listitem" data-entry-id="${escapeHtml(e.id)}" aria-selected="${selected}">
          <div class="entry-item-meta">
            <span>${escapeHtml(e.date || "No date")} · ${escapeHtml(typeLabel)}</span>
            <span>${escapeHtml(e.timeBucket || "")}${escapeHtml(backfillBadge)}</span>
          </div>
          <div class="entry-item-sub">${escapeHtml(summary)}${e.notes ? " · Has notes" : ""}</div>
        </button>
      `;
    })
    .join("");

  list.querySelectorAll("[data-entry-id]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const id = btn.dataset.entryId;
      selectedEntryId = selectedEntryId === id ? null : id;
      renderEntryList();
      renderEntryDetail();
    });
  });

  renderEntryDetail();
}

function renderCalendarSection() {
  const label = $("#calMonthLabel");
  if (label) {
    label.textContent = new Date(calYear, calMonth, 1).toLocaleDateString("en-GB", {
      month: "long",
      year: "numeric"
    });
  }

  renderCalendar($("#calendarGrid"), entries, {
    year: calYear,
    month: calMonth,
    selectedDate: selectedCalendarDate,
    onSelectDate: (iso) => {
      selectedCalendarDate = selectedCalendarDate === iso ? null : iso;
      renderCalendarSection();
    }
  });

  const panel = $("#calendarDayPanel");
  if (!panel) return;
  if (!selectedCalendarDate) {
    panel.hidden = true;
    panel.innerHTML = "";
    return;
  }

  const dayEntries = entries.filter((e) => e.date === selectedCalendarDate);
  panel.hidden = false;
  panel.innerHTML = `
    <div class="card-head">
      <strong>${escapeHtml(selectedCalendarDate)} (${dayEntries.length})</strong>
      <button type="button" id="clearCalendarDayBtn">Clear</button>
    </div>
    ${
      dayEntries.length === 0
        ? `<p class="status">Nothing logged on this date.</p>`
        : dayEntries
            .map((e) => {
              const typeLabel = CONFIG.sessionTypes.find((t) => t.id === e.sessionType)?.label || e.sessionType;
              return `<button type="button" class="entry-item" data-jump-id="${escapeHtml(e.id)}">
                <div class="entry-item-meta"><span>${escapeHtml(typeLabel)}</span><span>${escapeHtml(e.timeBucket || "")}</span></div>
                <div class="entry-item-sub">${escapeHtml(e.notes || "Click to inspect full details")}</div>
              </button>`;
            })
            .join("")
    }
  `;

  $("#clearCalendarDayBtn")?.addEventListener("click", () => {
    selectedCalendarDate = null;
    renderCalendarSection();
  });

  panel.querySelectorAll("[data-jump-id]").forEach((btn) => {
    btn.addEventListener("click", () => {
      selectedEntryId = btn.dataset.jumpId;
      renderEntryList();
      $("#entryDetail")?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    });
  });
}

function getPeriodRange(scopeKey, periodSel, yearsBarSel, rangeBarSel, startSel, endSel, fallback = "all") {
  const period = $(periodSel)?.value || fallback;
  const yearsBar = $(yearsBarSel);
  const customBar = $(rangeBarSel);

  if (yearsBar) yearsBar.hidden = period !== "years";
  if (customBar) customBar.hidden = period !== "custom";

  if (period === "years") {
    renderYearPills(yearsBar, scopeKey, entries, refreshDashboard);
  }

  return {
    period,
    startDate: $(startSel)?.value || "",
    endDate: $(endSel)?.value || "",
    years: selectedYearsByScope[scopeKey] || []
  };
}

function resolveChartRange(scopeKey, periodSel, yearsBarSel, rangeBarSel, startSel, endSel, fallback, summaryRange, synced) {
  const periodSelect = $(periodSel);
  const yearsBar = $(yearsBarSel);
  const customBar = $(rangeBarSel);

  if (synced) {
    if (periodSelect) periodSelect.disabled = true;
    if (yearsBar) yearsBar.hidden = true;
    if (customBar) customBar.hidden = true;
    return summaryRange;
  }

  if (periodSelect) periodSelect.disabled = false;
  return getPeriodRange(scopeKey, periodSel, yearsBarSel, rangeBarSel, startSel, endSel, fallback);
}

function refreshDashboard() {
  const last = getLastExportDate();
  if ($("#backupStatus")) {
    $("#backupStatus").textContent = last ? `Last export: ${last.slice(0, 10)}` : "No export yet";
  }

  if (activeTab !== "charts") return;

  const currentNow = new Date();
  const synced = $("#syncAllChartsToggle")?.checked ?? true;

  const summaryRange = getPeriodRange(
    "summary",
    "#summaryPeriod",
    "#summaryYearsBar",
    "#customRangeBar",
    "#rangeStartDate",
    "#rangeEndDate",
    "all"
  );
  const heatmapRange = resolveChartRange(
    "heatmap",
    "#heatmapPeriod",
    "#heatmapYearsBar",
    "#heatmapCustomRange",
    "#heatmapStartDate",
    "#heatmapEndDate",
    "28d",
    summaryRange,
    synced
  );
  const explorerRange = resolveChartRange(
    "explorer",
    "#explorerPeriod",
    "#explorerYearsBar",
    "#explorerCustomRange",
    "#explorerStartDate",
    "#explorerEndDate",
    "28d",
    summaryRange,
    synced
  );
  const domRange = resolveChartRange(
    "dom",
    "#dayOfMonthPeriod",
    "#domYearsBar",
    "#domCustomRange",
    "#domStartDate",
    "#domEndDate",
    "all",
    summaryRange,
    synced
  );
  const moyRange = resolveChartRange(
    "moy",
    "#monthOfYearPeriod",
    "#moyYearsBar",
    "#moyCustomRange",
    "#moyStartDate",
    "#moyEndDate",
    "all",
    summaryRange,
    synced
  );

  const heatmapScaleMode = $("#heatmapScaleMode")?.value || "global";

  renderSummaryStats($("#summaryStats"), entries, summaryRange, currentNow, $("#periodReviewNote"));
  renderCalendarSection();
  renderHeatmap($("#heatmapGrid"), entries, heatmapRange, currentNow, heatmapScaleMode);
  renderDayOfMonthChart(
    $("#dayOfMonthCanvas"),
    entries,
    domRange,
    $("#dayOfMonthMetric")?.value || "rate",
    $("#dayOfMonthCaption"),
    currentNow
  );
  renderMonthOfYearChart(
    $("#monthOfYearCanvas"),
    entries,
    moyRange,
    $("#monthOfYearCaption"),
    currentNow
  );
  renderVariableChart(
    $("#explorerCanvas"),
    entries,
    $("#groupBySelect")?.value || "sessionType",
    $("#chartTypeSelect")?.value || "pie",
    explorerRange,
    $("#explorerCaption"),
    currentNow
  );
  renderVariableTrendChart(
    $("#trendCanvas"),
    entries,
    $("#trendGroupBySelect")?.value || "positions",
    $("#trendBucketSelect")?.value || "month",
    summaryRange,
    $("#trendCaption"),
    $("#trendSeriesMode")?.value || "top5"
  );

  renderEntryList();
}

$("#entryForm")?.addEventListener("submit", (e) => {
  e.preventDefault();
  const hidden = getEffectiveHiddenFields(state.sessionType);

  const entry = {
    id: editingEntryId || createEntryId(),
    schemaVersion: CONFIG.schemaVersion,
    date: $("#entryDate").value,
    timeBucket: state.timeBucket,
    sessionType: state.sessionType,
    initiator: state.initiator,
    protection: hidden.has("protection") ? "" : state.protection,
    location: [...state.location],
    positions: [...state.positions],
    foreplay: [...state.foreplay],
    props: [...state.props],
    style: [...state.style],
    energy: [...state.energy],
    orgasmsSelf: hidden.has("orgasms_self") ? "" : state.orgasmsSelf,
    orgasmsPartner: hidden.has("orgasms_partner") ? "" : state.orgasmsPartner,
    enjoymentSelf: hidden.has("enjoyment_self") ? "" : state.enjoymentSelf,
    enjoymentPartner: hidden.has("enjoyment_partner") ? "" : state.enjoymentPartner,
    isBackfill: $("#backfillToggle").checked,
    notes: $("#notesInput").value.trim()
  };

  const wasEditing = Boolean(editingEntryId);
  entries = mergeEntriesById(entries, [entry]);
  saveEntries(entries);

  editingEntryId = null;
  const submitBtn = $("#entryForm button[type='submit']");
  if (submitBtn) submitBtn.textContent = "Save Entry";
  $("#cancelEditBtn")?.remove();

  selectedEntryId = entry.id;

  if ($("#entryDate")?.value) {
    const [y, m] = $("#entryDate").value.split("-").map(Number);
    if (y && m) {
      calYear = y;
      calMonth = m - 1;
      selectedCalendarDate = $("#entryDate").value;
    }
  }

  if (!$("#keepContextToggle").checked) {
    $("#notesInput").value = "";
    state.positions = [];
    state.foreplay = [];
    state.location = [CONFIG.locationOptions[0]];
    state.props = [];
    state.style = [];
    state.energy = [];
    state.orgasmsSelf = "";
    state.orgasmsPartner = "";
    state.enjoymentSelf = "";
    state.enjoymentPartner = "";
  }
  renderForm();
  refreshDashboard();

  if (wasEditing) {
    setActiveTab("charts");
  }
});

$("#exportJsonBtn")?.addEventListener("click", () => {
  exportJsonBackup(entries);
  refreshDashboard();
});

$("#syncAllChartsToggle")?.addEventListener("change", refreshDashboard);
$("#summaryPeriod")?.addEventListener("change", refreshDashboard);
$("#rangeStartDate")?.addEventListener("change", refreshDashboard);
$("#rangeEndDate")?.addEventListener("change", refreshDashboard);
$("#clearRangeBtn")?.addEventListener("click", () => {
  if ($("#rangeStartDate")) $("#rangeStartDate").value = "";
  if ($("#rangeEndDate")) $("#rangeEndDate").value = "";
  refreshDashboard();
});

[
  "#heatmapStartDate",
  "#heatmapEndDate",
  "#explorerStartDate",
  "#explorerEndDate",
  "#domStartDate",
  "#domEndDate",
  "#moyStartDate",
  "#moyEndDate"
].forEach((sel) => {
  $(sel)?.addEventListener("change", refreshDashboard);
});

$("#dayOfMonthMetric")?.addEventListener("change", refreshDashboard);
$("#heatmapScaleMode")?.addEventListener("change", refreshDashboard);
$("#trendGroupBySelect")?.addEventListener("change", refreshDashboard);
$("#trendBucketSelect")?.addEventListener("change", refreshDashboard);
$("#trendSeriesMode")?.addEventListener("change", refreshDashboard);
$("#resetTrendLegendBtn")?.addEventListener("click", () => resetTrendChartVisibility());

$("#exportCsvBtn")?.addEventListener("click", () => {
  const toggle = $("#includeNotesToggle");
  const includeNotes = toggle ? toggle.checked : true;
  exportCsvLedger(entries, { includeNotes });
  refreshDashboard();
});

$("#importJsonInput")?.addEventListener("change", async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  const incoming = JSON.parse(await file.text());
  entries = mergeEntriesById(entries, incoming);
  saveEntries(entries);
  e.target.value = "";
  refreshDashboard();
});

function parseCsvRows(text) {
  const clean = text.replace(/^\uFEFF/, "");
  const rows = [];
  let row = [];
  let cell = "";
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    const next = clean[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && next === "\n") i++;
      row.push(cell);
      if (row.some((v) => v.trim() !== "")) rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += ch;
    }
  }
  if (cell.length || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

function normalizeDate(val) {
  const s = String(val || "").trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const uk = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (uk) return `${uk[3]}-${uk[2].padStart(2, "0")}-${uk[1].padStart(2, "0")}`;
  return s;
}

function splitPipe(val) {
  return String(val || "")
    .split("|")
    .map((s) => s.trim())
    .filter(Boolean);
}

function entryFingerprint(e) {
  return [
    e.date || "",
    normalizeTimeBucket(e.timeBucket),
    e.sessionType || "",
    e.initiator || "",
    e.protection || "",
    (Array.isArray(e.location) ? e.location : (e.location ? [e.location] : [])).slice().sort().join("|"),
    (e.positions || []).slice().sort().join("|"),
    (e.foreplay || []).slice().sort().join("|"),
    (e.props || []).slice().sort().join("|"),
    (e.style || []).slice().sort().join("|"),
    (e.energy || []).slice().sort().join("|"),
    String(e.orgasmsSelf ?? ""),
    String(e.orgasmsPartner ?? ""),
    String(e.enjoymentSelf ?? ""),
    String(e.enjoymentPartner ?? ""),
    (e.notes || "").trim()
  ].join("::");
}

function csvToEntries(csvText) {
  const rows = parseCsvRows(csvText);
  if (rows.length < 2) return [];
  const headers = rows[0].map((h) => h.trim());
  const idx = (name) => headers.indexOf(name);

  return rows.slice(1).map((r) => {
    const get = (name) => (idx(name) >= 0 ? (r[idx(name)] ?? "").trim() : "");
    const rawBackfill = get("is_backfill").toLowerCase();

    return {
      id: get("id") || undefined,
      schemaVersion: Number(get("schema_version")) || CONFIG.schemaVersion,
      date: normalizeDate(get("date")),
      timeBucket: normalizeTimeBucket(get("time_bucket")),
      sessionType: get("session_type") || "partnered",
      initiator: get("initiator"),
      protection: get("protection"),
      location: splitPipe(get("location")),
      positions: splitPipe(get("positions_pipe")),
      foreplay: splitPipe(get("foreplay_pipe")),
      props: splitPipe(get("props_pipe")),
      style: splitPipe(get("style_pipe")),
      energy: splitPipe(get("energy_pipe")),
      orgasmsSelf: get("orgasms_self"),
      orgasmsPartner: get("orgasms_partner"),
      enjoymentSelf: get("enjoyment_self"),
      enjoymentPartner: get("enjoyment_partner"),
      isBackfill: rawBackfill === "true" || rawBackfill === "1" || rawBackfill === "yes",
      notes: get("notes")
    };
  });
}

$("#importCsvInput")?.addEventListener("change", async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;

  const parsed = csvToEntries(await file.text());
  const existingById = new Map(entries.map((item) => [item.id, item]));
  const existingFingerprints = new Set(entries.map(entryFingerprint));

  const incoming = [];
  for (const row of parsed) {
    if (row.id && existingById.has(row.id)) {
      incoming.push(row);
      continue;
    }

    const fp = entryFingerprint(row);
    if (existingFingerprints.has(fp)) {
      continue;
    }

    existingFingerprints.add(fp);
    incoming.push({ ...row, id: row.id || createEntryId() });
  }

  entries = mergeEntriesById(entries, incoming);
  saveEntries(entries);
  e.target.value = "";
  refreshDashboard();
});

document.querySelectorAll(".tab-btn").forEach((btn) => {
  btn.addEventListener("click", () => setActiveTab(btn.dataset.tab));
});

$("#calPrevBtn")?.addEventListener("click", () => {
  calMonth -= 1;
  if (calMonth < 0) {
    calMonth = 11;
    calYear -= 1;
  }
  renderCalendarSection();
});

$("#calNextBtn")?.addEventListener("click", () => {
  calMonth += 1;
  if (calMonth > 11) {
    calMonth = 0;
    calYear += 1;
  }
  renderCalendarSection();
});

$("#groupBySelect")?.addEventListener("change", refreshDashboard);
$("#chartTypeSelect")?.addEventListener("change", refreshDashboard);

if ($("#entryDate")) {
  $("#entryDate").value = getLocalIsoToday(now);
}
populatePeriodSelects();
renderForm();
setActiveTab("log");
