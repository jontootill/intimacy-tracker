let explorerChart = null;
let trendChart = null;
let dayOfMonthChart = null;
let monthOfYearChart = null;
let enjoymentDistChart = null;

function formatLocalIsoDate(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function parseEntryDate(isoDate) {
  const match = String(isoDate || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return new Date(NaN);
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

export function filterEntriesByPeriod(entries, period = "28d", now = new Date()) {
  if (!Array.isArray(entries) || !period || period === "all") {
    return entries || [];
  }

  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());

  if (period === "year" || period === "calendar_year") {
    const yearStart = new Date(now.getFullYear(), 0, 1);
    return entries.filter((e) => {
      const d = parseEntryDate(e.date);
      return !Number.isNaN(d.getTime()) && d >= yearStart && d <= todayStart;
    });
  }

  const match = String(period).match(/^(\d+)(d|m|y)$/);
  if (!match) return entries;

  const amount = Number(match[1]);
  const unit = match[2];
  const cutoff = new Date(todayStart);

  if (unit === "d") {
    cutoff.setDate(cutoff.getDate() - amount);
  } else if (unit === "m") {
    cutoff.setMonth(cutoff.getMonth() - amount);
  } else if (unit === "y") {
    cutoff.setFullYear(cutoff.getFullYear() - amount);
  }

  return entries.filter((e) => {
    const d = parseEntryDate(e.date);
    return !Number.isNaN(d.getTime()) && d >= cutoff && d <= todayStart;
  });
}

export function filterEntriesByRange(entries, { period = "all", startDate = "", endDate = "" } = {}, now = new Date()) {
  const base = Array.isArray(entries) ? entries : [];

  if (period === "custom") {
    return base.filter((e) => {
      if (!e.date) return false;
      if (startDate && e.date < startDate) return false;
      if (endDate && e.date > endDate) return false;
      return true;
    });
  }

  return filterEntriesByPeriod(base, period, now);
}

function numericStats(items, field, min, max) {
  const nums = [];
  for (const e of items || []) {
    const raw = e?.[field];
    if (raw === "" || raw === null || raw === undefined) continue;
    const n = Number(raw);
    if (Number.isFinite(n) && n >= min && n <= max) {
      nums.push(n);
    }
  }
  if (!nums.length) return { mean: null, count: 0 };
  const mean = nums.reduce((a, b) => a + b, 0) / nums.length;
  return { mean, count: nums.length };
}

function ratingDistribution(items, field) {
  const counts = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  for (const e of items || []) {
    const raw = e?.[field];
    if (raw === "" || raw === null || raw === undefined) continue;
    const n = Number(raw);
    if (Number.isInteger(n) && n >= 1 && n <= 5) {
      counts[n] += 1;
    }
  }
  return counts;
}

function topValueForField(items, field) {
  const counts = new Map();
  for (const e of items || []) {
    const raw = e[field];
    const vals = Array.isArray(raw) ? raw : (raw ? [raw] : []);
    for (const v of vals) {
      if (!v) continue;
      counts.set(v, (counts.get(v) || 0) + 1);
    }
  }
  const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1]);
  return sorted[0] ? `${sorted[0][0]} (${sorted[0][1]})` : "—";
}

function resolveWindowBounds(scopedEntries, range, now = new Date()) {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const validDates = (scopedEntries || [])
    .map((e) => parseEntryDate(e.date))
    .filter((d) => !Number.isNaN(d.getTime()))
    .sort((a, b) => a - b);

  let start = null;
  let end = today;

  if (range?.period === "custom") {
    if (range.startDate) start = parseEntryDate(range.startDate);
    if (range.endDate) end = parseEntryDate(range.endDate);
  } else if (range?.period && range.period !== "all") {
    if (range.period === "year" || range.period === "calendar_year") {
      start = new Date(now.getFullYear(), 0, 1);
    } else {
      const m = String(range.period).match(/^(\d+)(d|m|y)$/);
      if (m) {
        start = new Date(today);
        const amount = Number(m[1]);
        if (m[2] === "d") start.setDate(start.getDate() - amount);
        if (m[2] === "m") start.setMonth(start.getMonth() - amount);
        if (m[2] === "y") start.setFullYear(start.getFullYear() - amount);
      }
    }
  }

  if (!start || Number.isNaN(start.getTime())) {
    start = validDates[0] || today;
  }
  if (Number.isNaN(end.getTime())) {
    end = validDates[validDates.length - 1] || today;
  }
  if (start > end) {
    return { start: end, end: start };
  }
  return { start, end };
}

export function renderSummaryStats(
  container,
  entries,
  rangeOrPeriod = "all",
  now = new Date(),
  reviewEl = null
) {
  if (!container) return;

  const range = typeof rangeOrPeriod === "string"
    ? { period: rangeOrPeriod, startDate: "", endDate: "" }
    : rangeOrPeriod;

  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const allDates = Array.from(
    new Set(
      (entries || [])
        .map((e) => e.date)
        .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(String(d || "")))
    )
  ).sort();

  let lastText = "—";
  let lastSub = "No entries yet";
  if (allDates.length > 0) {
    const latestIso = allDates[allDates.length - 1];
    const latestDate = parseEntryDate(latestIso);
    const diffDays = Math.round((today - latestDate) / (1000 * 60 * 60 * 24));
    if (diffDays === 0) lastText = "Today";
    else if (diffDays === 1) lastText = "Yesterday";
    else if (diffDays > 1) lastText = `${diffDays} days ago`;
    else lastText = `In ${Math.abs(diffDays)} day(s)`;
    lastSub = latestIso;
  }

  const scoped = filterEntriesByRange(entries, range, now);
  const scopedDates = Array.from(
    new Set(
      scoped
        .map((e) => e.date)
        .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(String(d || "")))
    )
  ).sort();

  let cadenceText = "Need 2+ days";
  let cadenceSub = `${scoped.length} entry/entries in window`;

  if (scopedDates.length >= 2) {
    const gaps = [];
    for (let i = 1; i < scopedDates.length; i++) {
      const gap = Math.round((parseEntryDate(scopedDates[i]) - parseEntryDate(scopedDates[i - 1])) / (1000 * 60 * 60 * 24));
      if (gap > 0) gaps.push(gap);
    }

    if (gaps.length > 0) {
      const sorted = [...gaps].sort((a, b) => a - b);
      const q1 = sorted[Math.floor((sorted.length - 1) * 0.25)];
      const q3 = sorted[Math.floor((sorted.length - 1) * 0.75)];
      const avg = (gaps.reduce((sum, g) => sum + g, 0) / gaps.length).toFixed(1);

      cadenceText = q1 === q3 ? `Every ~${q1} day${q1 === 1 ? "" : "s"}` : `Every ${q1}–${q3} days`;
      cadenceSub = `Avg: ${avg} days · ${scopedDates.length} active days`;
    }
  }

  const selfEnjoy = numericStats(scoped, "enjoymentSelf", 1, 5);
  const partnerEnjoy = numericStats(scoped, "enjoymentPartner", 1, 5);
  const selfOrg = numericStats(scoped, "orgasmsSelf", 0, 10);
  const partnerOrg = numericStats(scoped, "orgasmsPartner", 0, 10);

  const fmtStar = (s) => (s.mean === null ? "—" : `${s.mean.toFixed(1)} ★`);
  const fmtOrg = (s) => (s.mean === null ? "—" : s.mean.toFixed(2));

  container.innerHTML = `
    <div class="summary-stat">
      <span class="summary-label">Most recent entry</span>
      <span class="summary-value">${lastText}</span>
      <span class="summary-sub">${lastSub}</span>
    </div>
    <div class="summary-stat">
      <span class="summary-label">Usually</span>
      <span class="summary-value">${cadenceText}</span>
      <span class="summary-sub">${cadenceSub}</span>
    </div>
    <div class="summary-stat">
      <span class="summary-label">Avg enjoyment (self)</span>
      <span class="summary-value">${fmtStar(selfEnjoy)}</span>
      <span class="summary-sub">n = ${selfEnjoy.count}</span>
    </div>
    <div class="summary-stat">
      <span class="summary-label">Avg enjoyment (partner)</span>
      <span class="summary-value">${fmtStar(partnerEnjoy)}</span>
      <span class="summary-sub">n = ${partnerEnjoy.count}</span>
    </div>
    <div class="summary-stat">
      <span class="summary-label">Mean orgasms (self)</span>
      <span class="summary-value">${fmtOrg(selfOrg)}</span>
      <span class="summary-sub">n = ${selfOrg.count}</span>
    </div>
    <div class="summary-stat">
      <span class="summary-label">Mean orgasms (partner)</span>
      <span class="summary-value">${fmtOrg(partnerOrg)}</span>
      <span class="summary-sub">n = ${partnerOrg.count}</span>
    </div>
  `;

  if (reviewEl) {
    const topPos = topValueForField(scoped, "positions");
    const topEnergy = topValueForField(scoped, "energy");
    reviewEl.textContent = scoped.length
      ? `In review (${scoped.length} entries): most common position ${topPos} · vibe ${topEnergy}.`
      : "No entries in this date window.";
  }
}

export function renderDayOfMonthChart(
  canvas,
  entries,
  range = { period: "all" },
  metric = "rate",
  captionEl = null,
  now = new Date()
) {
  if (!window.Chart || !canvas) return;

  const scoped = filterEntriesByRange(entries, range, now);
  const { start, end } = resolveWindowBounds(scoped, range, now);

  const rawCounts = Array(31).fill(0);
  const occurrences = Array(31).fill(0);

  for (const e of scoped) {
    const d = parseEntryDate(e.date);
    if (!Number.isNaN(d.getTime())) {
      rawCounts[d.getDate() - 1] += 1;
    }
  }

  for (let cursor = new Date(start); cursor <= end; cursor.setDate(cursor.getDate() + 1)) {
    occurrences[cursor.getDate() - 1] += 1;
  }

  const labels = Array.from({ length: 31 }, (_, i) => String(i + 1));
  const rates = rawCounts.map((c, i) => (occurrences[i] > 0 ? c / occurrences[i] : 0));
  const values = metric === "count" ? rawCounts : rates;
  const meanVal = values.reduce((a, b) => a + b, 0) / values.length;

  dayOfMonthChart?.destroy();
  dayOfMonthChart = new Chart(canvas, {
    type: "bar",
    data: {
      labels,
      datasets: [
        {
          label: metric === "count" ? "Raw entries" : "Entries per occurrence of day",
          data: values,
          backgroundColor: "rgba(76, 126, 243, 0.72)",
          borderColor: "#5c8af5",
          borderWidth: 1
        },
        {
          type: "line",
          label: "Average baseline",
          data: labels.map(() => meanVal),
          borderColor: "#f59e0b",
          borderDash: [6, 4],
          pointRadius: 0,
          fill: false
        }
      ]
    },
    options: {
      responsive: true,
      plugins: {
        legend: { labels: { color: "#e6e9ef" } },
        tooltip: {
          callbacks: {
            afterBody(items) {
              const idx = items[0]?.dataIndex ?? 0;
              return `Raw: ${rawCounts[idx]} · Occurrences: ${occurrences[idx]} · Rate: ${(rates[idx] * 100).toFixed(1)}%`;
            }
          }
        }
      },
      scales: {
        x: { ticks: { color: "#9aa3b2" }, grid: { color: "#2e3340" } },
        y: { beginAtZero: true, ticks: { color: "#9aa3b2" }, grid: { color: "#2e3340" } }
      }
    }
  });

  if (captionEl) {
    captionEl.textContent = metric === "count"
      ? "Raw counts per day of month (days 29–31 occur less often in the calendar)."
      : "Normalized by how many times each day-of-month appears in the active window.";
  }
}

export function renderMonthOfYearChart(
  canvas,
  entries,
  range = { period: "all" },
  captionEl = null,
  now = new Date()
) {
  if (!window.Chart || !canvas) return;

  const scoped = filterEntriesByRange(entries, range, now);
  const { start, end } = resolveWindowBounds(scoped, range, now);

  const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const rawCounts = Array(12).fill(0);
  const calendarDays = Array(12).fill(0);

  for (const e of scoped) {
    const d = parseEntryDate(e.date);
    if (!Number.isNaN(d.getTime())) {
      rawCounts[d.getMonth()] += 1;
    }
  }

  for (let cursor = new Date(start); cursor <= end; cursor.setDate(cursor.getDate() + 1)) {
    calendarDays[cursor.getMonth()] += 1;
  }

  const dailyRates = rawCounts.map((c, m) => (calendarDays[m] > 0 ? c / calendarDays[m] : 0));
  const meanRate = dailyRates.reduce((a, b) => a + b, 0) / 12;

  monthOfYearChart?.destroy();
  monthOfYearChart = new Chart(canvas, {
    type: "bar",
    data: {
      labels: monthNames,
      datasets: [
        {
          label: "Entries per calendar day",
          data: dailyRates,
          backgroundColor: "rgba(34, 166, 153, 0.75)",
          borderColor: "#34d399",
          borderWidth: 1
        },
        {
          type: "line",
          label: "Annual daily average",
          data: monthNames.map(() => meanRate),
          borderColor: "#f59e0b",
          borderDash: [6, 4],
          pointRadius: 0,
          fill: false
        }
      ]
    },
    options: {
      responsive: true,
      plugins: {
        legend: { labels: { color: "#e6e9ef" } },
        tooltip: {
          callbacks: {
            afterBody(items) {
              const idx = items[0]?.dataIndex ?? 0;
              return `Raw: ${rawCounts[idx]} · Days in window: ${calendarDays[idx]}`;
            }
          }
        }
      },
      scales: {
        x: { ticks: { color: "#9aa3b2" }, grid: { color: "#2e3340" } },
        y: { beginAtZero: true, ticks: { color: "#9aa3b2" }, grid: { color: "#2e3340" } }
      }
    }
  });

  if (captionEl) {
    captionEl.textContent = "Normalized by total calendar days in each month across the selected window (removes Feb/30-day bias).";
  }
}

export function renderHeatmap(container, entries, period = "28d") {
  if (!container) return;

  const scoped = filterEntriesByPeriod(entries, period);
  const days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  const slots = ["Early Morning", "Morning", "Afternoon", "Evening", "Late Night"];
  const counts = Array.from({ length: slots.length }, () => Array(days.length).fill(0));

  for (const e of scoped) {
    const normalizedSlot = String(e.timeBucket || "").trim().toLowerCase();
    const r = slots.findIndex((s) => s.toLowerCase() === normalizedSlot);
    const d = parseEntryDate(e.date);
    if (r === -1 || Number.isNaN(d.getTime())) continue;
    const c = (d.getDay() + 6) % 7;
    counts[r][c] += 1;
  }

  const max = Math.max(1, ...counts.flat());
  container.innerHTML = "";

  const header = document.createElement("div");
  header.className = "heatmap-row heatmap-header";
  header.innerHTML =
    `<span class="heatmap-label"></span>` +
    days.map((day) => `<div class="heatmap-day">${day}</div>`).join("");
  container.appendChild(header);

  slots.forEach((slot, r) => {
    const row = document.createElement("div");
    row.className = "heatmap-row";
    row.innerHTML =
      `<span class="heatmap-label">${slot}</span>` +
      counts[r]
        .map((val, c) => {
          const alpha = val === 0 ? 0.06 : 0.18 + (val / max) * 0.72;
          return `<div class="heatmap-cell" title="${days[c]} ${slot}: ${val}" style="background: rgba(76, 126, 243, ${alpha.toFixed(2)})">${val || ""}</div>`;
        })
        .join("");
    container.appendChild(row);
  });
}

export function renderVariableChart(
  canvas,
  entries,
  groupBy = "sessionType",
  chartType = "pie",
  period = "28d",
  captionEl = null
) {
  if (!window.Chart || !canvas) return;

  const scoped = filterEntriesByPeriod(entries, period);
  const palette = [
    "#4c7ef3",
    "#22a699",
    "#e07a5f",
    "#f2cc8f",
    "#81b29a",
    "#9b72cf",
    "#5bc0eb",
    "#e56b6f"
  ];

  explorerChart?.destroy();

  // Grouped 1–5★ comparison for both Self and Partner
  if (groupBy === "enjoymentBoth") {
    const selfDist = ratingDistribution(scoped, "enjoymentSelf");
    const partnerDist = ratingDistribution(scoped, "enjoymentPartner");
    const labels = ["1★", "2★", "3★", "4★", "5★"];
    const selfData = [1, 2, 3, 4, 5].map((k) => selfDist[k]);
    const partnerData = [1, 2, 3, 4, 5].map((k) => partnerDist[k]);

    const selfTotal = selfData.reduce((a, b) => a + b, 0);
    const partnerTotal = partnerData.reduce((a, b) => a + b, 0);

    if (captionEl) {
      captionEl.textContent = `1–5★ counts in selected period — Self: ${selfTotal} rated, Partner: ${partnerTotal} rated.`;
    }

    explorerChart = new Chart(canvas, {
      type: "bar",
      data: {
        labels,
        datasets: [
          {
            label: "Self (1–5★)",
            data: selfData,
            backgroundColor: "rgba(76, 126, 243, 0.78)",
            borderColor: "#5c8af5",
            borderWidth: 1
          },
          {
            label: "Partner (1–5★)",
            data: partnerData,
            backgroundColor: "rgba(52, 211, 153, 0.72)",
            borderColor: "#34d399",
            borderWidth: 1
          }
        ]
      },
      options: {
        responsive: true,
        plugins: { legend: { labels: { color: "#e6e9ef" } } },
        scales: {
          x: { ticks: { color: "#9aa3b2" }, grid: { color: "#2e3340" } },
          y: {
            beginAtZero: true,
            ticks: { precision: 0, color: "#9aa3b2" },
            grid: { color: "#2e3340" }
          }
        }
      }
    });
    return;
  }

  // Single-person 1–5★ distribution (pie or bar)
  if (groupBy === "enjoymentSelf" || groupBy === "enjoymentPartner") {
    const dist = ratingDistribution(scoped, groupBy);
    const labels = ["1★", "2★", "3★", "4★", "5★"];
    const data = [1, 2, 3, 4, 5].map((k) => dist[k]);
    const total = data.reduce((a, b) => a + b, 0);
    const who = groupBy === "enjoymentSelf" ? "Self" : "Partner";

    if (captionEl) {
      captionEl.textContent = `${who} enjoyment counts in selected period (${total} rated entries; blanks excluded).`;
    }

    explorerChart = new Chart(canvas, {
      type: chartType === "pie" ? "pie" : "bar",
      data: {
        labels,
        datasets: [
          {
            label: `${who} enjoyment`,
            data,
            backgroundColor:
              chartType === "pie"
                ? labels.map((_, i) => palette[i % palette.length])
                : "rgba(76, 126, 243, 0.78)",
            borderColor: chartType === "pie" ? "#1a1d24" : "#5c8af5",
            borderWidth: 1
          }
        ]
      },
      options: {
        responsive: true,
        plugins: { legend: { labels: { color: "#e6e9ef" } } },
        scales:
          chartType === "pie"
            ? {}
            : {
                x: { ticks: { color: "#9aa3b2" }, grid: { color: "#2e3340" } },
                y: {
                  beginAtZero: true,
                  ticks: { precision: 0, color: "#9aa3b2" },
                  grid: { color: "#2e3340" }
                }
              }
      }
    });
    return;
  }

  // Standard categorical / multi-select breakdown
  const tally = new Map();
  const isMultiField = ["energy", "positions", "foreplay", "props", "style", "location"].includes(groupBy);

  for (const e of scoped) {
    const raw = e[groupBy];
    const vals = Array.isArray(raw) ? raw : [raw || "Unspecified"];
    for (const v of vals) {
      if (!v) continue;
      tally.set(v, (tally.get(v) || 0) + 1);
    }
  }

  if (captionEl) {
    captionEl.textContent =
      isMultiField && chartType === "pie"
        ? "Note: Multi-select tags can exceed 100% of sessions (counts tag occurrences)."
        : `${scoped.length} session(s) in selected period.`;
  }

  const labels = Array.from(tally.keys());
  const data = labels.map((k) => tally.get(k));

  explorerChart = new Chart(canvas, {
    type: chartType === "pie" ? "pie" : "bar",
    data: {
      labels,
      datasets: [
        {
          label: groupBy,
          data,
          backgroundColor: labels.map((_, i) => palette[i % palette.length]),
          borderColor: "#1a1d24",
          borderWidth: 1
        }
      ]
    },
    options: {
      responsive: true,
      plugins: { legend: { labels: { color: "#e6e9ef" } } },
      scales:
        chartType === "pie"
          ? {}
          : {
              x: { ticks: { color: "#9aa3b2" }, grid: { color: "#2e3340" } },
              y: {
                beginAtZero: true,
                ticks: { stepSize: 1, color: "#9aa3b2" },
                grid: { color: "#2e3340" }
              }
            }
    }
  });
}

export function renderVariableTrendChart(
  canvas,
  entries,
  groupBy = "positions",
  bucket = "month",
  range = { period: "all" },
  captionEl = null,
  seriesMode = "top5"
) {
  if (!window.Chart || !canvas) return;

  const scoped = filterEntriesByRange(entries, range);
  const bucketKey = (iso) => (bucket === "year" ? String(iso || "").slice(0, 4) : String(iso || "").slice(0, 7));

  const periods = Array.from(
    new Set(scoped.map((e) => bucketKey(e.date)).filter((k) => /^\d{4}(-\d{2})?$/.test(k)))
  ).sort();

  const totals = new Map();
  const seriesMap = new Map();

  for (const e of scoped) {
    const key = bucketKey(e.date);
    if (!periods.includes(key)) continue;
    const raw = e[groupBy];
    const values = Array.isArray(raw) ? raw : (raw ? [raw] : []);
    for (const val of values) {
      if (!val) continue;
      totals.set(val, (totals.get(val) || 0) + 1);
      if (!seriesMap.has(val)) seriesMap.set(val, new Map());
      const m = seriesMap.get(val);
      m.set(key, (m.get(key) || 0) + 1);
    }
  }

  const sortedLabels = [...totals.entries()].sort((a, b) => b[1] - a[1]).map(([label]) => label);
  const chosenLabels = seriesMode === "all" ? sortedLabels : sortedLabels.slice(0, 5);

  const palette = ["#4c7ef3", "#38bdf8", "#f59e0b", "#34d399", "#f472b6", "#a78bfa", "#fb7185", "#2dd4bf"];

  const datasets = chosenLabels.map((label, idx) => ({
    label,
    data: periods.map((p) => seriesMap.get(label)?.get(p) || 0),
    borderColor: palette[idx % palette.length],
    backgroundColor: palette[idx % palette.length],
    tension: 0.25,
    fill: false
  }));

  trendChart?.destroy();
  trendChart = new Chart(canvas, {
    type: "line",
    data: { labels: periods, datasets },
    options: {
      responsive: true,
      interaction: { mode: "index", intersect: false },
      plugins: { legend: { labels: { color: "#e6e9ef" } } },
      scales: {
        x: { ticks: { color: "#9aa3b2" }, grid: { color: "rgba(154,163,178,0.12)" } },
        y: { beginAtZero: true, ticks: { precision: 0, color: "#9aa3b2" }, grid: { color: "rgba(154,163,178,0.12)" } }
      }
    }
  });

  if (captionEl) {
    captionEl.textContent = chosenLabels.length
      ? `Showing ${chosenLabels.length} of ${sortedLabels.length} ${groupBy} series grouped by ${bucket}. Tap legend items to toggle.`
      : "Not enough data to plot trends for this range.";
  }
}

export function resetTrendChartVisibility() {
  if (!trendChart) return;
  trendChart.data.datasets.forEach((_, idx) => {
    trendChart.setDatasetVisibility(idx, true);
  });
  trendChart.update();
}

export function renderCalendar(container, entries, { year, month, selectedDate, onSelectDate }) {
  if (!container) return;

  const countsByDate = new Map();
  for (const e of entries || []) {
    if (!e.date) continue;
    countsByDate.set(e.date, (countsByDate.get(e.date) || 0) + 1);
  }

  const dows = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  const firstOfMonth = new Date(year, month, 1);
  const startOffset = (firstOfMonth.getDay() + 6) % 7;
  const gridStart = new Date(year, month, 1 - startOffset);

  container.innerHTML = dows.map((d) => `<div class="calendar-dow">${d}</div>`).join("");

  for (let i = 0; i < 42; i++) {
    const cellDate = new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate() + i);
    const iso = formatLocalIsoDate(cellDate);
    const count = countsByDate.get(iso) || 0;
    const inMonth = cellDate.getMonth() === month;

    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = [
      "calendar-day",
      inMonth ? "" : "is-muted",
      count > 0 ? "has-activity" : "",
      selectedDate === iso ? "is-selected" : ""
    ].filter(Boolean).join(" ");
    btn.setAttribute("aria-label", `${iso}: ${count} entries`);
    btn.innerHTML = `<span>${cellDate.getDate()}</span>${count > 0 ? `<span class="calendar-dot"></span>` : ""}`;
    btn.addEventListener("click", () => onSelectDate?.(iso));
    container.appendChild(btn);
  }
}

export function renderEnjoymentDistributionChart(
  canvas,
  entries,
  range = { period: "all" },
  captionEl = null,
  now = new Date()
) {
  if (!window.Chart || !canvas) return;

  const scoped = filterEntriesByRange(entries, range, now);
  const selfDist = ratingDistribution(scoped, "enjoymentSelf");
  const partnerDist = ratingDistribution(scoped, "enjoymentPartner");

  const labels = ["1★", "2★", "3★", "4★", "5★"];
  const selfData = [1, 2, 3, 4, 5].map((k) => selfDist[k]);
  const partnerData = [1, 2, 3, 4, 5].map((k) => partnerDist[k]);

  enjoymentDistChart?.destroy();
  enjoymentDistChart = new Chart(canvas, {
    type: "bar",
    data: {
      labels,
      datasets: [
        {
          label: "Self",
          data: selfData,
          backgroundColor: "rgba(76, 126, 243, 0.78)",
          borderColor: "#5c8af5",
          borderWidth: 1
        },
        {
          label: "Partner",
          data: partnerData,
          backgroundColor: "rgba(52, 211, 153, 0.72)",
          borderColor: "#34d399",
          borderWidth: 1
        }
      ]
    },
    options: {
      responsive: true,
      plugins: { legend: { labels: { color: "#e6e9ef" } } },
      scales: {
        x: { ticks: { color: "#9aa3b2" }, grid: { color: "#2e3340" } },
        y: {
          beginAtZero: true,
          ticks: { precision: 0, color: "#9aa3b2" },
          grid: { color: "#2e3340" }
        }
      }
    }
  });

  if (captionEl) {
    const selfTotal = selfData.reduce((a, b) => a + b, 0);
    const partnerTotal = partnerData.reduce((a, b) => a + b, 0);
    captionEl.textContent = `Rated entries in window — Self: ${selfTotal}, Partner: ${partnerTotal}.`;
  }
}
