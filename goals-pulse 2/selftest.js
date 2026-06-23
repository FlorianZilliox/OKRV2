/* selftest.js — vérifie la transformation des données hors navigateur (node selftest.js). */
var core = require("./core.js");
var assert = require("assert");

/* Fixture calée sur la forme réelle de la réponse Atlassian. Réservée aux tests :
   plus aucune donnée fictive dans le code de production depuis le retrait du mode démo. */
var DEMO_DATA = {
  data: {
    goal: {
      key: "ETF1-414",
      name: "Augmenter l'engagement sur le player vidéo",
      state: { value: "at_risk" },
      progress: { percentage: 58, type: "metric" },
      dueDate: { label: "31 déc. 2026" },
      targetDate: "2026-12-31",
      metricTargets: { edges: [] },
      successMeasures: {
        edges: [
          { node: {
            key: "ETF1-415", name: "Temps de visionnage moyen par session",
            archived: false, state: { value: "on_track" },
            progress: { percentage: 72 },
            metricTargets: { edges: [ { node: {
              startValue: "4.2", targetValue: "8", snapshotValue: { value: "6.9" },
              metric: { name: "Minutes / session", type: "NUMBER", subType: null }
            } } ] }
          } },
          { node: {
            key: "ETF1-416", name: "Taux de complétion des contenus",
            archived: false, state: { value: "at_risk" },
            progress: { percentage: 45 },
            metricTargets: { edges: [ { node: {
              startValue: "38", targetValue: "60", snapshotValue: { value: "47" },
              metric: { name: "Complétion", type: "PERCENTAGE", subType: "PERCENTAGE" }
            } } ] }
          } },
          { node: {
            key: "ETF1-417", name: "Réduction du taux d'abandon au démarrage",
            archived: false, state: { value: "off_track" },
            progress: { percentage: 20 },
            metricTargets: { edges: [ { node: {
              startValue: "22", targetValue: "10", snapshotValue: { value: "19" },
              metric: { name: "Abandon au play", type: "PERCENTAGE", subType: "PERCENTAGE" }
            } } ] }
          } }
        ]
      }
    }
  }
};

var fails = 0;
function check(label, cond) {
  if (cond) { console.log("  ok   " + label); }
  else { console.log("  FAIL " + label); fails++; }
}

console.log("1. mapStatus (libellés = capture UI e-tf1)");
check("on_track -> tone on", core.mapStatus("on_track").tone === "on");
check("on_track -> 'Sur la bonne voie'", core.mapStatus("on_track").label === "Sur la bonne voie");
check("at_risk -> 'À risque'", core.mapStatus("at_risk").label === "À risque");
check("off_track -> 'Compromis'", core.mapStatus("off_track").label === "Compromis");
check("off_track -> tone off", core.mapStatus("off_track").tone === "off");
check("done -> 'Terminé'", core.mapStatus("done").label === "Terminé");
check("paused -> 'Interrompu'", core.mapStatus("paused").label === "Interrompu");
check("pending -> 'En attente'", core.mapStatus("pending").label === "En attente");
check("cancelled -> 'Annulé'", core.mapStatus("cancelled").label === "Annulé");
check("valeur inconnue -> idle", core.mapStatus("zorglub").tone === "idle");

console.log("2. normPct");
check("0.58 traité comme 58 %", Math.abs(core.normPct(0.58) - 58) < 1e-6);
check("72 reste 72", core.normPct(72) === 72);
check("null reste null", core.normPct(null) === null);

console.log("3. formatValue");
check("pourcentage", core.formatValue("47", { type: "PERCENTAGE" }) === "47 %");
check("nombre nul -> n/d", core.formatValue(null, { type: "NUMBER" }) === "n/d");

console.log("4. computeProgress (croissant 4.2 -> 8, actuel 6.9)");
var p = core.computeProgress({ startValue: "4.2", targetValue: "8", snapshotValue: { value: "6.9" } });
check("≈ 71 %", Math.abs(p - 71.05) < 0.5);

console.log("5. computeProgress (décroissant 22 -> 10, actuel 19) : on veut une progression faible");
var p2 = core.computeProgress({ startValue: "22", targetValue: "10", snapshotValue: { value: "19" } });
check("≈ 25 %", Math.abs(p2 - 25) < 0.5);

console.log("6. normalizeGoal sur le jeu de démo");
var g = core.normalizeGoal(DEMO_DATA);
check("goal non null", g !== null);
check("clé ETF1-414", g.key === "ETF1-414");
check("statut global = risk", g.status.tone === "risk");
check("3 mesures de succès", g.successMeasures.length === 3);
check("1re mesure a une métrique", g.successMeasures[0].metrics.length === 1);
check("currentLabel formaté", g.successMeasures[0].metrics[0].currentLabel === "6,9");
check("barPct calculé", typeof g.successMeasures[0].metrics[0].barPct === "number");

check("échéance anglaise -> français (December -> décembre)", core.normalizeGoal({ data: { goal: { key: "K", name: "G", state: { value: "on_track" }, progress: { percentage: 0 }, dueDate: { label: "December" }, metricTargets: { edges: [] }, successMeasures: { edges: [] } } } }).dateLabel === "décembre");
check("échéance avec année (June 2026 -> juin 2026)", core.normalizeGoal({ data: { goal: { key: "K", name: "G", state: { value: "on_track" }, progress: { percentage: 0 }, dueDate: { label: "June 2026" }, metricTargets: { edges: [] }, successMeasures: { edges: [] } } } }).dateLabel === "juin 2026");

console.log("7. normalizeGoal sur réponse vide");
check("data.goal null -> null", core.normalizeGoal({ data: { goal: null } }) === null);
check("réponse d'erreur GraphQL -> null", core.normalizeGoal({ errors: [{ message: "x" }] }) === null);

console.log("8. écriture : ids exposés + input de mutation");
var withIds = core.normalizeGoal({ data: { goal: {
  key: "ETF1-414", name: "G", id: "R29hbDoxMjM",
  state: { value: "on_track" }, progress: { percentage: 50 },
  metricTargets: { edges: [] },
  successMeasures: { edges: [ { node: {
    key: "ETF1-415", name: "M", archived: false, state: { value: "on_track" },
    progress: { percentage: 50 },
    metricTargets: { edges: [ { node: {
      id: "TWV0cmljVGFyZ2V0OjQ1Ng", startValue: "0", targetValue: "10",
      snapshotValue: { value: "4" }, metric: { name: "X", type: "NUMBER" }
    } } ] }
  } } ] }
} } });
check("goal.relayId exposé", withIds.relayId === "R29hbDoxMjM");
check("metric.relayId exposé", withIds.successMeasures[0].metrics[0].relayId === "TWV0cmljVGFyZ2V0OjQ1Ng");

var input = core.buildUpdateInput("R29hbDoxMjM", "TWV0cmljVGFyZ2V0OjQ1Ng", "8", "nouvelle note");
check("goalId dans l'input", input.goalId === "R29hbDoxMjM");
check("metricUpdate ciblé + valeur numérique", input.metricUpdate[0].targetId === "TWV0cmljVGFyZ2V0OjQ1Ng" && input.metricUpdate[0].newValue === 8);
var adfParsed = JSON.parse(input.summary);
check("summary ADF avec la note", adfParsed.content[0].content[0].text === "nouvelle note");

var inputNoVal = core.buildUpdateInput("R29hbDoxMjM", "TWV0cmljVGFyZ2V0OjQ1Ng", "", "juste une note");
check("sans valeur -> pas de metricUpdate", inputNoVal.metricUpdate === undefined);
var adfEmpty = JSON.parse(core.buildUpdateInput("g", null, null, "").summary);
check("note vide -> paragraphe vide valide", adfEmpty.content[0].type === "paragraph" && !adfEmpty.content[0].content);

console.log("9. statut : écriture (phase,score) = captures réelles ETF1-414");
var W = { on_track: [70, "in_progress"], at_risk: [50, "in_progress"], off_track: [30, "in_progress"],
          done: [null, "done"], cancelled: [null, "cancelled"], pending: [null, "pending"] };
Object.keys(W).forEach(function (k) {
  var i = core.buildStatusInput("R29hbDoxMjM", k, "");
  check(k + " -> phase " + W[k][1] + " / score " + JSON.stringify(W[k][0]),
        i && i.phase === W[k][1] && i.score === W[k][0]);
});
check("statut seul -> pas de metricUpdate", !("metricUpdate" in core.buildStatusInput("g", "on_track", "")));
check("statut inconnu -> input null (refus d'écrire)", core.buildStatusInput("g", "bidon", "") === null);

console.log("10. statut : lecture inverse (phase,score) -> clé");
check("(in_progress,70) -> on_track", core.statusFromState("in_progress", 70).value === "on_track");
check("(in_progress,50) -> at_risk", core.statusFromState("in_progress", 50).value === "at_risk");
check("(in_progress,30) -> off_track", core.statusFromState("in_progress", 30).value === "off_track");
check("(done,null) -> done", core.statusFromState("done", null).value === "done");
check("round-trip off_track écrit->relu", (function () {
  var w = core.buildStatusInput("g", "off_track", ""); return core.statusFromState(w.phase, w.score).value === "off_track";
})());

console.log("11. registre d'actions (buildAction / describeAction / actionLabel)");
var av = core.buildAction("metric_value", "Rg", { metricRelayId: "Rm", newValue: "8", note: "n" });
check("metric_value -> metricUpdate ciblé", av && av.metricUpdate[0].targetId === "Rm" && av.metricUpdate[0].newValue === 8);
check("metric_value sans valeur -> null", core.buildAction("metric_value", "Rg", { newValue: "" }) === null);
check("metric_value describe contient l'avant", core.describeAction("metric_value", { newValue: "8", note: "" }, { currentLabel: "6.9" }).indexOf("6.9") > -1);
var as = core.buildAction("status", "Rg", { statusKey: "off_track", note: "" });
check("status off_track -> phase/score 30", as && as.phase === "in_progress" && as.score === 30);
check("status -> pas de metricUpdate", as && !("metricUpdate" in as));
check("status inconnu -> null", core.buildAction("status", "Rg", { statusKey: "bidon" }) === null);
check("status describe from->to", core.describeAction("status", { statusKey: "on_track" }, { fromLabel: "À risque" }).indexOf("Sur la bonne voie") > -1);
check("actionLabel metric_value", core.actionLabel("metric_value") === "Mettre à jour la valeur");
check("actionLabel status", core.actionLabel("status") === "Changer le statut");
check("hasAction inconnu -> false", core.hasAction("nope") === false);
check("buildAction type inconnu -> null", core.buildAction("nope", "Rg", {}) === null);

console.log("12. action metric_target (départ/cible, canal persisted-query)");
var ARI = "ari:cloud:townsquare:SITE:metric-target/uuid";
var at = core.buildAction("metric_target", "Rg", { metricTargetAri: ARI, startValue: "7", targetValue: "11" });
check("metric_target valide -> payload nombres", at && at.startValue === 7 && at.targetValue === 11 && at.metricTargetAri === ARI);
check("metric_target sans ARI -> null", core.buildAction("metric_target", "Rg", { startValue: "7", targetValue: "11" }) === null);
check("metric_target départ==cible -> null", core.buildAction("metric_target", "Rg", { metricTargetAri: ARI, startValue: "5", targetValue: "5" }) === null);
check("metric_target borne vide -> null", core.buildAction("metric_target", "Rg", { metricTargetAri: ARI, startValue: "7", targetValue: "" }) === null);
check("metric_target describe avant->après", core.describeAction("metric_target", { startValue: "7", targetValue: "11" }, { startLabel: "4", targetLabel: "8" }).indexOf("11") > -1);
check("actionLabel metric_target", core.actionLabel("metric_target") === "Régler départ / cible");

console.log("13. buildActionMessage (routage par canal)");
var mv = core.buildActionMessage("metric_value", "Rg", { metricRelayId: "Rm", newValue: "8" });
check("metric_value -> POST_UPDATE + input", mv && mv.type === "POST_UPDATE" && mv.input.metricUpdate[0].newValue === 8);
var ms = core.buildActionMessage("status", "Rg", { statusKey: "off_track" });
check("status -> POST_UPDATE + phase/score", ms && ms.type === "POST_UPDATE" && ms.input.score === 30);
var mt = core.buildActionMessage("metric_target", "Rg", { metricTargetAri: ARI, startValue: "7", targetValue: "11" });
check("metric_target -> POST_EDIT_TARGET + ARI", mt && mt.type === "POST_EDIT_TARGET" && mt.metricTargetAri === ARI && mt.startValue === 7 && mt.targetValue === 11);
check("metric_target -> pas d'input createGoalUpdate", mt && !("input" in mt));
check("buildActionMessage invalide -> null", core.buildActionMessage("metric_target", "Rg", { startValue: "7" }) === null);

console.log("14. lecture groupée : buildBatchedReadQuery (pur)");
var bq = core.buildBatchedReadQuery(["ETF1-1", "ETF1-2"], "id key name");
check("2 clés -> alias g0 et g1", /g0: goalByKey\(key: \$k0\)/.test(bq.query) && /g1: goalByKey\(key: \$k1\)/.test(bq.query));
check("2 variables k0/k1 = clés", bq.variables.k0 === "ETF1-1" && bq.variables.k1 === "ETF1-2");
check("fragment GoalFields présent avec le body", /fragment GoalFields on Goal \{\nid key name\n\}/.test(bq.query));
var bqDup = core.buildBatchedReadQuery(["ETF1-1", "ETF1-1", "ETF1-2"], "id");
check("clés répétées dédoublonnées -> 2 alias", Object.keys(bqDup.variables).length === 2 && bqDup.variables.k0 === "ETF1-1" && bqDup.variables.k1 === "ETF1-2");
var bq1 = core.buildBatchedReadQuery(["ETF1-9"], "id");
check("1 clé -> 1 alias valide", /g0: goalByKey/.test(bq1.query) && !/g1:/.test(bq1.query));
check("aucune clé -> null", core.buildBatchedReadQuery([], "id") === null);

console.log("15. lecture groupée : splitBatchedResponse (pur)");
var nodeA = { id: "RA", key: "ETF1-1", name: "A", state: { value: "on_track" }, progress: { percentage: 50 }, metricTargets: { edges: [] }, successMeasures: { edges: [] } };
var nodeB = { id: "RB", key: "ETF1-2", name: "B", state: { value: "at_risk" }, progress: { percentage: 30 }, metricTargets: { edges: [] }, successMeasures: { edges: [] } };
var keysAB = ["ETF1-1", "ETF1-2"];
var split2 = core.splitBatchedResponse({ data: { g0: nodeA, g1: nodeB } }, keysAB);
check("g0 -> clé[0] en {data:{goal}}", split2[0].key === "ETF1-1" && split2[0].json.data.goal === nodeA);
check("g1 -> clé[1] en {data:{goal}}", split2[1].key === "ETF1-2" && split2[1].json.data.goal === nodeB);
var splitErr = core.splitBatchedResponse({ data: { g0: nodeA, g1: null }, errors: [{ message: "boom", path: ["g1"] }] }, keysAB);
check("erreur path:[g1] -> clé[1] en erreur, clé[0] servie", splitErr[0].json && splitErr[1].error && splitErr[1].error.kind === "graphql" && splitErr[1].error.message === "boom");
var splitNull = core.splitBatchedResponse({ data: { g0: null } }, ["ETF1-1"]);
check("node null sans erreur -> notfound", splitNull[0].error.kind === "notfound");
var splitGlobal = core.splitBatchedResponse({ errors: [{ message: "auth" }] }, ["ETF1-1"]);
check("erreur globale (sans path) -> graphql, pas notfound", splitGlobal[0].error.kind === "graphql" && splitGlobal[0].error.message === "auth");
var failed = core.failKeys(["ETF1-1", "ETF1-2"], { kind: "session", message: "x" });
check("failKeys -> toutes les clés en kind session", failed.length === 2 && failed[0].error.kind === "session" && failed[1].error.kind === "session");
check("chunk(5 elts, 2) -> [[2],[2],[1]]", JSON.stringify(core.chunk([1, 2, 3, 4, 5], 2)) === "[[1,2],[3,4],[5]]");

console.log("16. lecture groupée : round-trip (aucune régression de forme)");
var unitaire = core.normalizeGoal({ data: { goal: nodeA } });
var viaBatch = core.normalizeGoal(core.splitBatchedResponse({ data: { g0: nodeA } }, ["ETF1-1"])[0].json);
check("normalizeGoal(split) === normalizeGoal(unitaire)", JSON.stringify(viaBatch) === JSON.stringify(unitaire) && unitaire !== null);

console.log("17. registre de canaux : couplage actions <-> handlers (anti-divergence)");
var HT = core.HANDLER_MESSAGE_TYPES;
check("FETCH_GOALS dans les types à router", HT.FETCH_GOALS === true);
check("POST_UPDATE dérivé du registre", HT.POST_UPDATE === true);
check("POST_EDIT_TARGET dérivé du registre", HT.POST_EDIT_TARGET === true);
var chans = core.actionChannels();
check("tout canal d'action est un type routable", Object.keys(chans).every(function (k) { return HT[chans[k]] === true; }));
check("message metric_value émet bien son canal", core.buildActionMessage("metric_value", "Rg", { metricRelayId: "Rm", newValue: "8" }).type === chans.metric_value);
check("message status émet bien son canal", core.buildActionMessage("status", "Rg", { statusKey: "off_track" }).type === chans.status);
check("message metric_target émet bien son canal", core.buildActionMessage("metric_target", "Rg", { metricTargetAri: "ari:x", startValue: "1", targetValue: "2" }).type === chans.metric_target);
check("type inconnu hors du jeu routable", HT.POST_NOPE === undefined);

console.log("18. vue ROI : agrégation pure (coût ↔ impact)");
check("ariUuid extrait l'UUID après goal/", core.ariUuid("ari:cloud:townsquare:S:goal/ded14e5d-b7b2") === "ded14e5d-b7b2");
check("ariUuid vide -> null", core.ariUuid("") === null && core.ariUuid(null) === null);
var FID = { days: "customfield_10103", goal: "customfield_10786" };
var epics = [
  { fields: { customfield_10103: 13.59, customfield_10786: [{ id: "ari:x:goal/U1" }] } },
  { fields: { customfield_10103: 5,     customfield_10786: [{ id: "ari:x:goal/U1" }] } },
  { fields: { customfield_10103: null,  customfield_10786: [{ id: "ari:x:goal/U2" }] } }
];
var cost = core.aggregateEpicCost(epics, FID);
check("aggregate : 2 epics même goal -> somme jours", Math.abs(cost.U1.days - 18.59) < 1e-9 && cost.U1.epics === 2);
check("aggregate : temps absent compté 0", cost.U2.days === 0 && cost.U2.epics === 1);
check("eurosFromDays(13.59, 650) = 8833.5", core.eurosFromDays(13.59, 650) === 8833.5);
check("eurosFromDays nuls -> 0", core.eurosFromDays(null, 650) === 0);

var goalsFix = [
  { key: "K1", name: "Gros", ari: "ari:x:goal/U1", status: { tone: "risk" }, successMeasures: [{ name: "m1", status: { value: "pending" } }] },
  { key: "K2", name: "Petit", ari: "ari:x:goal/U3", status: { tone: "on" }, successMeasures: [] },
  { key: "K0", name: "Zéro", ari: "ari:x:goal/U2", status: { tone: "idle" }, successMeasures: [{ name: "mZ", status: { value: "pending" } }] }
];
var costFix = { U1: { days: 18.59, epics: 2 }, U3: { days: 4, epics: 1 }, U2: { days: 0, epics: 1 } };
var rows = core.joinCostToGoals(costFix, goalsFix, 650);
check("join : TOUS les objectifs inclus (zéro-coût compris)", rows.length === 3);
check("join : objectifs avec coût triés desc (K1, K2) et hasCost", rows[0].key === "K1" && rows[1].key === "K2" && rows[0].hasCost === true && rows[1].hasCost === true);
check("join : zéro-coût marqué hasCost=false et trié en bas", rows[2].key === "K0" && rows[2].hasCost === false && rows[2].days === 0 && rows[2].barShare === 0);
check("join : euros et barShare du top", rows[0].euros === 18.59 * 650 && rows[0].barShare === 1);
check("join : barShare proportionnel (K2 = 4/18.59)", Math.abs(rows[1].barShare - 4 / 18.59) < 1e-9);
check("join : mesures portées même sur zéro-coût (360 sous 359)", rows[2].measures.length === 1 && rows[2].measures[0].name === "mZ" && rows[0].measures[0].name === "m1");

console.log("19. vue ROI : round-trip réel (AUT-600 ↔ ETF1-378)");
var etf378 = core.normalizeGoal({ data: { goal: {
  id: "R378", ari: "ari:cloud:townsquare:8f39:goal/ded14e5d-b7b2-4466-8d93-e8b952e3f190",
  key: "ETF1-378", name: "Optimiser la performance", state: { value: "pending" },
  progress: { percentage: 0 }, metricTargets: { edges: [] },
  successMeasures: { edges: [
    { node: { key: "ETF1-406", name: "Amélioration du reach", archived: false, state: { value: "pending" }, progress: { percentage: 0 }, metricTargets: { edges: [] } } },
    { node: { key: "ETF1-403", name: "Evol du CTR", archived: false, state: { value: "pending" }, progress: { percentage: 0 }, metricTargets: { edges: [] } } },
    { node: { key: "ETF1-404", name: "Evol conversion", archived: false, state: { value: "pending" }, progress: { percentage: 0 }, metricTargets: { edges: [] } } },
    { node: { key: "ETF1-405", name: "Volume optim.", archived: false, state: { value: "pending" }, progress: { percentage: 0 }, metricTargets: { edges: [] } } }
  ] }
} } });
check("normalizeGoal expose goal.ari", etf378.ari === "ari:cloud:townsquare:8f39:goal/ded14e5d-b7b2-4466-8d93-e8b952e3f190");
var aut600 = [{ fields: { customfield_10103: 13.59, customfield_10786: [{ id: "ari:cloud:townsquare:8f39:goal/ded14e5d-b7b2-4466-8d93-e8b952e3f190" }] } }];
var roiRows = core.joinCostToGoals(core.aggregateEpicCost(aut600, FID), [etf378], 650);
check("jointure AUT-600 -> ETF1-378 (1 ligne)", roiRows.length === 1 && roiRows[0].key === "ETF1-378");
check("ligne : 13.59 j -> 8833.5 €, 1 epic, 4 mesures", roiRows[0].days === 13.59 && roiRows[0].euros === 8833.5 && roiRows[0].epics === 1 && roiRows[0].measures.length === 4);

console.log("20. gain : historique daté (quarterBounds, parseUpdates, gain reset-safe)");
var qb2 = core.quarterBounds("Q2-2026");
check("quarterBounds Q2-2026 -> avril..juillet", qb2.start === "2026-04-01T00:00:00.000Z" && qb2.end === "2026-07-01T00:00:00.000Z");
var qb4 = core.quarterBounds("Q4-2026");
check("quarterBounds Q4 -> bascule d'année", qb4.start === "2026-10-01T00:00:00.000Z" && qb4.end === "2027-01-01T00:00:00.000Z");
check("quarterBounds invalide -> null", core.quarterBounds("2026") === null);

function upd(date, vO, vN, pO, pN, sO, sN, tO, tN, type) {
  return { node: { creationDate: date, oldProgress: { percentage: pO }, newProgress: { percentage: pN },
    metricUpdate: { edges: [{ node: { metric: { name: "Churn", type: type || "PERCENTAGE", subType: null },
      oldValue: { value: vO }, newValue: { value: vN }, oldStartValue: sO, newStartValue: sN, oldTargetValue: tO, newTargetValue: tN } }] } } };
}
// Mesure décroissante (churn, cible 10) ; updates volontairement en désordre ; 1 reset ; 1 update en Q1.
var goalJson = { updates: { edges: [
  upd("2026-05-20T10:00:00Z", 22, 19, 14, 36, 24, 24, 10, 10),
  upd("2026-05-10T10:00:00Z", 24, 22, 0, 14, 24, 24, 10, 10),
  upd("2026-03-01T10:00:00Z", 25, 24, 0, 7, 24, 24, 10, 10),   // Q1, hors fenêtre Q2
  upd("2026-06-15T10:00:00Z", 19, 19, 36, 0, 24, 19, 10, 8),   // RESET (départ 24->19, cible 10->8)
  upd("2026-06-20T10:00:00Z", 19, 17, 0, 25, 19, 19, 8, 8)
] } };
var ups = core.parseUpdates(goalJson);
check("parseUpdates : 5 updates triées chronologiquement", ups.length === 5 && ups[0].date < ups[1].date && ups[3].date < ups[4].date);
check("parseUpdates : 1 reset détecté (départ/cible changés)", ups.filter(function (u) { return u.isReset; }).length === 1);
check("parseUpdates : mesure non monétaire", ups[0].metric.monetary === false);

var gQ = core.gainOverWindow(ups, qb2.start, qb2.end);
check("gain Q2 : progression reset-safe = 61 (reset exclu, Q1 exclu)", gQ.progressGain === 61 && gQ.resetCount === 1 && gQ.count === 3);
check("gain Q2 : valeur native = -7 (mesure décroissante)", gQ.valueGain === -7);
check("gain Q2 : sentiment 'on' malgré valeur négative (vers la cible)", gQ.sentiment === "on");

var gAll = core.gainGlobal(ups);
check("gain global : inclut le Q1 -> progression 68, 4 updates", gAll.progressGain === 68 && gAll.count === 4);

var gMon = core.gainGlobal(core.parseUpdates({ updates: { edges: [upd("2026-05-01T10:00:00Z", 1000, 3000, 0, 40, 0, 0, 5000, 5000, "CURRENCY")] } }));
check("gain monétaire : détecté + valeur € = +2000", gMon.monetary === true && gMon.valueGain === 2000);

console.log("");
if (fails === 0) { console.log("TOUS LES TESTS PASSENT"); process.exit(0); }
else { console.log(fails + " test(s) en échec"); process.exit(1); }
