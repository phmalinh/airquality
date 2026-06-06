const csvPath = "aqx_p_432.csv";
const apiInfo = {
  url: "https://data.moenv.gov.tw/api/v2/aqx_p_432",
  language: "zh",
  api_key: "5bb974f3-123f-407f-802c-c63b37e867fc",
  limit: 2000,
};
let allRows = [];
let filteredRows = [];
const charts = {};
const pagination = { currentPage: 1, pageSize: 12 };
let apiTimer = null;

const parseCsv = (csvText) => {
  const lines = csvText.trim().split(/\r?\n/);
  const headers = lines[0].split(",").map((h) => h.trim());
  return lines.slice(1).map((line) => {
    const values = line.split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/).map((value) => {
      const trimmed = value.trim();
      return trimmed.startsWith('"') && trimmed.endsWith('"')
        ? trimmed.slice(1, -1)
        : trimmed;
    });
    const record = {};
    headers.forEach((header, index) => {
      record[header] = values[index] !== undefined ? values[index] : "";
    });
    return record;
  });
};

const toNumber = (value) => {
  if (value === null || value === undefined || value === "") return NaN;
  const normalized = value.replace(/,/g, "").trim();
  return normalized === "-" ? NaN : Number(normalized);
};

const buildSummaryCard = (label, value) => {
  const card = document.createElement("article");
  card.className = "card summary-card";
  card.innerHTML = `<h3>${label}</h3><p>${value}</p>`;
  return card;
};

const round = (value, digits = 1) => (Number.isFinite(value) ? value.toFixed(digits) : "無資料");

const computeMetrics = (rows) => {
  const numericKeys = ["aqi", "so2", "co", "o3", "o3_8hr", "pm10", "pm2.5", "no2", "nox", "no", "co_8hr", "pm2.5_avg", "pm10_avg", "so2_avg"];
  const totals = {};
  const counts = {};
  const statusCounts = {};
  const pollutantCounts = {};
  const countyRecords = {};

  rows.forEach((row) => {
    numericKeys.forEach((key) => {
      const num = toNumber(row[key]);
      if (!Number.isNaN(num)) {
        totals[key] = (totals[key] || 0) + num;
        counts[key] = (counts[key] || 0) + 1;
      }
    });
    const status = row.status || "未判定";
    statusCounts[status] = (statusCounts[status] || 0) + 1;
    const pollutant = row.pollutant || "不明";
    pollutantCounts[pollutant] = (pollutantCounts[pollutant] || 0) + 1;
    const county = row.county || "未判定";
    if (!countyRecords[county]) countyRecords[county] = [];
    countyRecords[county].push(row);
  });

  const summary = {
    totalStations: rows.length,
    uniqueCounties: Object.keys(countyRecords).length,
    statusCounts,
    pollutantCounts,
    countyRecords,
    averages: {},
  };

  Object.keys(totals).forEach((key) => {
    summary.averages[key] = totals[key] / counts[key];
  });

  return summary;
};

const createChart = (canvasId, config) => {
  if (charts[canvasId]) {
    charts[canvasId].destroy();
  }
  const ctx = document.getElementById(canvasId).getContext("2d");
  charts[canvasId] = new Chart(ctx, config);
  return charts[canvasId];
};

const filterRows = () => {
  const selectedCounty = document.getElementById("countyFilter").value;
  const selectedStatus = document.getElementById("statusFilter").value;
  const selectedPollutant = document.getElementById("pollutantFilter") ? document.getElementById("pollutantFilter").value : "";
  const query = document.getElementById("searchInput").value.trim().toLowerCase();

  return allRows.filter((row) => {
    const matchesCounty = selectedCounty ? row.county === selectedCounty : true;
    const matchesStatus = selectedStatus ? row.status === selectedStatus : true;
    const matchesPollutant = selectedPollutant ? (row.pollutant || "") === selectedPollutant : true;
    const text = [row.sitename, row.county, row.aqi, row.pollutant, row.status].join(" ").toLowerCase();
    const matchesSearch = query ? text.includes(query) : true;

    return matchesCounty && matchesStatus && matchesPollutant && matchesSearch;
  });
};

const setFilterOptions = (rows) => {
  const countyFilter = document.getElementById("countyFilter");
  const statusFilter = document.getElementById("statusFilter");
  const pollutantFilter = document.getElementById("pollutantFilter");
  const compareA = document.getElementById("compareCountyA");
  const compareB = document.getElementById("compareCountyB");

  const counties = Array.from(new Set(rows.map((row) => row.county).filter(Boolean))).sort((a, b) => a.localeCompare(b, "zh-Hant"));
  const statuses = Array.from(new Set(rows.map((row) => row.status || "未判定").filter(Boolean))).sort((a, b) => a.localeCompare(b, "zh-Hant"));
  const pollutants = Array.from(new Set(rows.map((row) => row.pollutant || "不明").filter(Boolean))).sort((a, b) => a.localeCompare(b, "zh-Hant"));

  countyFilter.innerHTML = "<option value=''>全部</option>" + counties.map((county) => `<option value="${county}">${county}</option>`).join("");
  statusFilter.innerHTML = "<option value=''>全部</option>" + statuses.map((status) => `<option value="${status}">${status}</option>`).join("");
  if (pollutantFilter) pollutantFilter.innerHTML = "<option value=''>全部</option>" + pollutants.map((p) => `<option value="${p}">${p}</option>`).join("");
  if (compareA && compareB) {
    const opts = "<option value=''>請選擇...</option>" + counties.map((c) => `<option value=\"${c}\">${c}</option>`).join("");
    compareA.innerHTML = opts;
    compareB.innerHTML = opts;
  }
};

const applyFilters = () => {
  filteredRows = filterRows();
  pagination.currentPage = 1;
  const summary = computeMetrics(filteredRows);
  renderSummary(summary, filteredRows);
  renderReport(summary, filteredRows);
  renderConclusion(summary, filteredRows);
  refreshCharts(summary, filteredRows);
  //renderHourlyAqiChart(filteredRows);
  renderTable(filteredRows);
}

const refreshCharts = (summary, rows) => {
  const top10 = [...rows]
    .filter((row) => !Number.isNaN(toNumber(row.aqi)))
    .sort((a, b) => aqi(b) - aqi(a))
    .slice(0, 10);
  const top10Labels = top10.map((row) => `${row.sitename} (${row.county})`);
  const top10Data = top10.map((row) => toNumber(row.aqi));

  const statusLabels = Object.keys(summary.statusCounts);
  const statusData = statusLabels.map((label) => summary.statusCounts[label]);

  const pollutantLabels = Object.keys(summary.pollutantCounts);
  const pollutantData = pollutantLabels.map((label) => summary.pollutantCounts[label]);
    const countyAverages = Object.entries(summary.countyRecords)
    .map(([county, countyRows]) => {
      const valid = countyRows.map((row) => toNumber(row.aqi)).filter((v) => !Number.isNaN(v));
      return {
        county,
        averageAQI: valid.length ? valid.reduce((sum, next) => sum + next, 0) / valid.length : 0,
      };
    })
    .sort((a, b) => b.averageAQI - a.averageAQI)
    .slice(0, 10);

  const countyLabels = countyAverages.map((item) => item.county);
  const countyData = countyAverages.map((item) => round(item.averageAQI, 1));
  // const countyEntries = buildCountyHeatmap(rows).slice(0, 30);
  // const countyLabels = countyEntries.map((item) => item.county);
  // const countyData = countyEntries.map((item) => round(item.avg, 1));
  // const countyColors = countyEntries.map((item) => {
  //   const v = item.avg;
  //   if (v >= 200) return "#7f1d1d";
  //   if (v >= 150) return "#991b1b";
  //   if (v >= 100) return "#ea580c";
  //   if (v >= 50) return "#f59e0b";
  //   return "#10b981";
  // });

  createChart("aqiChart", {
    type: "bar",
    data: {
      labels: top10Labels,
      datasets: [
        {
          label: "AQI",
          data: top10Data,
          backgroundColor: "rgba(59, 130, 246, 0.85)",
          borderRadius: 8,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { display: false } },
      scales: { y: { beginAtZero: true } },
    },
  });

  createChart("statusChart", {
    type: "doughnut",
    data: {
      labels: statusLabels,
      datasets: [
        {
          data: statusData,
          backgroundColor: ["#2563eb", "#10b981", "#f59e0b", "#ef4444", "#6b7280"],
        },
      ],
    },
    options: { responsive: true, maintainAspectRatio: false },
  });

  createChart("countyChart", {
    type: "bar",
    data: {
      labels: countyLabels,
      datasets: [
        {
          label: "平均 AQI",
          data: countyData,
          // backgroundColor: countyColors,
            backgroundColor: "rgba(14, 165, 233, 0.85)",
          borderRadius: 8,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      // plugins: {
      //   legend: { display: false },
      //   tooltip: {
      //     callbacks: {
      //       label: (ctx) => `${ctx.dataset.label}: ${ctx.parsed.y}`,
      //     },
      //   },
      // },
      plugins: { legend: { display: false } },
      scales: { y: { beginAtZero: true } },
    },
  });

  createChart("pollutantChart", {
    type: "pie",
    data: {
      labels: pollutantLabels,
      datasets: [
        {
          data: pollutantData,
          backgroundColor: ["#2563eb", "#7c3aed", "#d97706", "#059669", "#ef4444", "#6b7280"],
        },
      ],
    },
    options: { responsive: true, maintainAspectRatio: false },
  });

  renderHourlyAqiChartFromApi();
    try {
    renderCountyHeatmap(rows);
  } catch (e) {
    console.warn("無法繪製縣市熱度圖:", e);
  }
};

const aqi = (row) => toNumber(row.aqi);

const parseDateKey = (value) => {
  if (!value) return null;
  // Try several parsing strategies to handle different API timestamp formats
  try {
    const tryParse = (v) => {
      if (!v) return null;
      const d = new Date(v);
      return Number.isFinite(d.getTime()) ? d : null;
    };

    // 1) raw value (ISO format)
    let parsed = tryParse(value);
    if (parsed) return parsed;

    // 2) replace '-' with '/' (legacy formats)
    parsed = tryParse(value.replace(/-/g, "/"));
    if (parsed) return parsed;

    // 3) remove timezone offset (some APIs include +08:00 which can break slash format)
    const withoutTZ = value.replace(/(\+|-)\d{2}:?\d{2}$/, "");
    parsed = tryParse(withoutTZ) || tryParse(withoutTZ.replace(/-/g, "/"));
    return parsed;
  } catch (e) {
    return null;
  }
};

const formatTimestampLabel = (date) => {
  const pad = (value) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
};

const formatHourLabel = (date) => {
  const pad = (value) => String(value).padStart(2, "0");
  return `${pad(date.getHours())}:00`;
};

const buildHourlyAqiSeries = (rows) => {
  const now = new Date();
  const buckets = {};

  rows.forEach((row) => {
    const value = toNumber(row.aqi);
    const publishedAt = parseDateKey(row.publishtime);
    if (Number.isNaN(value) || !publishedAt || publishedAt > now) return;

    const hour = new Date(publishedAt);
    hour.setMinutes(0, 0, 0);
    const key = hour.getTime();
    if (!buckets[key]) buckets[key] = { date: hour, total: 0, count: 0 };
    buckets[key].total += value;
    buckets[key].count += 1;
  });

  return Object.values(buckets)
    .sort((a, b) => a.date - b.date)
    .map((bucket) => ({
      date: bucket.date,
      label: formatHourLabel(bucket.date),
      value: Number((bucket.total / bucket.count).toFixed(1)),
      count: bucket.count,
    }));
};

const renderHourlyAqiChart = (rows) => {
  const series = buildHourlyAqiSeries(rows);
  const summaryEl = document.getElementById("hourlyAqiSummary");
  if (summaryEl) {
    const latest = series[series.length - 1];
    summaryEl.textContent = latest
      ? `${series.length} 個時段有資料。最新：${formatTimestampLabel(latest.date)}，平均 AQI ${latest.value}。`
      : "沒有符合時間的資料可用於繪圖。";
  }

  createChart("hourlyAqiChart", {
    type: "line",
    data: {
      labels: series.map((item) => item.label),
      datasets: [
        {
          label: "平均 AQI",
          data: series.map((item) => item.value),
          borderColor: "#0f766e",
          backgroundColor: "rgba(20, 184, 166, 0.16)",
          borderWidth: 2,
          fill: true,
          tension: 0.3,
          pointRadius: 3,
          pointHoverRadius: 6,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: "index", intersect: false },
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            afterLabel: (ctx) => {
              const bucket = series[ctx.dataIndex];
              return bucket ? `So tram: ${bucket.count}` : "";
            },
          },
        },
      },
      scales: {
        y: { beginAtZero: true, title: { display: true, text: "AQI" } },
        x: { ticks: { maxRotation: 45, minRotation: 0 } },
      },
    },
  });
};

const fetchHourlyAqiDataFromApi = async () => {
  const url = `https://data.moenv.gov.tw/api/v2/aqx_p_488?language=zh&api_key=${apiInfo.api_key}`;
  try {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const json = await response.json();
    const records = extractApiRecords(json);
    console.debug("fetchHourlyAqiDataFromApi: records length=", records.length);
    if (records.length) console.debug("sample record:", records[0]);
    return records;
  } catch (error) {
    console.error("Lỗi khi fetch dữ liệu giờ:", error);
    return [];
  }
};

const buildHourlyAqiSeriesFromApi = (records) => {
  const now = new Date();
  const buckets = {};

  records.forEach((record) => {
    const value = toNumber(record.AQI || record.aqi || "");
    const timeField = record.PublishTime || record.publishTime || record.publishtime || record.datacreationdate || record.DataCreationDate || record.datatime || record.datetime || record.time || "";
    const publishedAt = parseDateKey(timeField);
    if (Number.isNaN(value) || !publishedAt || publishedAt > now) return;

    const hour = new Date(publishedAt);
    hour.setMinutes(0, 0, 0);
    const key = hour.getTime();
    if (!buckets[key]) buckets[key] = { date: hour, total: 0, count: 0 };
    buckets[key].total += value;
    buckets[key].count += 1;
  });

  return Object.values(buckets)
    .sort((a, b) => a.date - b.date)
    .map((bucket) => ({
      date: bucket.date,
      label: formatHourLabel(bucket.date),
      value: Number((bucket.total / bucket.count).toFixed(1)),
      count: bucket.count,
    }));
};

const renderHourlyAqiChartFromApi = async () => {
  const records = await fetchHourlyAqiDataFromApi();
  const series = buildHourlyAqiSeriesFromApi(records);
  const summaryEl = document.getElementById("hourlyAqiSummary");
  if (summaryEl) {
    const latest = series[series.length - 1];
    summaryEl.textContent = latest
      ? `${series.length} 個時段有資料。最新：${formatTimestampLabel(latest.date)}，平均 AQI ${latest.value}。`
      : "沒有符合時間的資料可用於繪圖。";
  }

  createChart("hourlyAqiChart", {
    type: "line",
    data: {
      labels: series.map((item) => item.label),
      datasets: [
        {
          label: "平均 AQI",
          data: series.map((item) => item.value),
          borderColor: "#0f766e",
          backgroundColor: "rgba(20, 184, 166, 0.16)",
          borderWidth: 2,
          fill: true,
          tension: 0.3,
          pointRadius: 3,
          pointHoverRadius: 6,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: "index", intersect: false },
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            afterLabel: (ctx) => {
              const bucket = series[ctx.dataIndex];
              return bucket ? `So tram: ${bucket.count}` : "";
            },
          },
        },
      },
      scales: {
        y: { beginAtZero: true, title: { display: true, text: "AQI" } },
        x: { ticks: { maxRotation: 45, minRotation: 0 } },
      },
    },
  });
};



const buildCountyHeatmap = (rows) => {
  const byCounty = {};
  rows.forEach((row) => {
    const county = row.county || "未判定";
    const val = toNumber(row.aqi);
    if (Number.isNaN(val)) return;
    if (!byCounty[county]) byCounty[county] = { total: 0, count: 0 };
    byCounty[county].total += val;
    byCounty[county].count += 1;
  });
  const entries = Object.entries(byCounty).map(([county, v]) => ({ county, avg: v.total / v.count }));
  entries.sort((a, b) => b.avg - a.avg);
  return entries;
};
const renderCountyHeatmap = (rows) => {
  const entries = buildCountyHeatmap(rows).slice(0, 30);
  const labels = entries.map((e) => e.county);
  const data = entries.map((e) => round(e.avg, 1));
  const colors = entries.map((e) => {
    const v = e.avg;
    if (v >= 200) return "#7f1d1d";
    if (v >= 150) return "#991b1b";
    if (v >= 100) return "#ea580c";
    if (v >= 50) return "#f59e0b";
    return "#10b981";
  });
  createChart("countyHeatmap", {
    type: "bar",
    data: { labels, datasets: [{ label: "平均 AQI", data, backgroundColor: colors }] },
    options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true } } },
  });
};

const renderCompareChart = (countyA, countyB) => {
  if (!countyA || !countyB) return;
  const makeSeries = (rows, county) => {
    const filtered = rows.filter((r) => r.county === county && !Number.isNaN(toNumber(r.aqi)) && r.publishtime);
    const series = {};
    filtered.forEach((r) => {
      const d = parseDateKey(r.publishtime);
      if (!d) return;
      const label = formatTimestampLabel(d);
      if (!series[label]) series[label] = { total: 0, count: 0 };
      series[label].total += toNumber(r.aqi);
      series[label].count += 1;
    });
    return Object.entries(series).sort(([a], [b]) => new Date(a) - new Date(b)).map(([label, v]) => ({ label, value: round(v.total / v.count, 1) }));
  };

  const sA = makeSeries(allRows, countyA);
  const sB = makeSeries(allRows, countyB);
  const labels = Array.from(new Set([...sA.map((s) => s.label), ...sB.map((s) => s.label)])).sort((a, b) => new Date(a) - new Date(b));
  const mapA = Object.fromEntries(sA.map((s) => [s.label, s.value]));
  const mapB = Object.fromEntries(sB.map((s) => [s.label, s.value]));
  const dataA = labels.map((l) => mapA[l] ?? null);
  const dataB = labels.map((l) => mapB[l] ?? null);
  // compute simple averages for summary
  const avg = (arr) => {
    const vals = arr.filter((v) => v !== null && !Number.isNaN(v));
    if (!vals.length) return null;
    return (vals.reduce((s, n) => s + n, 0) / vals.length).toFixed(1);
  };
  const avgA = avg(dataA);
  const avgB = avg(dataB);
  const compareSummaryEl = document.getElementById("compareSummary");
  if (compareSummaryEl) {
    compareSummaryEl.textContent = `${countyA} 平均: ${avgA ?? "無資料"} - ${countyB} 平均: ${avgB ?? "無資料"}`;
  }

  createChart("compareChart", {
    type: "line",
    data: {
      labels,
      datasets: [
        {
          label: countyA,
          data: dataA,
          borderColor: "#2563eb",
          backgroundColor: "rgba(37,99,235,0.12)",
          tension: 0.32,
          spanGaps: true,
          pointRadius: 3,
          pointHoverRadius: 6,
          borderWidth: 2,
          fill: "+1",
        },
        {
          label: countyB,
          data: dataB,
          borderColor: "#ef4444",
          backgroundColor: "rgba(239,68,68,0.12)",
          tension: 0.32,
          spanGaps: true,
          pointRadius: 3,
          pointHoverRadius: 6,
          borderWidth: 2,
          fill: false,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: "index", intersect: false },
      plugins: {
        legend: { position: "top" },
        tooltip: {
          mode: "index",
          intersect: false,
          callbacks: {
            label: (ctx) => {
              const v = ctx.parsed?.y;
              return `${ctx.dataset.label}: ${v === null || v === undefined ? "無資料" : v}`;
            },
            afterBody: (items) => {
              if (items.length >= 2) {
                const a = items[0].parsed?.y;
                const b = items[1].parsed?.y;
                if (a != null && b != null) return [`差異: ${ (a - b).toFixed(1) }`];
              }
              return [];
            },
          },
        },
      },
      scales: {
        y: { beginAtZero: true, title: { display: true, text: "AQI" } },
        x: { ticks: { maxRotation: 45, minRotation: 0 } },
      },
    },
  });
};

const createRow = (row) => {
  const tr = document.createElement("tr");
  const columns = [
    "sitename",
    "county",
    "aqi",
    "pollutant",
    "status",
    "pm2.5",
    "pm10",
    "no2",
    "o3",
    "co",
    "publishtime",
  ];
  columns.forEach((key) => {
    const td = document.createElement("td");
    td.textContent = row[key] || "-";
    tr.appendChild(td);
  });
  return tr;
};

const renderTableHeader = () => {
  const table = document.getElementById("dataTable");
  const thead = table.querySelector("thead");
  thead.innerHTML = "";
  const headerRow = document.createElement("tr");
  const headers = ["測站", "縣市", "AQI", "主要污染物", "狀態", "PM2.5", "PM10", "NO2", "O3", "CO", "發布時間"];
  headers.forEach((text) => {
    const th = document.createElement("th");
    th.textContent = text;
    headerRow.appendChild(th);
  });
  thead.appendChild(headerRow);
};

const renderTableBody = (rows) => {
  const tbody = document.getElementById("dataTable").querySelector("tbody");
  tbody.innerHTML = "";
  rows.forEach((row) => tbody.appendChild(createRow(row)));
};

const renderPagination = (rows) => {
  const paginationContainer = document.getElementById("paginationControls");
  const totalPages = Math.ceil(rows.length / pagination.pageSize);
  paginationContainer.innerHTML = "";

  if (rows.length === 0) {
    paginationContainer.innerHTML = "<span class='pagination-empty'>沒有符合條件的資料。</span>";
    return;
  }

  const createButton = (label, page, isActive = false, disabled = false) => {
    const button = document.createElement("button");
    button.textContent = label;
    button.disabled = disabled;
    if (isActive) button.classList.add("active");
    button.addEventListener("click", () => changePage(page, rows));
    return button;
  };

  paginationContainer.appendChild(createButton("<<", 1, false, pagination.currentPage === 1));
  paginationContainer.appendChild(createButton("<", pagination.currentPage - 1, false, pagination.currentPage === 1));

  for (let page = 1; page <= totalPages; page += 1) {
    paginationContainer.appendChild(createButton(page, page, page === pagination.currentPage));
  }

  paginationContainer.appendChild(createButton(">", pagination.currentPage + 1, false, pagination.currentPage === totalPages));
  paginationContainer.appendChild(createButton(">>", totalPages, false, pagination.currentPage === totalPages));
};

const changePage = (page, rows) => {
  const totalPages = Math.ceil(rows.length / pagination.pageSize);
  if (totalPages === 0) {
    renderTableBody([]);
    renderPagination([]);
    return;
  }
  if (page < 1 || page > totalPages) return;
  pagination.currentPage = page;
  const start = (page - 1) * pagination.pageSize;
  const end = start + pagination.pageSize;
  renderTableBody(rows.slice(start, end));
  renderPagination(rows);
};

const renderTable = (rows) => {
  renderTableHeader();
  changePage(1, rows);
};

const downloadCsv = () => {
  if (!filteredRows.length) return;
  const headers = Object.keys(filteredRows[0]);
  const headerLabels = {
    sitename: "測站",
    county: "縣市",
    aqi: "AQI",
    pollutant: "主要污染物",
    status: "狀態",
    so2: "SO2",
    co: "CO",
    o3: "O3",
    o3_8hr: "O3 8小時",
    pm10: "PM10",
    "pm2.5": "PM2.5",
    no2: "NO2",
    nox: "NOx",
    no: "NO",
    wind_speed: "風速",
    wind_direc: "風向",
    publishtime: "發布時間",
    co_8hr: "CO 8小時",
    "pm2.5_avg": "PM2.5 平均",
    pm10_avg: "PM10 平均",
    so2_avg: "SO2 平均",
    longitude: "經度",
    latitude: "緯度",
    siteid: "測站編號",
  };
  const csvContent = [headers.map((key) => headerLabels[key] || key).join(",")].concat(
    filteredRows.map((row) =>
      headers
        .map((key) => {
          const value = row[key] === undefined || row[key] === null ? "" : String(row[key]);
          const escaped = value.replace(/"/g, '""');
          return /[",\n]/.test(escaped) ? `"${escaped}"` : escaped;
        })
        .join(",")
    )
  ).join("\r\n");

  const utf8Bom = "\uFEFF";
  const blob = new Blob([utf8Bom, csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "空氣品質報告.csv";
  link.click();
  URL.revokeObjectURL(url);
};

const normalizeApiRecord = (record) => {
  const normalized = { ...record };
  const keys = Object.keys(record);
  const get = (names) => names.find((name) => keys.includes(name));

  normalized.sitename = record[get(["SiteName", "siteName", "sitename", "測站名稱"])] || record.sitename || "";
  normalized.county = record[get(["County", "county", "縣市"])] || record.county || "";
  normalized.aqi = record[get(["AQI", "aqi", "指標"])] || record.aqi || "";
  normalized.pollutant = record[get(["MajorPollutant", "Pollutant", "pollutant", "主要污染物"])] || record.pollutant || "";
  normalized.status = record[get(["Status", "status", "StatusName", "狀態"])] || record.status || "";
  normalized.publishtime = record[get(["PublishTime", "publishTime", "publishtime", "PublishTime", "datacreationdate", "DataCreationDate", "datatime", "datetime"])] || record.publishtime || record.datacreationdate || "";
  normalized["pm2.5"] = record[get(["PM2.5", "pm2.5", "pm2_5", "PM2_5"])] || record["pm2.5"] || "";
  normalized.pm10 = record[get(["PM10", "pm10"])] || record.pm10 || "";
  normalized.so2 = record[get(["SO2", "so2"])] || record.so2 || "";
  normalized.no2 = record[get(["NO2", "no2"])] || record.no2 || "";
  normalized.o3 = record[get(["O3", "o3"])] || record.o3 || "";
  normalized.co = record[get(["CO", "co"])] || record.co || "";

  return normalized;
};

const extractApiRecords = (json) => {
  if (!json) return [];
  if (Array.isArray(json)) return json;
  if (json.records) return json.records;
  if (json.result && json.result.records) return json.result.records;
  if (json.data) return json.data;
  return [];
};

const setApiStatus = (message) => {
  const statusEl = document.getElementById("apiStatus");
  if (statusEl) statusEl.textContent = message;
};

const fetchApiData = async () => {
  setApiStatus("正在載入 API 資料...");
  try {
    const url = `${apiInfo.url}?language=${encodeURIComponent(apiInfo.language)}&api_key=${encodeURIComponent(apiInfo.api_key)}&limit=${encodeURIComponent(apiInfo.limit)}`;
    const response = await fetch(url);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const json = await response.json();
    const records = extractApiRecords(json);
    const rows = records.map(normalizeApiRecord);
    allRows = rows;
    setFilterOptions(allRows);
    applyFilters();
    setApiStatus(`API 更新時間: ${new Date().toLocaleString("zh-TW")}。系統會每小時自動重新整理。`);
    return true;
  } catch (error) {
    console.error(error);
    setApiStatus(`API 載入錯誤: ${error.message}`);
    return false;
  }
};

const loadCsvFromFile = async () => {
  const response = await fetch(csvPath);
  const csvText = await response.text();
  const rows = parseCsv(csvText);
  allRows = rows;
  setFilterOptions(allRows);
  applyFilters();
};

const startHourlyApiRefresh = () => {
  if (apiTimer) clearInterval(apiTimer);
  apiTimer = setInterval(fetchApiData, 60 * 60 * 1000);
};

const initializeControls = () => {
  document.getElementById("countyFilter").addEventListener("change", applyFilters);
  document.getElementById("statusFilter").addEventListener("change", applyFilters);
  document.getElementById("searchInput").addEventListener("input", applyFilters);
  const csvUpload = document.getElementById("csvUpload");
  if (csvUpload) csvUpload.addEventListener("change", handleCsvUpload);
  const fetchApiBtn = document.getElementById("fetchApiBtn");
  if (fetchApiBtn) {
    fetchApiBtn.addEventListener("click", async () => {
      await fetchApiData();
      startHourlyApiRefresh();
    });
  }
  document.getElementById("downloadCsvBtn").addEventListener("click", downloadCsv);
  const pollutantEl = document.getElementById("pollutantFilter");
  if (pollutantEl) pollutantEl.addEventListener("change", applyFilters);
  const compareBtn = document.getElementById("compareBtn");
  if (compareBtn) {
    compareBtn.addEventListener("click", () => {
      const a = document.getElementById("compareCountyA").value;
      const b = document.getElementById("compareCountyB").value;
      if (!a || !b) return alert("請選擇兩個縣市進行比較。");
      renderCompareChart(a, b);
    });
  }
};

const handleCsvUpload = (ev) => {
  const file = ev.target.files && ev.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = (e) => {
    try {
      const text = e.target.result;
      const rows = parseCsv(text);
      allRows = rows;
      setFilterOptions(allRows);
      applyFilters();
    } catch (err) {
      alert("讀取 CSV 檔案時發生錯誤: " + err.message);
    }
  };
  reader.readAsText(file, "UTF-8");
};

const renderSummary = (summary, rows) => {
  const summaryGrid = document.getElementById("summaryGrid");
  summaryGrid.innerHTML = "";
  summaryGrid.appendChild(buildSummaryCard("監測站數", summary.totalStations));
  summaryGrid.appendChild(buildSummaryCard("縣市數", summary.uniqueCounties));
  summaryGrid.appendChild(buildSummaryCard("最常見狀態", Object.entries(summary.statusCounts).sort((a, b) => b[1] - a[1])[0]?.[0] || "-"));
  summaryGrid.appendChild(buildSummaryCard("最常見主要污染物", Object.entries(summary.pollutantCounts).sort((a, b) => b[1] - a[1])[0]?.[0] || "-"));
  summaryGrid.appendChild(buildSummaryCard("平均 AQI", round(summary.averages.aqi, 1)));
  summaryGrid.appendChild(buildSummaryCard("平均 PM2.5", round(summary.averages["pm2.5"], 1)));
};

const renderReport = (summary, rows) => {
  const validRows = rows.filter((row) => !Number.isNaN(aqi(row)));
  const sortedByAqi = [...validRows].sort((a, b) => aqi(b) - aqi(a));
  const highest = sortedByAqi[0];
  const lowest = sortedByAqi[sortedByAqi.length - 1];
  const highestPM25 = [...rows].filter((row) => !Number.isNaN(toNumber(row["pm2.5"]))).sort((a, b) => toNumber(b["pm2.5"]) - toNumber(a["pm2.5"]))[0];

  document.getElementById("bestStation").textContent = lowest ? `${lowest.sitename}, ${lowest.county} (AQI ${lowest.aqi}, ${lowest.status})` : "沒有資料";
  document.getElementById("worstStation").textContent = highest ? `${highest.sitename}, ${highest.county} (AQI ${highest.aqi}, ${highest.status})` : "沒有資料";
  document.getElementById("highestPM25").textContent = highestPM25 ? `${highestPM25.sitename}, ${highestPM25.county} (PM2.5 ${highestPM25["pm2.5"]})` : "沒有資料";

  const statusCounts = Object.entries(summary.statusCounts).sort((a, b) => b[1] - a[1]);
  const note = `資料中共有 ${summary.totalStations} 個測站。最常見的狀態是 ${statusCounts[0]?.[0] || "未判定"}。出現最多的主要污染物是 ${Object.entries(summary.pollutantCounts).sort((a, b) => b[1] - a[1])[0]?.[0] || "不明"}。`;
  document.getElementById("notes").textContent = note;
};

const renderConclusion = (summary, rows) => {
  const counties = Object.keys(summary.countyRecords).length;
  const highPollution = Object.entries(summary.pollutantCounts).sort((a, b) => b[1] - a[1])[0]?.[0] || "不明";
  const topCounty = Object.entries(summary.countyRecords).sort((a, b) => b[1].length - a[1].length)[0];
  const highestAqi = [...rows].sort((a, b) => aqi(b) - aqi(a))[0]?.sitename || "無資料";
  const lowestAqi = [...rows].sort((a, b) => aqi(a) - aqi(b))[0]?.sitename || "無資料";
  const text = `資料顯示共有 ${summary.totalStations} 個測站，分布於 ${counties} 個縣市。平均 AQI 約為 ${round(summary.averages.aqi, 1)}，其中 ${highPollution} 是最常見的主要污染物。` +
    `測站數最多的縣市是 ${topCounty ? topCounty[0] : "無資料"}。目前污染最高的測站是 ${highestAqi}，空氣最好的測站是 ${lowestAqi}。` +
    `若要降低污染，應持續關注 PM2.5 管制與地方污染排放來源，因為多數測站回報的主要污染物為 ${highPollution}。`;
  document.getElementById("conclusionText").textContent = text;
};

const init = async () => {
  try {
    initializeControls();
    const loaded = await fetchApiData();
    if (!loaded) {
      await loadCsvFromFile();
    }
  } catch (error) {
    console.error("載入或解析 CSV 時發生錯誤:", error);
    document.body.insertAdjacentHTML("beforeend", `<div class=\"error-banner\">資料載入錯誤: ${error.message}</div>`);
  }
};

window.addEventListener("DOMContentLoaded", init);
