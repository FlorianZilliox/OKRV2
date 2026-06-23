/*
 * core.js — logique pure, sans DOM ni réseau, donc testable hors navigateur.
 * Chargé par popup.html (expose window.GoalsCore) et par selftest.js (module.exports).
 */
(function (root) {
  "use strict";

  // Source de vérité : 7 statuts canoniques d'un Goal Atlassian.
  // phase + score sont les valeurs RÉELLES capturées sur createGoalUpdate
  // (e-tf1.atlassian.net, goal ETF1-414). Les 3 santés vivent sous la phase
  // in_progress et se distinguent par le score 70/50/30 (grille à pas de 20).
  // Le cycle de vie se pilote par la phase, score à null.
  // Libellés = ceux affichés dans l'UI Atlassian de l'instance (capture écran).
  // Ordre = ordre exact du menu déroulant Atlassian.
  var STATUSES = [
    { key: "pending",   label: "En attente",        tone: "idle", phase: "pending",     score: null },
    { key: "on_track",  label: "Sur la bonne voie", tone: "on",   phase: "in_progress", score: 70 },
    { key: "at_risk",   label: "À risque",          tone: "risk", phase: "in_progress", score: 50 },
    { key: "off_track", label: "Compromis",         tone: "off",  phase: "in_progress", score: 30 },
    { key: "done",      label: "Terminé",           tone: "done", phase: "done",        score: null },
    { key: "paused",    label: "Interrompu",        tone: "idle", phase: "paused",      score: null },
    { key: "cancelled", label: "Annulé",            tone: "idle", phase: "cancelled",   score: null }
  ];

  // Index par clé canonique, + alias des libellés que l'API peut renvoyer en lecture.
  var BY_KEY = {};
  STATUSES.forEach(function (s) { BY_KEY[s.key] = s; });
  var ALIASES = {
    on_track: "on_track", "on track": "on_track",
    at_risk: "at_risk", "at risk": "at_risk",
    off_track: "off_track", "off track": "off_track",
    pending: "pending", not_started: "pending", "not started": "pending",
    paused: "paused",
    cancelled: "cancelled", canceled: "cancelled",
    done: "done", achieved: "done", completed: "done", complete: "done"
  };

  function mapStatus(value) {
    var raw = String(value || "").toLowerCase().trim();
    var key = ALIASES[raw] || (BY_KEY[raw] ? raw : null);
    if (key) {
      var s = BY_KEY[key];
      return { value: key, label: s.label, tone: s.tone };
    }
    return { value: raw, label: value || "Statut inconnu", tone: "idle" };
  }

  // Lecture : retrouve le statut canonique depuis la paire (phase, score) brute.
  // C'est l'inverse exact de ce qu'on poste. Si la phase est in_progress,
  // le score tranche entre les 3 santés (au plus proche, par sécurité).
  function statusFromState(phase, score) {
    var p = String(phase || "").toLowerCase().trim();
    if (p === "in_progress") {
      var n = num(score);
      if (n === null) return mapStatus("at_risk"); // in_progress sans score : défaut prudent
      // au plus proche parmi 70/50/30, sans extrapoler hors grille
      var best = null, bestD = Infinity;
      ["on_track", "at_risk", "off_track"].forEach(function (k) {
        var d = Math.abs(BY_KEY[k].score - n);
        if (d < bestD) { bestD = d; best = k; }
      });
      return mapStatus(best);
    }
    var hit = STATUSES.filter(function (s) { return s.phase === p; })[0];
    return hit ? mapStatus(hit.key) : mapStatus(phase);
  }

  // Liste pour l'UI : les statuts proposables dans le sélecteur.
  function statusOptions() {
    return STATUSES.map(function (s) {
      return { key: s.key, label: s.label, tone: s.tone, phase: s.phase, score: s.score };
    });
  }

  function num(v) {
    if (v === null || v === undefined || v === "") return null;
    var n = Number(v);
    return Number.isFinite(n) ? n : null;
  }

  // percentage Atlassian : parfois 0..1, parfois 0..100. On normalise en 0..100.
  function normPct(p) {
    var n = num(p);
    if (n === null) return null;
    if (n >= 0 && n <= 1) return n * 100;
    return n;
  }

  function fmtNum(n) {
    return Number(n).toLocaleString("fr-FR", { maximumFractionDigits: 2 });
  }

  function formatValue(v, metric) {
    var n = num(v);
    if (n === null) return "n/d";
    var hint = ((metric && metric.type) || "") + " " + ((metric && metric.subType) || "");
    if (/percent|pourcent/i.test(hint)) return fmtNum(n) + " %";
    if (/currency|monet|euro/i.test(hint)) return fmtNum(n) + " €";
    return fmtNum(n);
  }

  // Position de la valeur courante sur la piste départ -> cible, en 0..100.
  function computeProgress(mt) {
    var start = num(mt && mt.startValue);
    var target = num(mt && mt.targetValue);
    var current = num(mt && mt.snapshotValue && mt.snapshotValue.value);
    if (start !== null && target !== null && current !== null && target !== start) {
      var p = (current - start) / (target - start);
      return Math.max(0, Math.min(1, p)) * 100;
    }
    return null;
  }

  function edges(conn) {
    if (!conn || !Array.isArray(conn.edges)) return [];
    return conn.edges.map(function (e) { return e && e.node; }).filter(Boolean);
  }

  function toMetric(mt) {
    var metric = mt && mt.metric ? mt.metric : {};
    return {
      relayId: (mt && mt.id) || null,
      targetAri: (mt && mt.ari) || null,
      name: metric.name || "Mesure",
      type: metric.type || null,
      subType: metric.subType || null,
      start: mt && mt.startValue,
      target: mt && mt.targetValue,
      current: mt && mt.snapshotValue ? mt.snapshotValue.value : null,
      startLabel: formatValue(mt && mt.startValue, metric),
      currentLabel: formatValue(mt && mt.snapshotValue ? mt.snapshotValue.value : null, metric),
      targetLabel: formatValue(mt && mt.targetValue, metric),
      barPct: computeProgress(mt)
    };
  }

  // Les labels d'échéance d'Atlassian arrivent en anglais (« December », « June »).
  // On francise les noms de mois, en laissant années/chiffres intacts.
  var MONTHS_EN_FR = {
    january: "janvier", february: "février", march: "mars", april: "avril",
    may: "mai", june: "juin", july: "juillet", august: "août",
    september: "septembre", october: "octobre", november: "novembre", december: "décembre"
  };
  function frenchifyDate(label) {
    return String(label || "").replace(/[A-Za-z]+/g, function (w) {
      return MONTHS_EN_FR[w.toLowerCase()] || w;
    });
  }
  function dateLabel(goal) {
    if (goal && goal.dueDate && goal.dueDate.label) return frenchifyDate(goal.dueDate.label);
    if (goal && goal.targetDate) return frenchifyDate(goal.targetDate);
    return null;
  }

  // Transforme la réponse GraphQL brute en structure simple pour le rendu.
  function normalizeGoal(graphqlJson) {
    var goal = graphqlJson && graphqlJson.data && graphqlJson.data.goal;
    if (!goal) return null;
    var sms = edges(goal.successMeasures).map(function (sm) {
      var st = mapStatus(sm.state && sm.state.value);
      return {
        key: sm.key || null,
        name: sm.name || "Mesure de succès",
        archived: !!sm.archived,
        status: st,
        progressPct: normPct(sm.progress && sm.progress.percentage),
        metrics: edges(sm.metricTargets).map(toMetric)
      };
    }).filter(function (sm) { return !sm.archived; });

    return {
      relayId: goal.id || null,
      ari: goal.ari || null,
      key: goal.key || null,
      name: goal.name || "Objectif",
      status: mapStatus(goal.state && goal.state.value),
      progressPct: normPct(goal.progress && goal.progress.percentage),
      dateLabel: dateLabel(goal),
      directMetrics: edges(goal.metricTargets).map(toMetric),
      successMeasures: sms
    };
  }


  // Construit le summary au format Atlassian Document Format à partir d'une note.
  function adf(note) {
    var text = String(note || "").trim();
    var para = text
      ? { type: "paragraph", content: [{ type: "text", text: text }] }
      : { type: "paragraph" };
    return { version: 1, type: "doc", content: [para] };
  }

  // Input de createGoalUpdate pour mettre à jour une valeur de métrique + note.
  // Volontairement minimal : ne touche ni au score (statut) ni à la date.
  function buildUpdateInput(goalRelayId, metricRelayId, newValue, note) {
    var input = { goalId: goalRelayId, summary: JSON.stringify(adf(note)) };
    var n = num(newValue);
    if (metricRelayId && n !== null) {
      input.metricUpdate = [{ targetId: metricRelayId, newValue: n }];
    }
    return input;
  }

  // Input de createGoalUpdate pour changer le STATUT seul.
  // Pas de metricUpdate : statut et valeur sont deux gestes séparés.
  // statusKey doit être une clé canonique connue (cf. STATUSES) ; sinon null.
  function buildStatusInput(goalRelayId, statusKey, note) {
    var s = BY_KEY[String(statusKey || "").toLowerCase().trim()];
    if (!s) return null; // on refuse d'écrire un statut qu'on n'a pas vérifié
    return {
      goalId: goalRelayId,
      summary: JSON.stringify(adf(note)),
      phase: s.phase,
      score: s.score // null pour les phases de cycle de vie, nombre pour les santés
    };
  }

  /*
   * Registre d'actions d'écriture. UNE action sait : (build) valider/produire son
   * payload, (message) l'emballer pour le bon canal runtime, (describe) se résumer
   * pour le récap. Ajouter une écriture = une entrée ici, sans toucher l'UI :
   * l'éditeur générique consomme ce registre par clé et route via message().
   *
   * build(goalRelayId, params)   -> payload | null   (null = invalide, on n'envoie pas)
   * message(goalRelayId, params) -> { type, ... } | null  (objet prêt pour sendMessage)
   * describe(params, ctx)        -> string           (récap "avant -> après")
   *
   * Deux canaux : POST_UPDATE (createGoalUpdate, townsquare robuste) pour la valeur
   * et le statut ; POST_EDIT_TARGET (persisted-query fragile) pour départ/cible.
   */
  var ACTIONS = {
    metric_value: {
      label: "Mettre à jour la valeur",
      channel: "POST_UPDATE", // canal de transport ; source de vérité du type de message émis
      // params: { metricRelayId, newValue, note }
      build: function (goalRelayId, params) {
        params = params || {};
        if (num(params.newValue) === null) return null; // valeur requise
        return buildUpdateInput(goalRelayId, params.metricRelayId, params.newValue, params.note);
      },
      message: function (goalRelayId, params) {
        var input = this.build(goalRelayId, params);
        return input ? { type: this.channel, input: input } : null;
      },
      describe: function (params, ctx) {
        params = params || {}; ctx = ctx || {};
        var from = ctx.currentLabel == null ? "n/d" : ctx.currentLabel;
        return "Valeur : " + from + "  →  " + params.newValue + (params.note ? "   (+ note)" : "");
      }
    },
    status: {
      label: "Changer le statut",
      channel: "POST_UPDATE",
      // params: { statusKey, note }
      build: function (goalRelayId, params) {
        params = params || {};
        return buildStatusInput(goalRelayId, params.statusKey, params.note); // null si statut inconnu
      },
      message: function (goalRelayId, params) {
        var input = this.build(goalRelayId, params);
        return input ? { type: this.channel, input: input } : null;
      },
      describe: function (params, ctx) {
        params = params || {}; ctx = ctx || {};
        var from = ctx.fromLabel || "—";
        var to = mapStatus(params.statusKey).label;
        return "Statut : " + from + "  →  " + to + (params.note ? "   (+ note)" : "");
      }
    },
    metric_target: {
      label: "Régler départ / cible",
      channel: "POST_EDIT_TARGET",
      // params: { metricTargetAri, startValue, targetValue }
      // Canal persisted-query : pas de note, pas de createGoalUpdate.
      build: function (goalRelayId, params) {
        params = params || {};
        var s = num(params.startValue), t = num(params.targetValue);
        if (!params.metricTargetAri) return null; // ARI complet requis
        if (s === null || t === null) return null; // les deux bornes requises
        if (s === t) return null;                  // départ == cible : progression indéfinie
        return { metricTargetAri: params.metricTargetAri, startValue: s, targetValue: t };
      },
      message: function (goalRelayId, params) {
        var p = this.build(goalRelayId, params);
        return p ? { type: this.channel, metricTargetAri: p.metricTargetAri, startValue: p.startValue, targetValue: p.targetValue } : null;
      },
      describe: function (params, ctx) {
        params = params || {}; ctx = ctx || {};
        var sFrom = ctx.startLabel == null ? "n/d" : ctx.startLabel;
        var tFrom = ctx.targetLabel == null ? "n/d" : ctx.targetLabel;
        return "Départ : " + sFrom + " → " + params.startValue + "    ·    Cible : " + tFrom + " → " + params.targetValue;
      }
    }
  };

  // Types de messages que le service worker DOIT savoir router. DÉRIVÉ du
  // registre : FETCH_GOAL (lecture) + le canal de chaque action d'écriture.
  // Une nouvelle action à canal inédit s'ajoute ici automatiquement → le
  // garde-fou de chargement de background.js échoue tant qu'aucun handler
  // ne couvre ce canal. Plus aucune divergence silencieuse core ↔ SW possible.
  var HANDLER_MESSAGE_TYPES = (function () {
    var s = { FETCH_GOALS: true, FETCH_UPDATES: true, FETCH_ROI: true };
    Object.keys(ACTIONS).forEach(function (k) { if (ACTIONS[k].channel) s[ACTIONS[k].channel] = true; });
    return s;
  })();
  function actionChannels() {
    var out = {};
    Object.keys(ACTIONS).forEach(function (k) { out[k] = ACTIONS[k].channel; });
    return out;
  }

  function hasAction(type) { return !!ACTIONS[type]; }
  function actionLabel(type) { return ACTIONS[type] ? ACTIONS[type].label : type; }
  function buildAction(type, goalRelayId, params) {
    var a = ACTIONS[type];
    return a ? a.build(goalRelayId, params) : null;
  }
  function buildActionMessage(type, goalRelayId, params) {
    var a = ACTIONS[type];
    return a ? a.message(goalRelayId, params) : null;
  }
  function describeAction(type, params, ctx) {
    var a = ACTIONS[type];
    return a ? a.describe(params, ctx) : "";
  }

  /*
   * Lecture groupée (batched read) — fonctions PURES, sans réseau ni DOM.
   * But : collapser N lectures `goalByKey` en une requête aliasée g0..gN-1, puis
   * redécouper la réponse en enveloppes { data: { goal: <node> } } strictement
   * identiques à l'unitaire, pour que normalizeGoal et le contrat SW↔core restent
   * inchangés. La sélection de champs (le fragment) est fournie par l'appelant :
   * core ne connaît pas le schéma GraphQL, il assemble seulement.
   */
  function uniqueKeys(keys) {
    var seen = {}, out = [];
    (keys || []).forEach(function (k) {
      var key = String(k == null ? "" : k).trim();
      if (!key) return;
      if (!Object.prototype.hasOwnProperty.call(seen, key)) { seen[key] = true; out.push(key); }
    });
    return out;
  }

  // buildBatchedReadQuery(keys, fragmentBody) -> { query, variables } | null
  // null si aucune clé exploitable (l'appelant garantit des chunks non vides).
  // Dédoublonne les clés en préservant l'ordre ; alias gN <-> Nème clé unique.
  function buildBatchedReadQuery(keys, fragmentBody) {
    var uniq = uniqueKeys(keys);
    if (!uniq.length) return null;
    var params = uniq.map(function (_, i) { return "$k" + i + ": String!"; }).join(", ");
    var sel = uniq.map(function (_, i) {
      return "  g" + i + ": goalByKey(key: $k" + i + ") { ...GoalFields }";
    }).join("\n");
    var query = "query GoalsPulseReadBatch(" + params + ") {\n" + sel + "\n}\n"
      + "fragment GoalFields on Goal {\n" + (fragmentBody || "") + "\n}";
    var variables = {};
    uniq.forEach(function (k, i) { variables["k" + i] = k; });
    return { query: query, variables: variables };
  }

  // splitBatchedResponse(batchJson, keys) -> [{ key, json } | { key, error }]
  // Réémet { data: { goal: node } } par clé. Mappe une erreur GraphQL sur la
  // clé dont l'alias apparaît dans son `path` ; une erreur sans path (globale)
  // retombe sur les clés non servies ; un node absent/null -> notfound (parité
  // avec l'ancien handleFetch). Les autres clés du lot restent servies.
  function splitBatchedResponse(batchJson, keys) {
    var uniq = uniqueKeys(keys);
    var data = (batchJson && batchJson.data) || {};
    var errs = (batchJson && Array.isArray(batchJson.errors)) ? batchJson.errors : [];
    var errByAlias = {}, globalErr = null;
    errs.forEach(function (e) {
      var alias = e && Array.isArray(e.path) && e.path.length ? String(e.path[0]) : null;
      if (alias) { if (!errByAlias[alias]) errByAlias[alias] = e; }
      else if (!globalErr) globalErr = e;
    });
    return uniq.map(function (key, i) {
      var alias = "g" + i;
      if (errByAlias[alias]) {
        return { key: key, error: { kind: "graphql", message: errByAlias[alias].message || "Erreur GraphQL." } };
      }
      var node = Object.prototype.hasOwnProperty.call(data, alias) ? data[alias] : undefined;
      if (node === null || node === undefined) {
        if (globalErr) return { key: key, error: { kind: "graphql", message: globalErr.message || "Erreur GraphQL." } };
        return { key: key, error: { kind: "notfound", message: "Objectif introuvable ou accès refusé." } };
      }
      return { key: key, json: { data: { goal: node } } };
    });
  }

  // failKeys(keys, error) -> [{ key, error }] : propage une erreur de transport
  // (session/no_tab) de niveau lot à chacune de ses clés. Préserve la détection
  // d'erreur globale côté UI quand tout un chunk échoue.
  function failKeys(keys, error) {
    return uniqueKeys(keys).map(function (key) { return { key: key, error: error }; });
  }

  // chunk(arr, size) -> [[...]] : découpe en groupes d'au plus `size`.
  function chunk(arr, size) {
    var n = Math.max(1, size | 0), out = [];
    var a = Array.isArray(arr) ? arr : [];
    for (var i = 0; i < a.length; i += n) out.push(a.slice(i, i + n));
    return out;
  }

  /*
   * Vue ROI — agrégation pure (coût Jira ↔ impact Goals), sans réseau ni DOM.
   * La jointure se fait par l'UUID de l'ARI : côté Goals `goal.ari`, côté Jira
   * `customfield_10786[].id`. Vérifié réel : ETF1-378 = …goal/ded14e5d-… des deux côtés.
   */

  // Dernier segment d'un ARI (l'UUID après le dernier "/"). null si vide.
  function ariUuid(ari) {
    var s = String(ari == null ? "" : ari);
    if (!s) return null;
    var i = s.lastIndexOf("/");
    var uuid = i >= 0 ? s.slice(i + 1) : s;
    return uuid || null;
  }

  // Coût par goal, agrégé depuis les epics Jira.
  // epics : [{ fields: { <days>: nombre, <goal>: [{ id: ARI }] } }]
  // fieldIds : { days, goal } (les customfield ids). Un temps absent compte 0.
  function aggregateEpicCost(epics, fieldIds) {
    fieldIds = fieldIds || {};
    var dayF = fieldIds.days, goalF = fieldIds.goal, out = {};
    (Array.isArray(epics) ? epics : []).forEach(function (e) {
      var f = (e && e.fields) || {};
      var d = num(f[dayF]); if (d === null) d = 0;
      var goals = Array.isArray(f[goalF]) ? f[goalF] : [];
      goals.forEach(function (g) {
        var uuid = ariUuid(g && g.id);
        if (!uuid) return;
        if (!out[uuid]) out[uuid] = { days: 0, epics: 0 };
        out[uuid].days += d;
        out[uuid].epics += 1;
      });
    });
    return out;
  }

  function eurosFromDays(days, dayRate) {
    var d = num(days), r = num(dayRate);
    if (d === null || r === null) return 0;
    return d * r;
  }

  // Jointure coût ↔ objectifs : une ligne par objectif (TOUS inclus). Les
  // objectifs sans coût Build sur la période sont marqués hasCost=false et
  // retombent en bas du tri (jours décroissants), pour rester visibles mais
  // discrets (variante C). barShare = part du coût max (0 pour les zéro-coût).
  // goals : objectifs normalisés enrichis de `ari` ({ key, name, ari, status, successMeasures }).
  function joinCostToGoals(costByUuid, goals, dayRate) {
    costByUuid = costByUuid || {};
    var rows = (Array.isArray(goals) ? goals : []).map(function (g) {
      var uuid = ariUuid(g && g.ari);
      var c = (uuid && costByUuid[uuid]) || { days: 0, epics: 0 };
      return {
        key: g.key || null,
        name: g.name || "Objectif",
        tone: (g.status && g.status.tone) || "idle",
        days: c.days,
        epics: c.epics,
        euros: eurosFromDays(c.days, dayRate),
        hasCost: c.days > 0,
        measures: (g.successMeasures || []).map(function (sm) { return { key: sm.key, name: sm.name, status: sm.status }; }),
        barShare: 0
      };
    });
    var maxDays = rows.reduce(function (m, r) { return r.days > m ? r.days : m; }, 0);
    rows.forEach(function (r) { r.barShare = maxDays > 0 ? r.days / maxDays : 0; });
    rows.sort(function (a, b) { return b.days - a.days; }); // les zéro-coût (0 j) tombent en bas
    return rows;
  }

  /*
   * Gain (vs coût) — fonctions PURES sur l'historique des mises à jour.
   * Schéma confirmé (cf. documentation/spec-technique-gain.md §1) : goal.updates
   * → GoalUpdate { creationDate, old/newProgress.percentage, metricUpdate →
   * GoalMetricUpdate { metric, old/newValue.value, old/newStartValue, old/newTargetValue } }.
   * Le gain est « mouvement vers la cible » ; la direction est encodée dans la
   * progression (calculée par Atlassian depuis départ→cible), donc agnostique au sens.
   */
  function isMonetary(metric) {
    var hint = ((metric && metric.type) || "") + " " + ((metric && metric.subType) || "");
    return /currency|monet|euro/i.test(hint);
  }

  // "Q2-2026" -> { start, end } en ISO (end exclusif = début du trimestre suivant). null si invalide.
  function quarterBounds(period) {
    var m = /^Q([1-4])-(\d{4})$/.exec(String(period == null ? "" : period).trim());
    if (!m) return null;
    var q = Number(m[1]), year = Number(m[2]);
    var startMonth = (q - 1) * 3 + 1;          // 1, 4, 7, 10
    var endYear = q === 4 ? year + 1 : year;
    var endMonth = q === 4 ? 1 : q * 3 + 1;    // 4, 7, 10, 1(année+1)
    function iso(y, mo) { return y + "-" + (mo < 10 ? "0" + mo : mo) + "-01T00:00:00.000Z"; }
    return { start: iso(year, startMonth), end: iso(endYear, endMonth) };
  }

  // Aplatit goal.updates en une série triée chronologiquement. Une mesure-feuille
  // a une métrique par update (metricUpdate.edges[0]). isReset = départ/cible a changé.
  function parseUpdates(goalJson) {
    var edges = goalJson && goalJson.updates && Array.isArray(goalJson.updates.edges) ? goalJson.updates.edges : [];
    var out = edges.map(function (e) {
      var n = (e && e.node) || {};
      var mu = n.metricUpdate && Array.isArray(n.metricUpdate.edges) && n.metricUpdate.edges[0] ? n.metricUpdate.edges[0].node : null;
      var metric = mu && mu.metric ? mu.metric : null;
      var startOld = mu ? num(mu.oldStartValue) : null, startNew = mu ? num(mu.newStartValue) : null;
      var targetOld = mu ? num(mu.oldTargetValue) : null, targetNew = mu ? num(mu.newTargetValue) : null;
      var reset = (startOld !== null && startNew !== null && startOld !== startNew) ||
                  (targetOld !== null && targetNew !== null && targetOld !== targetNew);
      return {
        date: n.creationDate || null,
        progressOld: normPct(n.oldProgress && n.oldProgress.percentage),
        progressNew: normPct(n.newProgress && n.newProgress.percentage),
        metric: metric ? { name: metric.name || null, type: metric.type || null, subType: metric.subType || null, monetary: isMonetary(metric) } : null,
        valueOld: mu ? num(mu.oldValue && mu.oldValue.value) : null,
        valueNew: mu ? num(mu.newValue && mu.newValue.value) : null,
        startOld: startOld, startNew: startNew, targetOld: targetOld, targetNew: targetNew,
        isReset: reset
      };
    }).filter(function (u) { return u.date; });
    out.sort(function (a, b) { return a.date < b.date ? -1 : (a.date > b.date ? 1 : 0); });
    return out;
  }

  // Somme reset-safe des incréments : on cumule les deltas hors reset (un reset
  // re-base la piste, ce n'est ni gain ni perte). Sentiment = signe de la progression.
  function reduceGain(list) {
    var progressGain = 0, valueGain = 0, resetCount = 0, count = 0, monetary = false, unit = null;
    (Array.isArray(list) ? list : []).forEach(function (u) {
      if (u.metric) { monetary = monetary || !!u.metric.monetary; if (unit === null) unit = u.metric.subType || u.metric.type || null; }
      if (u.isReset) { resetCount++; return; }
      count++;
      if (u.progressOld !== null && u.progressNew !== null) progressGain += (u.progressNew - u.progressOld);
      if (u.valueOld !== null && u.valueNew !== null) valueGain += (u.valueNew - u.valueOld);
    });
    return {
      progressGain: progressGain, valueGain: valueGain, unit: unit, monetary: monetary,
      sentiment: progressGain > 0 ? "on" : (progressGain < 0 ? "off" : "idle"),
      resetCount: resetCount, count: count
    };
  }

  // Gain sur une fenêtre [startISO, endISO) (comparaison lexicale ISO) et gain global.
  function gainOverWindow(updates, startISO, endISO) {
    var inWin = (Array.isArray(updates) ? updates : []).filter(function (u) {
      return u.date && u.date >= startISO && u.date < endISO;
    });
    return reduceGain(inWin);
  }
  function gainGlobal(updates) { return reduceGain(updates); }

  var api = {
    mapStatus: mapStatus,
    statusFromState: statusFromState,
    statusOptions: statusOptions,
    formatValue: formatValue,
    computeProgress: computeProgress,
    normPct: normPct,
    normalizeGoal: normalizeGoal,
    adf: adf,
    buildUpdateInput: buildUpdateInput,
    buildStatusInput: buildStatusInput,
    hasAction: hasAction,
    actionLabel: actionLabel,
    buildAction: buildAction,
    buildActionMessage: buildActionMessage,
    describeAction: describeAction,
    buildBatchedReadQuery: buildBatchedReadQuery,
    splitBatchedResponse: splitBatchedResponse,
    failKeys: failKeys,
    chunk: chunk,
    ariUuid: ariUuid,
    aggregateEpicCost: aggregateEpicCost,
    eurosFromDays: eurosFromDays,
    joinCostToGoals: joinCostToGoals,
    quarterBounds: quarterBounds,
    parseUpdates: parseUpdates,
    gainOverWindow: gainOverWindow,
    gainGlobal: gainGlobal,
    HANDLER_MESSAGE_TYPES: HANDLER_MESSAGE_TYPES,
    actionChannels: actionChannels,
    STATUSES: STATUSES
  };

  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (root) root.GoalsCore = api;
})(typeof self !== "undefined" ? self : (typeof window !== "undefined" ? window : this));
