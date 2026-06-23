/*
 * popup.js — contrôleur. Orchestration seule : charge les objectifs suivis,
 * insère le rendu (GoalsRender) dans le conteneur, gère la config et les états.
 * Primitives DOM -> GoalsUI ; logique data -> GoalsCore ; rendu -> GoalsRender ;
 * réglages -> GoalsConfig.
 */
"use strict";

var CFG = window.GoalsConfig;
var core = window.GoalsCore;
var UI = window.GoalsUI;
var R = window.GoalsRender;
var el = UI.el;
var clear = UI.clear;

var content = document.getElementById("content");
var contentRoi = document.getElementById("content-roi");
var roiPeriodSel = document.getElementById("roi-period");
var footFresh = document.getElementById("foot-fresh");
var footSrc = document.getElementById("foot-src");
var pulse = document.getElementById("pulse");
var view = "suivi";

var TONE_SEVERITY = { off: 4, risk: 3, idle: 2, on: 1, done: 1 };

/* ---------- clés suivies ---------- */
function parseKey(line) {
  var s = String(line || "").trim();
  if (!s) return null;
  var m = s.match(/\/goal\/([A-Za-z0-9][A-Za-z0-9_-]*)/i);
  if (m) return m[1].toUpperCase();
  var m2 = s.match(/[A-Za-z][A-Za-z0-9]*-\d+/);
  if (m2) return m2[0].toUpperCase();
  return s.toUpperCase();
}
function loadKeys() {
  return chrome.storage.local.get({ keys: CFG.DEFAULT_KEYS }).then(function (r) {
    return Array.isArray(r.keys) && r.keys.length ? r.keys : CFG.DEFAULT_KEYS;
  });
}
function saveKeys(arr) { return chrome.storage.local.set({ keys: arr }); }

/* ---------- pied + pulse ---------- */
function setFooter(source) {
  footFresh.textContent = "Actualisé à " + new Date().toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
  if (source === "service_worker") {
    footSrc.textContent = "via service worker"; footSrc.classList.remove("hidden");
  } else if (source === "page_tab") {
    footSrc.textContent = "via onglet Atlassian"; footSrc.classList.remove("hidden");
  } else { footSrc.classList.add("hidden"); }
}
function setPulse(goals) {
  var worst = "on";
  goals.forEach(function (g) {
    if ((TONE_SEVERITY[g.status.tone] || 0) > (TONE_SEVERITY[worst] || 0)) worst = g.status.tone;
  });
  pulse.className = "top__pulse bg-" + worst;
}

/* ---------- chargement ---------- */
function showSkeletons(n) {
  clear(content);
  var list = el("div", { class: "list" });
  for (var i = 0; i < n; i++) list.appendChild(el("div", { class: "skel" }));
  content.appendChild(list);
}
// Une seule requête pour toutes les clés : le service worker découpe en lots
// aliasés. Renvoie [{ key, resp }] dans l'ordre des clés.
function fetchGoals(keys) {
  return chrome.runtime.sendMessage({ type: "FETCH_GOALS", keys: keys }).then(function (arr) {
    if (!Array.isArray(arr)) {
      var m = "Réponse inattendue du service worker.";
      return keys.map(function (k) { return { key: k, resp: { ok: false, source: "none", error: { kind: "network", message: m } } }; });
    }
    return arr.map(function (x) { return { key: x.key, resp: x.response }; });
  });
}
function openHomeTab() { chrome.tabs.create({ url: CFG.HOME_URL }); }

function renderGlobalError(globalErr) {
  var openBtn = el("button", { class: "btn btn--primary", text: "Ouvrir Atlassian Home" });
  openBtn.addEventListener("click", openHomeTab);
  var retryBtn = el("button", { class: "linkish", text: "Réessayer" });
  retryBtn.addEventListener("click", load);
  var title = globalErr.kind === "no_tab" ? "Session à emprunter" : "Session Atlassian requise";
  var box = R.buildStateBox(title, globalErr.message + " Puis réessaie.", [openBtn, el("div", { style: "height:10px" }), retryBtn]);
  clear(content);
  content.appendChild(box);
  setFooter(null);
}

var loading = false;
var reloadPending = false;
function load() {
  if (loading) { reloadPending = true; return; } // un seul chargement à la fois : la rafale est coalescée
  loading = true;
  footSrc.classList.add("hidden");
  loadKeys().then(function (keys) {
    showSkeletons(keys.length);
    footFresh.textContent = "Chargement…";
    return fetchGoals(keys).then(function (results) {
      var anyOk = results.some(function (r) { return r.resp && r.resp.ok; });
      if (!anyOk) {
        for (var i = 0; i < results.length; i++) {
          var e = results[i].resp && results[i].resp.error;
          if (e && (e.kind === "session" || e.kind === "no_tab")) { renderGlobalError(e); return; }
        }
      }
      var list = el("div", { class: "list" });
      var goals = [];
      var source = null;
      results.forEach(function (r) {
        if (r.resp && r.resp.ok) {
          var g = core.normalizeGoal(r.resp.json);
          if (g) { goals.push(g); list.appendChild(R.renderGoal(g, load)); source = source || r.resp.source; }
          else list.appendChild(R.renderCardError(r.key, "Réponse sans objectif exploitable."));
        } else {
          var msg = (r.resp && r.resp.error && r.resp.error.message) || "Échec de récupération.";
          list.appendChild(R.renderCardError(r.key, msg));
        }
      });
      clear(content);
      content.appendChild(list);
      setFooter(source);
      setPulse(goals);
    });
  }).catch(function () {
    // Échec dur (ex. service worker indisponible sous charge) : pas de squelettes figés.
    var retry = el("button", { class: "linkish", text: "Réessayer" });
    retry.addEventListener("click", load);
    clear(content);
    content.appendChild(R.buildStateBox("Chargement interrompu", "La récupération a échoué.", [retry]));
    footFresh.textContent = "Échec du chargement";
  }).then(function () {
    loading = false;
    if (reloadPending) { reloadPending = false; load(); } // un seul rattrapage après la rafale
  });
}

/* ---------- réglages (taux journalier, partagés avec la vue ROI) ---------- */
function loadSettings() {
  return chrome.storage.local.get({ dayRate: CFG.ROI_DEFAULTS.dayRate, hoursPerDay: CFG.ROI_DEFAULTS.hoursPerDay });
}
function saveSettings(s) { return chrome.storage.local.set(s); }

/* ---------- densité (Compact / Confort), persistée ---------- */
function applyDensity(d) {
  document.documentElement.style.setProperty("--d", d === "compact" ? "0.85" : "1");
  document.getElementById("dens-compact").classList.toggle("tab--active", d === "compact");
  document.getElementById("dens-confort").classList.toggle("tab--active", d !== "compact");
}
function setDensity(d) { applyDensity(d); chrome.storage.local.set({ density: d }); }

/* ---------- vue ROI (coût Jira ↔ impact Goals) ---------- */
function showSkeletonsIn(container, n) {
  clear(container);
  var list = el("div", { class: "list" });
  for (var i = 0; i < n; i++) list.appendChild(el("div", { class: "skel" }));
  container.appendChild(list);
}
function fetchRoi(period) { return chrome.runtime.sendMessage({ type: "FETCH_ROI", period: period }); }

// Historique des mesures, à la demande (clic Gain sur une carte). Renvoie [{ key, resp }].
function fetchUpdates(keys) {
  return chrome.runtime.sendMessage({ type: "FETCH_UPDATES", keys: keys }).then(function (arr) {
    if (!Array.isArray(arr)) return keys.map(function (k) { return { key: k, resp: { ok: false } }; });
    return arr.map(function (x) { return { key: x.key, resp: x.response }; });
  });
}

// Cache des séries d'updates parsées (par clé de mesure) : un toggle Trimestre/Global
// recalcule depuis le cache sans re-télécharger.
var updatesCache = {};
function loadGainsFor(measureKeys, mode, period) {
  var missing = measureKeys.filter(function (k) { return !updatesCache[k]; });
  var pre = missing.length ? fetchUpdates(missing).then(function (results) {
    results.forEach(function (r) {
      var node = r.resp && r.resp.ok && r.resp.json && r.resp.json.data && r.resp.json.data.goal;
      updatesCache[r.key] = node ? core.parseUpdates(node) : [];
    });
  }) : Promise.resolve();
  return pre.then(function () {
    var bounds = mode === "global" ? null : core.quarterBounds(period);
    var gains = {};
    measureKeys.forEach(function (k) {
      var ups = updatesCache[k] || [];
      gains[k] = bounds ? core.gainOverWindow(ups, bounds.start, bounds.end) : core.gainGlobal(ups);
    });
    return gains;
  });
}

function renderRoiError(err) {
  var actions = [];
  if (err.kind === "session" || err.kind === "no_tab") {
    var openBtn = el("button", { class: "btn btn--primary", text: "Ouvrir Jira" });
    openBtn.addEventListener("click", function () { chrome.tabs.create({ url: CFG.JIRA.HOST }); });
    actions.push(openBtn, el("div", { style: "height:10px" }));
  }
  var retry = el("button", { class: "linkish", text: "Réessayer" });
  retry.addEventListener("click", loadRoi);
  actions.push(retry);
  clear(contentRoi);
  contentRoi.appendChild(R.buildStateBox("Données Jira indisponibles", (err.message || "Échec.") + " (host e-tf1.atlassian.net)", actions));
  setFooter(null);
  footFresh.textContent = "Échec du chargement";
}

var roiLoading = false;
function loadRoi() {
  if (roiLoading) return;
  roiLoading = true;
  footSrc.classList.add("hidden");
  showSkeletonsIn(contentRoi, 6);
  footFresh.textContent = "Chargement…";
  var period = roiPeriodSel.value || (CFG.ROI_PERIODS && CFG.ROI_PERIODS[0]) || "";
  var F = CFG.JIRA.FIELDS;
  Promise.all([loadSettings(), fetchGoals(CFG.ROI_OBJECTIVES), fetchRoi(period)]).then(function (res) {
    var settings = res[0], goalsRes = res[1], roiResp = res[2];
    if (!roiResp || !roiResp.ok) { renderRoiError((roiResp && roiResp.error) || { kind: "network", message: "Échec Jira." }); return; }
    var goals = [];
    goalsRes.forEach(function (r) { if (r.resp && r.resp.ok) { var g = core.normalizeGoal(r.resp.json); if (g) goals.push(g); } });
    var epics = roiResp.epics || [];
    var cost = core.aggregateEpicCost(epics, { days: F.days, goal: F.goal });
    var rows = core.joinCostToGoals(cost, goals, settings.dayRate);
    var totalDays = epics.reduce(function (s, e) { var d = e.fields && e.fields[F.days]; return s + (typeof d === "number" ? d : 0); }, 0);
    clear(contentRoi);
    contentRoi.appendChild(R.renderRoiTotal({ period: period, epics: epics.length, days: totalDays, euros: core.eurosFromDays(totalDays, settings.dayRate) }));
    if (rows.length) {
      var list = el("div", { class: "list list--roi" });
      var gainOpts = { loadGains: function (keys, mode) { return loadGainsFor(keys, mode, period); } };
      rows.forEach(function (row) { list.appendChild(R.renderRoiCard(row, gainOpts)); });
      contentRoi.appendChild(list);
    } else {
      contentRoi.appendChild(R.buildStateBox("Aucun coût sur " + period, "Aucun objectif suivi n'a d'epic Build sur cette période.", []));
    }
    setFooter(roiResp.source);
  }).catch(function () {
    renderRoiError({ kind: "network", message: "La récupération a échoué." });
  }).then(function () { roiLoading = false; });
}

/* ---------- bascule de vue ---------- */
function setView(v) {
  view = v;
  var roi = v === "roi";
  document.getElementById("tab-suivi").classList.toggle("tab--active", !roi);
  document.getElementById("tab-roi").classList.toggle("tab--active", roi);
  content.classList.toggle("hidden", roi);
  contentRoi.classList.toggle("hidden", !roi);
  roiPeriodSel.classList.toggle("hidden", !roi);
  if (roi && !contentRoi.firstChild) loadRoi(); // chargement paresseux au 1er accès
}
function refreshCurrent() { if (view === "roi") loadRoi(); else load(); }

/* ---------- configuration ---------- */
var config = document.getElementById("config");
var keysArea = document.getElementById("keys");
var dayRateInput = document.getElementById("cfg-dayrate");
var hoursInput = document.getElementById("cfg-hours");
var hourlyOut = document.getElementById("cfg-hourly");
function updateHourly() {
  var d = parseFloat(dayRateInput.value), h = parseFloat(hoursInput.value);
  hourlyOut.textContent = (isFinite(d) && isFinite(h) && h > 0)
    ? "≈ " + (d / h).toLocaleString("fr-FR", { maximumFractionDigits: 2 }) + " €/h" : "";
}
function openConfig() {
  Promise.all([loadKeys(), loadSettings()]).then(function (r) {
    keysArea.value = r[0].join("\n");
    dayRateInput.value = r[1].dayRate;
    hoursInput.value = r[1].hoursPerDay;
    updateHourly();
    config.classList.remove("hidden");
    keysArea.focus();
  });
}
function closeConfig() { config.classList.add("hidden"); }
function saveConfig() {
  var keys = keysArea.value.split("\n").map(parseKey).filter(Boolean);
  if (!keys.length) keys = CFG.DEFAULT_KEYS.slice();
  var dr = parseFloat(dayRateInput.value), hp = parseFloat(hoursInput.value);
  var settings = {
    dayRate: isFinite(dr) && dr > 0 ? dr : CFG.ROI_DEFAULTS.dayRate,
    hoursPerDay: isFinite(hp) && hp > 0 ? hp : CFG.ROI_DEFAULTS.hoursPerDay
  };
  Promise.all([saveKeys(keys), saveSettings(settings)]).then(function () { closeConfig(); refreshCurrent(); });
}

/* ---------- événements ---------- */
dayRateInput.addEventListener("input", updateHourly);
hoursInput.addEventListener("input", updateHourly);
document.getElementById("tab-suivi").addEventListener("click", function () { setView("suivi"); });
document.getElementById("tab-roi").addEventListener("click", function () { setView("roi"); });
document.getElementById("dens-compact").addEventListener("click", function () { setDensity("compact"); });
document.getElementById("dens-confort").addEventListener("click", function () { setDensity("confort"); });
chrome.storage.local.get({ density: "confort" }).then(function (r) { applyDensity(r.density); });
(CFG.ROI_PERIODS || []).forEach(function (p, i) {
  var o = el("option", { value: p, text: p });
  if (i === 0) o.selected = true;
  roiPeriodSel.appendChild(o);
});
roiPeriodSel.addEventListener("change", loadRoi);
document.getElementById("btn-refresh").addEventListener("click", refreshCurrent);
document.getElementById("btn-config").addEventListener("click", function () {
  if (config.classList.contains("hidden")) openConfig(); else closeConfig();
});
document.getElementById("btn-save").addEventListener("click", saveConfig);
document.getElementById("btn-cancel").addEventListener("click", closeConfig);

load();
