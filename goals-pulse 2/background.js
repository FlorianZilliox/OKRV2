/*
 * background.js — couche réseau (lecture + écriture).
 * Deux canaux, un seul transport paramétré (URL + en-têtes) avec repli par onglet :
 *   - townsquare (query texte) : lecture, valeur courante, statut. ROBUSTE.
 *   - persisted-query (hash) : édition départ/cible uniquement. FRAGILE (cf config).
 * Tentative directe depuis le service worker (si cookie SameSite=None), sinon
 * injection dans un onglet Atlassian Home ouvert (first-party, évite le préflight).
 */
"use strict";

importScripts("config.js", "core.js"); // self.GoalsConfig (instance) + self.GoalsCore (logique pure)
var SITE_ID = self.GoalsConfig.SITE_ID;
var GQL = self.GoalsConfig.GQL_ENDPOINT;
var HOME_MATCH = self.GoalsConfig.HOME_MATCH;
var core = self.GoalsCore;

// Sélection de champs d'un Goal, en fragment partagé : sert la lecture groupée
// (core.buildBatchedReadQuery l'enrobe en `fragment GoalFields on Goal`).
var GOAL_FIELDS = [
  "id ari key name",
  "state { value score }",
  "progress { percentage type }",
  "dueDate { label }",
  "targetDate",
  "metricTargets { edges { node {",
  "  id ari startValue targetValue snapshotValue { value }",
  "  metric { name type subType }",
  "} } }",
  "successMeasures(first: 50) { edges { node {",
  "  key name archived",
  "  state { value score }",
  "  progress { percentage }",
  "  metricTargets { edges { node {",
  "    id ari startValue targetValue snapshotValue { value }",
  "    metric { name type subType }",
  "  } } }",
  "} } }"
].join("\n");

var FETCH_CHUNK = 10; // taille max d'un lot aliasé (borne la requête, isole un échec)

var UPDATE_MUTATION = [
  "mutation GoalsPulseUpdate($input: createGoalUpdateInput!) {",
  "  createGoalUpdate(input: $input) {",
  "    update {",
  "      id creationDate",
  "      goal { id key state { value } }",
  "    }",
  "  }",
  "}"
].join("\n");

function body(query, variables) {
  return JSON.stringify({ query: query, variables: variables });
}

// En-têtes du canal townsquare (query texte, robuste).
var TS_HEADERS = { "content-type": "application/json", "atl-client-name": "townsquare-frontend" };

// Canal persisted-query (édition départ/cible, fragile). URL + en-têtes depuis config.
var ET = self.GoalsConfig.EDIT_TARGET;
var PQ_URL = ET.PQ_BASE + ET.PQ_HASH + "?operation=" + ET.OP_NAME;
var PQ_HEADERS = {
  "content-type": "application/json",
  "accept": "application/graphql-response+json, application/json, multipart/mixed;deferSpec=20220824",
  "atl-client-name": "atlassian-frontend-monorepo",
  "x-query-context": ET.QUERY_CONTEXT,
  "x-experimentalapi": ET.EXPERIMENTAL_API,
  "x-request-fallback-to-post-reason": "mutation"
};

// POST depuis le service worker (cross-site : dépend de SameSite du cookie).
function swPostTo(url, headers, bodyString) {
  return fetch(url, { method: "POST", credentials: "include", headers: headers, body: bodyString })
    .then(function (res) { return res.text().then(function (t) { return { ok: res.ok, status: res.status, text: t }; }); })
    .catch(function (e) { return { ok: false, status: 0, text: String(e) }; });
}

// POST injecté dans la page Atlassian (first-party garanti). Autonome : tout passe
// en arguments (url, en-têtes, corps), aucune capture de portée.
function postInPage(url, headers, bodyString) {
  return fetch(url, { method: "POST", credentials: "include", headers: headers, body: bodyString })
    .then(function (res) { return res.text().then(function (t) { return { ok: res.ok, status: res.status, text: t }; }); })
    .catch(function (e) { return { ok: false, status: 0, text: String(e) }; });
}

function parse(text) { try { return JSON.parse(text); } catch (e) { return null; } }
function isLogin(text) { return /^\s*</.test(text || ""); }

// La réponse a-t-elle bien atteint l'API authentifiée (vs page de login) ?
// Tout JSON-objet non-login compte : couvre GraphQL ({data}/{errors}) ET Jira REST
// ({issues}/{errorMessages}). Les erreurs métier sont triées par l'appelant.
function reachedApi(res) {
  if (!res) return false;
  if (res.status === 401 || res.status === 403) return false;
  if (isLogin(res.text)) return false;
  var j = parse(res.text);
  return !!(j && typeof j === "object");
}

// Onglet first-party du host visé (défaut : Atlassian Home). Sert le repli par injection.
function findAtlassianTab(match) {
  return chrome.tabs.query({ url: match || HOME_MATCH }).then(function (tabs) {
    return tabs && tabs.length ? tabs[0] : null;
  });
}

function injectPost(tabId, url, headers, bodyString) {
  return chrome.scripting.executeScript({ target: { tabId: tabId }, func: postInPage, args: [url, headers, bodyString] })
    .then(function (out) { return out && out[0] ? out[0].result : null; })
    .catch(function () { return null; });
}

// Transport commun paramétré par URL + en-têtes : direct, puis onglet.
// Renvoie { source, json } ou { error }.
function transport(url, headers, bodyString, tabMatch) {
  return swPostTo(url, headers, bodyString).then(function (direct) {
    if (reachedApi(direct)) return { source: "service_worker", json: parse(direct.text) };
    return findAtlassianTab(tabMatch).then(function (tab) {
      if (!tab) {
        if (direct.status === 401 || direct.status === 403 || isLogin(direct.text)) {
          return { error: { kind: "session", message: "Session Atlassian requise ou expirée." } };
        }
        return { error: { kind: "no_tab", message: "Ouvre un onglet Atlassian Home pour emprunter ta session." } };
      }
      return injectPost(tab.id, url, headers, bodyString).then(function (viaTab) {
        if (reachedApi(viaTab)) return { source: "page_tab", json: parse(viaTab.text) };
        return { error: { kind: "session", message: "Session non active dans l'onglet Atlassian." } };
      });
    });
  });
}

function gqlError(json) {
  if (json && json.errors && json.errors.length) return json.errors[0].message || "Erreur GraphQL.";
  return null;
}

// Lecture d'un LOT de clés en une requête aliasée. Renvoie [{ key, response }]
// où response a EXACTEMENT la forme de l'ancien handleFetch unitaire
// ({ ok, source, json } | { ok:false, source, error }) : contrat UI↔SW gelé.
// Une erreur de transport au niveau du lot retombe sur chaque clé du lot.
function handleFetchBatch(keys, fields) {
  var built = core.buildBatchedReadQuery(keys, fields || GOAL_FIELDS);
  if (!built) return Promise.resolve([]);
  return transport(GQL, TS_HEADERS, body(built.query, built.variables)).then(function (r) {
    if (r.error) {
      return core.failKeys(keys, r.error).map(function (x) {
        return { key: x.key, response: { ok: false, source: x.error.kind === "no_tab" ? "none" : "service_worker", error: x.error } };
      });
    }
    return core.splitBatchedResponse(r.json, keys).map(function (x) {
      if (x.error) return { key: x.key, response: { ok: false, source: r.source, error: x.error } };
      return { key: x.key, response: { ok: true, source: r.source, json: x.json } };
    });
  });
}

// Lecture de PLUSIEURS clés en un seul message. La page envoie une fois
// FETCH_GOALS avec toute la liste ; on la découpe en lots aliasés et on agrège.
// DÉTERMINISTE : ne dépend pas de l'instant d'arrivée des messages (un coalesceur
// à fenêtre temporelle ne tient pas sur de l'IPC — chaque sendMessage est un
// événement distinct, la microtâche se vide entre deux). Renvoie [{ key, response }].
function handleFetchMany(keys, fields) {
  var list = Array.isArray(keys) ? keys : [];
  var chunks = core.chunk(list, FETCH_CHUNK);
  return Promise.all(chunks.map(function (c) { return handleFetchBatch(c, fields); })).then(function (parts) {
    var out = [];
    parts.forEach(function (part) { part.forEach(function (x) { out.push(x); }); });
    return out;
  });
}

// Fragment d'HISTORIQUE (vue gain) — lourd, donc à la demande seulement.
// Schéma confirmé (documentation/spec-technique-gain.md §1). `MetricValue.value`
// est l'hypothèse la plus probable, à confirmer au 1er appel réel (G4).
var UPDATE_FIELDS = [
  "key",
  "updates(first: 100) { edges { node {",
  "  creationDate",
  "  oldProgress { percentage }  newProgress { percentage }",
  "  metricUpdate { edges { node {",
  "    metric { name type subType }",
  "    oldValue { value }  newValue { value }",
  "    oldStartValue newStartValue oldTargetValue newTargetValue",
  "  } } }",
  "} } }"
].join("\n");

/*
 * Vue ROI — recherche Jira (2ᵉ host, lecture seule). Le coût/période vivent sur
 * les epics. Transport commun réutilisé, avec l'onglet de repli ciblant Jira.
 */
var JIRA = self.GoalsConfig.JIRA;
var JIRA_HEADERS = { "content-type": "application/json", "accept": "application/json" };

// Une page de recherche JQL. Renvoie { source, json } | { error }.
function jiraSearchPage(jql, fields, pageToken) {
  var payload = { jql: jql, fields: fields, maxResults: 100 };
  if (pageToken) payload.nextPageToken = pageToken;
  return transport(JIRA.SEARCH_ENDPOINT, JIRA_HEADERS, JSON.stringify(payload), JIRA.MATCH);
}

// Toutes les pages, accumulées. Une erreur JQL (errorMessages) est remontée, pas avalée.
function jiraSearchAll(jql, fields) {
  var acc = [];
  function page(token) {
    return jiraSearchPage(jql, fields, token).then(function (r) {
      if (r.error) return { error: r.error };
      var j = r.json || {};
      if (Array.isArray(j.errorMessages) && j.errorMessages.length) {
        return { error: { kind: "jira", message: j.errorMessages.join(" ; ") } };
      }
      if (Array.isArray(j.issues)) acc = acc.concat(j.issues);
      if (j.nextPageToken) return page(j.nextPageToken);
      return { source: r.source, issues: acc };
    });
  }
  return page(null);
}

// Coût d'une période : epics filtrés (Build, hors Refusé), champs jours + goal.
function handleRoiFetch(period) {
  var jql = JIRA.JQL.replace("<PERIOD>", period);
  var fields = [JIRA.FIELDS.days, JIRA.FIELDS.goal];
  return jiraSearchAll(jql, fields).then(function (r) {
    if (r.error) return { ok: false, source: r.error.kind === "no_tab" ? "none" : "service_worker", error: r.error };
    return { ok: true, source: r.source, epics: r.issues };
  });
}

function handleUpdate(input) {
  return transport(GQL, TS_HEADERS, body(UPDATE_MUTATION, { input: input })).then(function (r) {
    if (r.error) return { ok: false, error: r.error };
    var err = gqlError(r.json);
    if (err) {
      var kind = /permission|access|forbidden|denied/i.test(err) ? "permission" : "graphql";
      return { ok: false, error: { kind: kind, message: err } };
    }
    var up = r.json.data && r.json.data.createGoalUpdate && r.json.data.createGoalUpdate.update;
    if (!up) return { ok: false, error: { kind: "graphql", message: "Réponse inattendue du serveur." } };
    return { ok: true, source: r.source, update: up };
  });
}

// Édition départ/cible d'une mesure (canal persisted-query fragile). L'identifiant
// est l'ARI COMPLET du metric-target, pas le Relay id. Pas de "query" dans le corps :
// le serveur résout l'opération par le hash de l'URL. Si Atlassian a renuméroté ce
// hash, on reçoit "PersistedQueryNotFound" -> erreur isolée et message clair.
function handleEditTarget(metricTargetAri, startValue, targetValue) {
  var payload = JSON.stringify({
    operationName: ET.OP_NAME,
    variables: {
      metricTargetId: metricTargetAri,
      startValue: startValue,
      targetValue: targetValue,
      metricTargetPeriods: null
    }
  });
  return transport(PQ_URL, PQ_HEADERS, payload).then(function (r) {
    if (r.error) return { ok: false, error: r.error };
    var err = gqlError(r.json);
    if (err) {
      if (/persisted\s*query|persistedquery/i.test(err)) {
        return { ok: false, error: { kind: "pq_stale", message: "Édition départ/cible indisponible : la référence interne d'Atlassian a changé. Hash à rafraîchir dans config.js (EDIT_TARGET.PQ_HASH)." } };
      }
      var kind = /permission|access|forbidden|denied/i.test(err) ? "permission" : "graphql";
      return { ok: false, error: { kind: kind, message: err } };
    }
    // La forme exacte de data n'est pas connue (non capturée) : absence d'erreur = succès.
    return { ok: true, source: r.source };
  });
}

// Ouverture de la page pleine au clic sur l'icône.
var APP_URL = chrome.runtime.getURL("app.html");
chrome.action.onClicked.addListener(function () {
  chrome.tabs.query({ url: APP_URL }).then(function (tabs) {
    if (tabs && tabs.length) {
      chrome.tabs.update(tabs[0].id, { active: true });
      if (tabs[0].windowId !== undefined) chrome.windows.update(tabs[0].windowId, { focused: true });
    } else {
      chrome.tabs.create({ url: APP_URL });
    }
  });
});

// Registre de handlers, miroir du registre d'actions de core. Chaque entrée
// reçoit le message et renvoie une Promesse de réponse, ou null si le message
// est mal formé pour ce type. Ajouter une écriture = une entrée dans
// core.ACTIONS + une entrée ICI ; rien d'autre à toucher.
var HANDLERS = {
  FETCH_GOALS: function (msg) { return Array.isArray(msg.keys) ? handleFetchMany(msg.keys) : null; },
  FETCH_UPDATES: function (msg) { return Array.isArray(msg.keys) ? handleFetchMany(msg.keys, UPDATE_FIELDS) : null; },
  FETCH_ROI: function (msg) { return typeof msg.period === "string" ? handleRoiFetch(msg.period) : null; },
  POST_UPDATE: function (msg) { return msg.input ? handleUpdate(msg.input) : null; },
  POST_EDIT_TARGET: function (msg) { return msg.metricTargetAri ? handleEditTarget(msg.metricTargetAri, msg.startValue, msg.targetValue) : null; }
};

// Garde-fou de cohérence (au chargement) : tout type canonique côté core doit
// avoir un handler ici. Empêche qu'une action ajoutée côté core émette un
// message que le service worker ignorerait en silence.
Object.keys(core.HANDLER_MESSAGE_TYPES).forEach(function (t) {
  if (!HANDLERS[t]) throw new Error("Goals Pulse : handler manquant pour le message " + t);
});

chrome.runtime.onMessage.addListener(function (msg, sender, sendResponse) {
  if (!msg || typeof msg.type !== "string") return;
  var handler = HANDLERS[msg.type];
  if (!handler) return; // type inconnu : on ne répond pas
  var promise = handler(msg);
  if (!promise) return; // message mal formé pour ce type : idem
  promise.then(sendResponse).catch(function (e) {
    sendResponse({ ok: false, source: "none", error: { kind: "network", message: String(e) } });
  });
  return true; // réponse asynchrone
});
