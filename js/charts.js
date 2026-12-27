let explorerChart = null;
let trendChart = null;
let dayOfMonthChart = null;
let monthOfYearChart = null;
let enjoymentDistChart = null;

const PALETTE = [
  "#4c7ef3",
  "#22a699",
  "#e07a5f",
  "#f2cc8f",
  "#81b29a",
  "#9b72cf",
  "#5bc0eb",
  "#e56b6f"
];

const TREND_PALETTE = [
  "#4c7ef3",
  "#38bdf8",
  "#f59e0b",
  "#34d399",
  "#f472b6",
  "#a78bfa",
  "#fb7185",
  "#2dd4bf"
];

function isMobileViewport() {
  return typeof window !== "undefined" && window.innerWidth <= 700;
}

const barValueLabelsPlugin = {
  id: "barValueLabels",
  afterDatasetsDraw(chart) {
    if (chart.config.type !== "bar") return;
    const { ctx, chartArea } = chart;
    if (!chartArea) return;

    const mobile = isMobileViewport();
    ctx.save();
    ctx.font = `${mobile ? 600 : 500} ${mobile ? 12 : 11}px system-ui, -apple-system, sans-serif`;
    ctx.fillStyle = "#e6e9ef";
    ctx.textAlign = "center";
    ctx.textBaseline = "bottom";

    chart.data.datasets.forEach((dataset, datasetIndex) => {
      if (dataset.type === "line" || !chart.isDatasetVisible(datasetIndex)) return;
      const meta = chart.getDatasetMeta(datasetIndex);
      meta.data.forEach((bar, i) => {
        const val = Number(dataset.data[i]);
        if (!Number.isFinite(val) || val <= 0) return;

        const text = Number.isInteger(val) ? String(val) : val.toFixed(2);
        const y = Math.max(bar.y - 4, chartArea.top + 12);
        ctx.fillText(text, bar.x, y);
      });
    });

    ctx.restore();
  }
};

function normalizeRange(rangeOrPeriod, fallbackPeriod = "all") {
  if (typeof rangeOrPeriod === "string") {
    return {
      period: rangeOrPeriod || fallbackPeriod,
      startDate: "",
      endDate: "",
      years: []
    };
  }

  const years = Array.isArray(rangeOrPeriod?.years)
    ? [...new Set(
        rangeOrPeriod.years
          .map((y) => String(y).trim())
          .filter((y) => /^\d{4}$/.test(y))
      )].sort()
    : [];

  return {
    period: rangeOrPeriod?.period || fallbackPeriod,
    startDate: rangeOrPeriod?.startDate || "",
    endDate: rangeOrPeriod?.endDate || "",
    years
  };
}

function shiftMonthsClamped(baseDate, deltaMonths) {
  const year = baseDate.getFullYear();
  const monthIndex = baseDate.getMonth() + deltaMonths;
  const targetMonthStart = new Date(year, monthIndex, 1);
  const lastDayOfMonth = new Date(
    targetMonthStart.getFullYear(),
    targetMonthStart.getMonth() + 1,
    0
  ).getDate();
  const clampedDay = Math.min(baseDate.getDate(), lastDayOfMonth);
  return new Date(targetMonthStart.getFullYear(), targetMonthStart.getMonth(), clampedDay);
}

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

function forEachDayInRange(range, scopedEntries, now, callback) {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());

  if (range.period === "years" && range.years.length > 0) {
    for (const yrStr of range.years) {
      const yr = Number(yrStr);
      const yrStart = new Date(yr, 0, 1);
      let yrEnd = new Date(yr, 11, 31);
      if (yrEnd > today) yrEnd = today;
      for (let cursor = new Date(yrStart); cursor <= yrEnd; cursor.setDate(cursor.getDate() + 1)) {
        callback(cursor);
      }
    }
    return;
  }

  const { start, end } = resolveWindowBounds(scopedEntries, range, now);
  for (let cursor = new Date(start); cursor <= end; cursor.setDate(cursor.getDate() + 1)) {
    callback(cursor);
  }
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
  let cutoff = new Date(todayStart);

  if (unit === "d") {
    cutoff.setDate(cutoff.getDate() - amount);
  } else if (unit === "m") {
    cutoff = shiftMonthsClamped(todayStart, -amount);
  } else if (unit === "y") {
    cutoff.setFullYear(cutoff.getFullYear() - amount);
  }

  return entries.filter((e) => {
    const d = parseEntryDate(e.date);
    return !Number.isNaN(d.getTime()) && d >= cutoff && d <= todayStart;
  });
}

export function filterEntriesByRange(
  entries,
  rangeOrPeriod = { period: "all", startDate: "", endDate: "", years: [] },
  now = new Date()
) {
  const base = Array.isArray(entries) ? entries : [];
  const range = normalizeRange(rangeOrPeriod, "all");

  if (range.period === "years") {
    if (!range.years.length) return base;
    const yearSet = new Set(range.years);
    return base.filter((e) => {
      const iso = String(e?.date || "").trim();
      return /^\d{4}-\d{2}-\d{2}$/.test(iso) && yearSet.has(iso.slice(0, 4));
    });
  }

  if (range.period === "custom") {
    let start = range.startDate;
    let end = range.endDate;
    if (start && end && start > end) {
      [start, end] = [end, start];
    }
    return base.filter((e) => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(String(e?.date || ""))) return false;
      if (start && e.date < start) return false;
      if (end && e.date > end) return false;
      return true;
    });
  }

  return filterEntriesByPeriod(base, range.period, now);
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
  if (!nums.length) return { mean: null, total: 0, count: 0 };
  const total = nums.reduce((a, b) => a + b, 0);
  return { mean: total / nums.length, total, count: nums.length };
}

function sumNumericField(items, field, min = 0, max = 20) {
  return numericStats(items, field, min, max);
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
    const raw = e?.[field];
    const vals = Array.isArray(raw) ? raw : (raw ? [raw] : []);
    for (const v of vals) {
      if (!v) continue;
      counts.set(v, (counts.get(v) || 0) + 1);
    }
  }
  const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1]);
  return sorted[0] ? `${sorted[0][0]} (${sorted[0][1]})` : "—";
}

function resolveWindowBounds(scopedEntries, rangeOrPeriod, now = new Date()) {
  const range = normalizeRange(rangeOrPeriod, "all");
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const validDates = (scopedEntries || [])
    .map((e) => parseEntryDate(e.date))
    .filter((d) => !Number.isNaN(d.getTime()))
    .sort((a, b) => a - b);

  let start = null;
  let end = today;

  if (range.period === "years" && range.years.length > 0) {
    const firstYear = Number(range.years[0]);
    const lastYear = Number(range.years[range.years.length - 1]);
    start = new Date(firstYear, 0, 1);
    end = new Date(lastYear, 11, 31);
    if (end > today) end = today;
  } else if (range.period === "custom") {
    if (range.startDate) start = parseEntryDate(range.startDate);
    if (range.endDate) end = parseEntryDate(range.endDate);
  } else if (range.period && range.period !== "all") {
    if (range.period === "year" || range.period === "calendar_year") {
      start = new Date(now.getFullYear(), 0, 1);
    } else {
      const m = String(range.period).match(/^(\d+)(d|m|y)$/);
      if (m) {
        const amount = Number(m[1]);
        if (m[2] === "d") {
          start = new Date(today);
          start.setDate(start.getDate() - amount);
        } else if (m[2] === "m") {
          start = shiftMonthsClamped(today, -amount);
        } else if (m[2] === "y") {
          start = new Date(today);
          start.setFullYear(start.getFullYear() - amount);
        }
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

function buildChartOptions(type, { maxTicksLimit = 12, extraPlugins = {}, extraScales = {} } = {}) {
  const mobile = isMobileViewport();
  const isPie = type === "pie";

  return {
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: {
        position: isPie && mobile ? "bottom" : "top",
        labels: {
          color: "#e6e9ef",
          font: { size: mobile ? 13 : 12 },
          boxWidth: mobile ? 14 : 18
        }
      },
      ...extraPlugins
    },
    ...(isPie
      ? {}
      : {
          scales: {
            x: {
              ticks: {
                color: "#9aa3b2",
                maxTicksLimit,
                font: { size: mobile ? 12 : 11 }
              },
              grid: { color: "#2e3340" },
              ...(extraScales.x || {})
            },
            y: {
              beginAtZero: true,
              ticks: {
                color: "#9aa3b2",
                font: { size: mobile ? 12 : 11 }
              },
              grid: { color: "#2e3340" },
              ...(extraScales.y || {})
            }
          }
        })
  };
}

export function renderSummaryStats(
  container,
  entries,
  rangeOrPeriod = "all",
  now = new Date(),
  reviewEl = null
) {
  if (!container) return;

  const range = normalizeRange(rangeOrPeriod, "all");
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
      const gap = Math.round(
        (parseEntryDate(scopedDates[i]) - parseEntryDate(scopedDates[i - 1])) / (1000 * 60 * 60 * 24)
      );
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
      <span class="summary-sub">total ${selfOrg.total} · n = ${selfOrg.count}</span>
    </div>
    <div class="summary-stat">
      <span class="summary-label">Mean orgasms (partner)</span>
      <span class="summary-value">${fmtOrg(partnerOrg)}</span>
      <span class="summary-sub">total ${partnerOrg.total} · n = ${partnerOrg.count}</span>
    </div>
  `;

  if (reviewEl) {
    const topPos = topValueForField(scoped, "positions");
    const topEnergy = topValueForField(scoped, "energy");
    const scopeLabel =
      range.period === "years" && range.years.length > 0
        ? ` [${range.years.join(", ")}]`
        : "";
    reviewEl.textContent = scoped.length
      ? `In review${scopeLabel} (${scoped.length} entries): most common position ${topPos} · vibe ${topEnergy}.`
      : `No entries in this date window${scopeLabel}.`;
  }
}

export function renderDayOfMonthChart(
  canvas,
  entries,
  rangeOrPeriod = { period: "all" },
  metric = "rate",
  captionEl = null,
  now = new Date()
) {
  if (!window.Chart || !canvas) return;
  canvas.dataset.chartKind = "bar";

  const range = normalizeRange(rangeOrPeriod, "all");
  const scoped = filterEntriesByRange(entries, range, now);

  const rawCounts = Array(31).fill(0);
  const occurrences = Array(31).fill(0);

  for (const e of scoped) {
    const d = parseEntryDate(e.date);
    if (!Number.isNaN(d.getTime())) {
      rawCounts[d.getDate() - 1] += 1;
    }
  }

  forEachDayInRange(range, scoped, now, (cursor) => {
    occurrences[cursor.getDate() - 1] += 1;
  });

  const labels = Array.from({ length: 31 }, (_, i) => String(i + 1));
  const rates = rawCounts.map((c, i) => (occurrences[i] > 0 ? c / occurrences[i] : 0));
  const values = metric === "count" ? rawCounts : rates;
  const meanVal = values.reduce((a, b) => a + b, 0) / values.length;

  dayOfMonthChart?.destroy();
  dayOfMonthChart = new Chart(canvas, {
    type: "bar",
    plugins: [barValueLabelsPlugin],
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
    options: buildChartOptions("bar", {
      maxTicksLimit: isMobileViewport() ? 10 : 31,
      extraPlugins: {
        tooltip: {
          callbacks: {
            afterBody(items) {
              const idx = items[0]?.dataIndex ?? 0;
              return `Raw: ${rawCounts[idx]} · Occurrences: ${occurrences[idx]} · Rate: ${(rates[idx] * 100).toFixed(1)}%`;
            }
          }
        }
      }
    })
  });

  if (captionEl) {
    captionEl.textContent =
      metric === "count"
        ? "Raw counts per day of month (days 29–31 occur less often in the calendar)."
        : "Normalized by how many times each day-of-month appears in the active window.";
  }
}

export function renderMonthOfYearChart(
  canvas,
  entries,
  rangeOrPeriod = { period: "all" },
  captionEl = null,
  now = new Date()
) {
  if (!window.Chart || !canvas) return;
  canvas.dataset.chartKind = "bar";

  const range = normalizeRange(rangeOrPeriod, "all");
  const scoped = filterEntriesByRange(entries, range, now);

  const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const rawCounts = Array(12).fill(0);
  const calendarDays = Array(12).fill(0);

  for (const e of scoped) {
    const d = parseEntryDate(e.date);
    if (!Number.isNaN(d.getTime())) {
      rawCounts[d.getMonth()] += 1;
    }
  }

  forEachDayInRange(range, scoped, now, (cursor) => {
    calendarDays[cursor.getMonth()] += 1;
  });

  const dailyRates = rawCounts.map((c, m) => (calendarDays[m] > 0 ? c / calendarDays[m] : 0));
  const meanRate = dailyRates.reduce((a, b) => a + b, 0) / 12;

  monthOfYearChart?.destroy();
  monthOfYearChart = new Chart(canvas, {
    type: "bar",
    plugins: [barValueLabelsPlugin],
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
    options: buildChartOptions("bar", {
      maxTicksLimit: 12,
      extraPlugins: {
        tooltip: {
          callbacks: {
            afterBody(items) {
              const idx = items[0]?.dataIndex ?? 0;
              return `Raw: ${rawCounts[idx]} · Days in window: ${calendarDays[idx]}`;
            }
          }
        }
      }
    })
  });

  if (captionEl) {
    captionEl.textContent =
      "Normalized by total calendar days in each month across the selected window (removes Feb/30-day bias).";
  }
}

const ROW_RAMPS = [
  // Even rows: slate -> steel blue -> accent blue
  {
    low: [28, 36, 54],
    mid: [45, 72, 122],
    high: [76, 126, 243],
    empty: "#141821",
    emptyFg: "#6e7787",
    labelColor: "#9fb7e8"
  },
  // Odd rows: plum-slate -> dusty rose -> muted pink
  {
    low: [42, 30, 44],
    mid: [110, 62, 92],
    high: [212, 108, 152],
    empty: "#18141c",
    emptyFg: "#786b7a",
    labelColor: "#e2a9c2"
  }
];

function lerpRgb(a, b, t) {
  return [
    Math.round(a[0] + (b[0] - a[0]) * t),
    Math.round(a[1] + (b[1] - a[1]) * t),
    Math.round(a[2] + (b[2] - a[2]) * t)
  ];
}

function heatmapColor(val, max, isZero, rowIndex = 0, scaleMode = "global") {
  const ramp = scaleMode === "row"
    ? ROW_RAMPS[rowIndex % ROW_RAMPS.length]
    : ROW_RAMPS[0];

  if (isZero || max <= 0) {
    return { bg: ramp.empty, fg: ramp.emptyFg };
  }

  const t = Math.min(1, Math.pow(val / max, 0.7));
  const rgb = t < 0.5
    ? lerpRgb(ramp.low, ramp.mid, t * 2)
    : lerpRgb(ramp.mid, ramp.high, (t - 0.5) * 2);

  const luminance = 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
  const fg = luminance > 155 ? "#14161c" : "#f4f6fb";

  return {
    bg: `rgb(${rgb[0]}, ${rgb[1]}, ${rgb[2]})`,
    fg
  };
}

export function renderHeatmap(
  container,
  entries,
  rangeOrPeriod = "28d",
  now = new Date(),
  scaleMode = "global" // "global" | "row"
) {
  if (!container) return;

  const scoped = filterEntriesByRange(entries, rangeOrPeriod, now);
  const days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  const slots = ["Early Morning", "Morning", "Afternoon", "Evening", "Late Night"];
  const counts = Array.from({ length: slots.length }, () => Array(days.length).fill(0));

  for (const e of scoped) {
    const normalizedSlot = String(e.timeBucket || "").trim().toLowerCase().replaceAll("_", " ");
    const r = slots.findIndex((s) => s.toLowerCase() === normalizedSlot);
    const d = parseEntryDate(e.date);
    if (r === -1 || Number.isNaN(d.getTime())) continue;
    const c = (d.getDay() + 6) % 7;
    counts[r][c] += 1;
  }

  const globalMax = Math.max(1, ...counts.flat());
  container.innerHTML = "";

  const header = document.createElement("div");
  header.className = "heatmap-row heatmap-header";
  header.innerHTML =
    `<span class="heatmap-label"></span>` +
    days.map((day) => `<div class="heatmap-day">${day}</div>`).join("");
  container.appendChild(header);

  slots.forEach((slot, r) => {
    const rowMax = scaleMode === "row" ? Math.max(1, ...counts[r]) : globalMax;
    const labelColor = scaleMode === "row" ? ROW_RAMPS[r % ROW_RAMPS.length].labelColor : "#9aa3b2";
    const row = document.createElement("div");
    row.className = "heatmap-row";
    row.innerHTML =
      `<span class="heatmap-label" style="color:${labelColor}">${slot}</span>` +
      counts[r]
        .map((val, c) => {
          const { bg, fg } = heatmapColor(val, rowMax, val === 0, r, scaleMode);
          const title =
            scaleMode === "row"
              ? `${days[c]} ${slot}: ${val} (row max ${rowMax})`
              : `${days[c]} ${slot}: ${val}`;
          return `<div class="heatmap-cell" title="${title}" style="background:${bg};color:${fg};border-color:rgba(255,255,255,0.08)">${val || ""}</div>`;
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
  rangeOrPeriod = "28d",
  captionEl = null,
  now = new Date()
) {
  if (!window.Chart || !canvas) return;

  const scoped = filterEntriesByRange(entries, rangeOrPeriod, now);
  explorerChart?.destroy();

  if (groupBy === "orgasmsBoth") {
    const type = chartType === "pie" ? "pie" : "bar";
    canvas.dataset.chartKind = type;
    const selfStats = sumNumericField(scoped, "orgasmsSelf", 0, 20);
    const partnerStats = sumNumericField(scoped, "orgasmsPartner", 0, 20);

    if (captionEl) {
      captionEl.textContent = `Total orgasms in window — Self: ${selfStats.total} (n=${selfStats.count}), Partner: ${partnerStats.total} (n=${partnerStats.count}).`;
    }

    explorerChart = new Chart(canvas, {
      type,
      plugins: [barValueLabelsPlugin],
      data: {
        labels: ["Self", "Partner"],
        datasets: [
          {
            label: "Total orgasms",
            data: [selfStats.total, partnerStats.total],
            backgroundColor: ["rgba(76, 126, 243, 0.78)", "rgba(52, 211, 153, 0.75)"],
            borderColor: "#1a1d24",
            borderWidth: 1
          }
        ]
      },
      options: buildChartOptions(type, {
        extraScales: { y: { ticks: { precision: 0, color: "#9aa3b2" } } }
      })
    });
    return;
  }

  if (groupBy === "orgasmsSelf" || groupBy === "orgasmsPartner") {
    const type = chartType === "pie" ? "pie" : "bar";
    canvas.dataset.chartKind = type;
    const who = groupBy === "orgasmsSelf" ? "Self" : "Partner";
    const tally = new Map();

    for (const e of scoped) {
      const raw = e?.[groupBy];
      if (raw === "" || raw === null || raw === undefined) continue;
      const n = Number(raw);
      if (!Number.isFinite(n)) continue;
      const key = String(n);
      tally.set(key, (tally.get(key) || 0) + 1);
    }

    const keys = [...tally.keys()].sort((a, b) => Number(a) - Number(b));
    const labels = keys.map((k) => `${k} per session`);
    const data = keys.map((k) => tally.get(k));
    const totalOrgasms = sumNumericField(scoped, groupBy, 0, 20).total;

    if (captionEl) {
      captionEl.textContent = `${who} session counts by orgasm count (total orgasms: ${totalOrgasms}).`;
    }

    explorerChart = new Chart(canvas, {
      type,
      plugins: [barValueLabelsPlugin],
      data: {
        labels,
        datasets: [
          {
            label: `${who} sessions`,
            data,
            backgroundColor:
              type === "pie"
                ? labels.map((_, i) => PALETTE[i % PALETTE.length])
                : "rgba(76, 126, 243, 0.78)",
            borderColor: "#1a1d24",
            borderWidth: 1
          }
        ]
      },
      options: buildChartOptions(type, {
        extraScales: { y: { ticks: { precision: 0, color: "#9aa3b2" } } }
      })
    });
    return;
  }

  if (groupBy === "enjoymentBoth") {
    canvas.dataset.chartKind = "bar";
    const selfDist = ratingDistribution(scoped, "enjoymentSelf");
    const partnerDist = ratingDistribution(scoped, "enjoymentPartner");
    const labels = ["1★", "2★", "3★", "4★", "5★"];
    const selfData = [1, 2, 3, 4, 5].map((k) => selfDist[k]);
    const partnerData = [1, 2, 3, 4, 5].map((k) => partnerDist[k]);

    if (captionEl) {
      captionEl.textContent = `1–5★ counts in selected window — Self: ${selfData.reduce((a, b) => a + b, 0)} rated, Partner: ${partnerData.reduce((a, b) => a + b, 0)} rated.`;
    }

    explorerChart = new Chart(canvas, {
      type: "bar",
      plugins: [barValueLabelsPlugin],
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
      options: buildChartOptions("bar", {
        extraScales: { y: { ticks: { precision: 0, color: "#9aa3b2" } } }
      })
    });
    return;
  }

  if (groupBy === "enjoymentSelf" || groupBy === "enjoymentPartner") {
    const type = chartType === "pie" ? "pie" : "bar";
    canvas.dataset.chartKind = type;
    const dist = ratingDistribution(scoped, groupBy);
    const labels = ["1★", "2★", "3★", "4★", "5★"];
    const data = [1, 2, 3, 4, 5].map((k) => dist[k]);
    const total = data.reduce((a, b) => a + b, 0);
    const who = groupBy === "enjoymentSelf" ? "Self" : "Partner";

    if (captionEl) {
      captionEl.textContent = `${who} enjoyment counts in selected window (${total} rated entries; blanks excluded).`;
    }

    explorerChart = new Chart(canvas, {
      type,
      plugins: [barValueLabelsPlugin],
      data: {
        labels,
        datasets: [
          {
            label: `${who} enjoyment`,
            data,
            backgroundColor:
              type === "pie"
                ? labels.map((_, i) => PALETTE[i % PALETTE.length])
                : "rgba(76, 126, 243, 0.78)",
            borderColor: type === "pie" ? "#1a1d24" : "#5c8af5",
            borderWidth: 1
          }
        ]
      },
      options: buildChartOptions(type, {
        extraScales: { y: { ticks: { precision: 0, color: "#9aa3b2" } } }
      })
    });
    return;
  }

  const type = chartType === "pie" ? "pie" : "bar";
  canvas.dataset.chartKind = type;
  const tally = new Map();
  const isMultiField = ["energy", "positions", "foreplay", "props", "style", "location"].includes(groupBy);

  for (const e of scoped) {
    const raw = e?.[groupBy];
    const vals = Array.isArray(raw) ? raw : [raw || "Unspecified"];
    for (const v of vals) {
      if (!v) continue;
      tally.set(v, (tally.get(v) || 0) + 1);
    }
  }

  if (captionEl) {
    captionEl.textContent =
      isMultiField && type === "pie"
        ? "Note: Multi-select tags can exceed 100% of sessions (counts tag occurrences)."
        : `${scoped.length} session(s) in selected window.`;
  }

  const labels = Array.from(tally.keys());
  const data = labels.map((k) => tally.get(k));

  explorerChart = new Chart(canvas, {
    type,
    plugins: [barValueLabelsPlugin],
    data: {
      labels,
      datasets: [
        {
          label: groupBy,
          data,
          backgroundColor: labels.map((_, i) => PALETTE[i % PALETTE.length]),
          borderColor: "#1a1d24",
          borderWidth: 1
        }
      ]
    },
    options: buildChartOptions(type, {
      extraScales: { y: { ticks: { precision: 0, stepSize: 1, color: "#9aa3b2" } } }
    })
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
  canvas.dataset.chartKind = "line";

  const scoped = filterEntriesByRange(entries, range);
  const bucketKey = (iso) =>
    bucket === "year" ? String(iso || "").slice(0, 4) : String(iso || "").slice(0, 7);

  const periods = Array.from(
    new Set(scoped.map((e) => bucketKey(e.date)).filter((k) => /^\d{4}(-\d{2})?$/.test(k)))
  ).sort();

  trendChart?.destroy();

  if (groupBy === "orgasmsBoth" || groupBy === "orgasmsSelf" || groupBy === "orgasmsPartner") {
    const selfTotals = new Map();
    const partnerTotals = new Map();

    for (const e of scoped) {
      const key = bucketKey(e.date);
      if (!periods.includes(key)) continue;

      const s = Number(e?.orgasmsSelf);
      const p = Number(e?.orgasmsPartner);
      if (e?.orgasmsSelf !== "" && e?.orgasmsSelf != null && Number.isFinite(s)) {
        selfTotals.set(key, (selfTotals.get(key) || 0) + s);
      }
      if (e?.orgasmsPartner !== "" && e?.orgasmsPartner != null && Number.isFinite(p)) {
        partnerTotals.set(key, (partnerTotals.get(key) || 0) + p);
      }
    }

    const datasets = [];
    if (groupBy === "orgasmsBoth" || groupBy === "orgasmsSelf") {
      datasets.push({
        label: "Self orgasms",
        data: periods.map((p) => selfTotals.get(p) || 0),
        borderColor: "#4c7ef3",
        backgroundColor: "#4c7ef3",
        tension: 0.25,
        fill: false
      });
    }
    if (groupBy === "orgasmsBoth" || groupBy === "orgasmsPartner") {
      datasets.push({
        label: "Partner orgasms",
        data: periods.map((p) => partnerTotals.get(p) || 0),
        borderColor: "#34d399",
        backgroundColor: "#34d399",
        tension: 0.25,
        fill: false
      });
    }

    trendChart = new Chart(canvas, {
      type: "line",
      data: { labels: periods, datasets },
      options: {
        ...buildChartOptions("line", {
          maxTicksLimit: isMobileViewport() ? 6 : 12,
          extraScales: { y: { ticks: { precision: 0, color: "#9aa3b2" } } }
        }),
        interaction: { mode: "index", intersect: false }
      }
    });

    if (captionEl) {
      captionEl.textContent = `Total orgasms summed per ${bucket} across the active date range.`;
    }
    return;
  }

  const totals = new Map();
  const seriesMap = new Map();

  for (const e of scoped) {
    const key = bucketKey(e.date);
    if (!periods.includes(key)) continue;
    const raw = e?.[groupBy];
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

  const datasets = chosenLabels.map((label, idx) => ({
    label,
    data: periods.map((p) => seriesMap.get(label)?.get(p) || 0),
    borderColor: TREND_PALETTE[idx % TREND_PALETTE.length],
    backgroundColor: TREND_PALETTE[idx % TREND_PALETTE.length],
    tension: 0.25,
    fill: false
  }));

  trendChart = new Chart(canvas, {
    type: "line",
    data: { labels: periods, datasets },
    options: {
      ...buildChartOptions("line", {
        maxTicksLimit: isMobileViewport() ? 6 : 12,
        extraScales: { y: { ticks: { precision: 0, color: "#9aa3b2" } } }
      }),
      interaction: { mode: "index", intersect: false }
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
    const iso = String(e?.date || "").trim();
    if (!iso) continue;
    countsByDate.set(iso, (countsByDate.get(iso) || 0) + 1);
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
    ]
      .filter(Boolean)
      .join(" ");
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
  canvas.dataset.chartKind = "bar";

  const scoped = filterEntriesByRange(Array.isArray(entries) ? entries : [], range, now);
  const selfDist = ratingDistribution(scoped, "enjoymentSelf");
  const partnerDist = ratingDistribution(scoped, "enjoymentPartner");

  const labels = ["1★", "2★", "3★", "4★", "5★"];
  const selfData = [1, 2, 3, 4, 5].map((k) => selfDist[k]);
  const partnerData = [1, 2, 3, 4, 5].map((k) => partnerDist[k]);

  enjoymentDistChart?.destroy();
  enjoymentDistChart = new Chart(canvas, {
    type: "bar",
    plugins: [barValueLabelsPlugin],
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
    options: buildChartOptions("bar", {
      extraScales: { y: { ticks: { precision: 0, stepSize: 1, color: "#9aa3b2" } } }
    })
  });

  if (captionEl) {
    const selfTotal = selfData.reduce((a, b) => a + b, 0);
    const partnerTotal = partnerData.reduce((a, b) => a + b, 0);
    captionEl.textContent = `Rated entries in window — Self: ${selfTotal}, Partner: ${partnerTotal}.`;
  }
}

