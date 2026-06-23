/*
 * render.js — rendu lecture d'un objectif et de ses mesures.
 * Fonctions pures : elles RETOURNENT des nodes, ne touchent à aucun conteneur
 * global (c'est le contrôleur qui insère). Les éditeurs d'écriture sont des
 * habillages minces autour de GoalsUI.buildActionEditor : ici on ne décrit que
 * les CHAMPS propres à chaque action, tout le reste est mutualisé.
 */
(function (root) {
  "use strict";

  var UI = root.GoalsUI;
  var core = root.GoalsCore;
  var el = UI.el;

  /* ---- éditeur : valeur d'une métrique ---- */
  function buildMetricEditor(metric, goalRelayId, onDone) {
    return UI.buildActionEditor({
      type: "metric_value",
      goalRelayId: goalRelayId,
      toggleLabel: "Valeur",
      invalidMsg: "Saisis une valeur numérique.",
      onDone: onDone,
      renderFields: function (panel, host) {
        var current = (metric.current === null || metric.current === undefined) ? "" : String(metric.current);
        var valInput = el("input", { class: "editor__num", type: "number", step: "any" });
        valInput.value = current;
        // Au changement de valeur : on arme la confirmation si elle diffère.
        valInput.addEventListener("change", function () {
          if (valInput.value !== "" && valInput.value !== current) host.arm(); else host.disarm();
        });
        panel.appendChild(el("div", { class: "editor__row" }, [
          el("span", { class: "editor__lbl", text: "Nouvelle valeur" }), valInput
        ]));
        return {
          getParams: function () { return { metricRelayId: metric.relayId, newValue: valInput.value }; },
          getCtx: function () { return { currentLabel: metric.currentLabel }; },
          reset: function () { valInput.value = current; }
        };
      }
    });
  }

  /* ---- éditeur : statut de l'objectif (menu déroulant) ---- */
  function buildStatusEditor(goalRelayId, currentStatusKey, onDone) {
    return UI.buildActionEditor({
      type: "status",
      goalRelayId: goalRelayId,
      toggleLabel: "Statut",
      wrapClass: "editor-wrap--status",
      invalidMsg: "Choisis un statut.",
      onDone: onDone,
      renderFields: function (panel, host) {
        var current = currentStatusKey || "";
        panel.appendChild(el("div", { class: "editor__lbl", text: "Statut" }));
        var sel = el("select", { class: "editor__select" });
        core.statusOptions().forEach(function (opt) {
          var o = el("option", { value: opt.key, text: opt.label });
          if (opt.key === current) o.selected = true;
          sel.appendChild(o);
        });
        // Choisir un statut différent du courant arme directement la confirmation.
        sel.addEventListener("change", function () {
          if (sel.value && sel.value !== current) host.arm(); else host.disarm();
        });
        panel.appendChild(sel);
        return {
          getParams: function () { return { statusKey: sel.value }; },
          getCtx: function () { return { fromLabel: currentStatusKey ? core.mapStatus(currentStatusKey).label : null }; },
          reset: function () { sel.value = current; }
        };
      }
    });
  }

  /* ---- éditeur : départ / cible d'une mesure (le "set up initial") ---- */
  /* Canal persisted-query (fragile) : pas de note, identifiant = ARI du metric-target. */
  function buildTargetEditor(metric, goalRelayId, onDone) {
    return UI.buildActionEditor({
      type: "metric_target",
      goalRelayId: goalRelayId,
      toggleLabel: "Départ/cible",
      wrapClass: "editor-wrap--target",
      noNote: true,
      invalidMsg: "Saisis un départ et une cible numériques, différents.",
      onDone: onDone,
      renderFields: function (panel, host) {
        var curStart = (metric.start === null || metric.start === undefined) ? "" : String(metric.start);
        var curTarget = (metric.target === null || metric.target === undefined) ? "" : String(metric.target);
        var startInput = el("input", { class: "editor__num", type: "number", step: "any" });
        var targetInput = el("input", { class: "editor__num", type: "number", step: "any" });
        startInput.value = curStart;
        targetInput.value = curTarget;
        function onChange() {
          var changed = (startInput.value !== curStart) || (targetInput.value !== curTarget);
          if (changed) host.arm(); else host.disarm();
        }
        startInput.addEventListener("change", onChange);
        targetInput.addEventListener("change", onChange);
        panel.appendChild(el("div", { class: "editor__row" }, [
          el("span", { class: "editor__lbl", text: "Départ" }), startInput
        ]));
        panel.appendChild(el("div", { class: "editor__row" }, [
          el("span", { class: "editor__lbl", text: "Cible" }), targetInput
        ]));
        return {
          getParams: function () { return { metricTargetAri: metric.targetAri, startValue: startInput.value, targetValue: targetInput.value }; },
          getCtx: function () { return { startLabel: metric.startLabel, targetLabel: metric.targetLabel }; },
          reset: function () { startInput.value = curStart; targetInput.value = curTarget; }
        };
      }
    });
  }

  /* ---- bloc KR (mesure) : nom · actuel/progression · piste · départ/cible · éditeurs ---- */
  function renderMetric(metric, tone, goalRelayId, onDone, measureName, goalTitle) {
    var pct = metric.barPct === null ? null : Math.round(metric.barPct);
    var actuel = el("div", { class: "kr__cell" }, [
      el("span", { class: "kr__lbl", text: "actuel" }),
      el("span", { class: "kr__val", text: metric.currentLabel })
    ]);
    var prog = el("div", { class: "kr__cell kr__cell--end" }, [
      el("span", { class: "kr__lbl", text: "progression" }),
      pct === null
        ? el("span", { class: "kr__pct t-idle", text: "n/d" })
        : el("span", { class: "kr__pct t-" + tone }, [document.createTextNode(String(pct)), el("small", { text: "%" })])
    ]);
    var fill = el("div", { class: "track__fill bg-" + tone });
    fill.style.width = (pct === null ? 0 : pct) + "%";
    var foot = el("div", { class: "kr__foot" }, [
      el("span", { text: "départ  " + metric.startLabel }),
      el("span", { text: "cible  " + metric.targetLabel })
    ]);
    var children = [];
    var label = measureName || metric.name || "";
    if (label && label !== goalTitle) children.push(el("div", { class: "kr__name", text: label }));
    children.push(el("div", { class: "kr__row" }, [actuel, prog]));
    children.push(el("div", { class: "track" }, [fill]));
    children.push(foot);
    return el("div", { class: "kr" }, children);
  }

  /* ---- mesure de succès : un ou plusieurs blocs KR ---- */
  function renderMeasure(sm, goalRelayId, onDone, goalTitle) {
    var tone = sm.status.tone;
    if (sm.metrics && sm.metrics.length) {
      var blocks = sm.metrics.map(function (m) { return renderMetric(m, tone, goalRelayId, onDone, sm.name, goalTitle); });
      return el("div", { class: "sm" }, blocks);
    }
    // pas de métrique : KR simplifié (nom + progression + piste)
    var pct = (sm.progressPct === null || sm.progressPct === undefined) ? null : Math.round(sm.progressPct);
    var prog = el("div", { class: "kr__cell kr__cell--end" }, [
      el("span", { class: "kr__lbl", text: "progression" }),
      pct === null
        ? el("span", { class: "kr__pct t-idle", text: "n/d" })
        : el("span", { class: "kr__pct t-" + tone }, [document.createTextNode(String(pct)), el("small", { text: "%" })])
    ]);
    var fill = el("div", { class: "track__fill bg-" + tone });
    fill.style.width = (pct === null ? 0 : pct) + "%";
    var nameNode = (sm.name && sm.name !== goalTitle) ? el("span", { class: "kr__name", text: sm.name }) : el("span");
    var kr = el("div", { class: "kr" }, [
      el("div", { class: "kr__row" }, [el("div", { class: "kr__cell" }, [nameNode]), prog]),
      el("div", { class: "track" }, [fill])
    ]);
    return el("div", { class: "sm" }, [kr]);
  }

  /* ---- carte objectif (Suivi) : statut en tête · titre · KR · pied ---- */
  function renderGoal(g, onDone) {
    var tone = g.status.tone;
    var statusHead = el("div", { class: "goal__status" }, [
      el("span", { class: "dot bg-" + tone }),
      el("span", { class: "goal__statuslabel t-" + tone, text: (g.status.label || "").toUpperCase() }),
      el("span", { class: "goal__key", text: g.key || "" })
    ]);
    var title = el("div", { class: "goal__name", text: g.name });

    var measures = g.successMeasures && g.successMeasures.length
      ? g.successMeasures
      : (g.directMetrics && g.directMetrics.length
          ? [{ name: g.name, status: g.status, progressPct: g.progressPct, metrics: g.directMetrics }]
          : []);

    var body = [statusHead, title, el("div", { class: "rule" })];
    if (measures.length) {
      var smList = el("div", { class: "sm-list" });
      measures.forEach(function (sm) { smList.appendChild(renderMeasure(sm, g.relayId, onDone, g.name)); });
      body.push(smList);
    } else {
      body.push(el("div", { class: "goal__due", text: "Aucune mesure de succès attachée" }));
    }
    body.push(el("div", { class: "rule" }));

    // Pied : échéance + déclencheurs (Statut / Valeur / Départ-cible) ; panneaux
    // d'édition pleine largeur dessous, un seul ouvert à la fois.
    var foot = el("div", { class: "goal__foot" }, [
      el("span", { class: "goal__due", text: g.dateLabel ? "échéance " + g.dateLabel : "" }),
      el("span", { class: "spacer" })
    ]);
    var panels = el("div", { class: "goal__editors" });
    var eds = [];
    function addEditor(ed) {
      if (!ed) return;
      eds.push(ed);
      ed.toggle.className = "linkish goal__action";
      ed.toggle.addEventListener("click", function () {
        eds.forEach(function (o) { if (o !== ed) o.panel.classList.add("hidden"); });
      });
      foot.appendChild(ed.toggle);
      panels.appendChild(ed.panel);
    }
    if (g.relayId) {
      var primary = null;
      for (var i = 0; i < measures.length && !primary; i++) {
        if (measures[i].metrics && measures[i].metrics.length) primary = measures[i].metrics[0];
      }
      addEditor(buildStatusEditor(g.relayId, g.status.value, onDone));
      if (primary && primary.relayId) addEditor(buildMetricEditor(primary, g.relayId, onDone));
      if (primary && primary.targetAri) addEditor(buildTargetEditor(primary, g.relayId, onDone));
    }
    body.push(foot);
    body.push(panels);

    return el("div", { class: "goal" }, body);
  }

  function renderCardError(key, message) {
    return el("div", { class: "card-error" }, [
      el("div", { class: "k", text: key }),
      el("div", { class: "m", text: message })
    ]);
  }

  /* ---- boîte d'état pleine largeur (retourne un node, n'insère pas) ---- */
  function buildStateBox(title, text, actions) {
    var box = el("div", { class: "state" }, [
      el("h3", { text: title }),
      el("p", { text: text })
    ]);
    (actions || []).forEach(function (a) { box.appendChild(a); });
    return box;
  }

  /* ---- vue ROI : carte coût ↔ impact par objectif ---- */
  function fmtJ(n) { return Number(n).toLocaleString("fr-FR", { maximumFractionDigits: 1 }); }
  function fmtEur(n) { return Number(n).toLocaleString("fr-FR", { maximumFractionDigits: 0 }) + " €"; }

  /* ---- gain d'une mesure (direction encodée par la progression vers la cible) ---- */
  function gainValueStr(g) {
    var v = g.valueGain || 0;
    var s = (v > 0 ? "+" : (v < 0 ? "−" : "")) + Math.abs(v).toLocaleString("fr-FR", { maximumFractionDigits: 1 });
    var suffix = g.monetary ? " €" : (/percent/i.test(g.unit || "") ? " pts" : "");
    return s + suffix;
  }
  function gainText(g) {
    var p = Math.round(g.progressGain || 0);
    return gainValueStr(g) + " · " + (p > 0 ? "+" : "") + p + " % vers cible";
  }
  function renderGain(g) {
    if (!g || g.count === 0) return el("span", { class: "roi-gain roi-gain--empty", text: "—" });
    return el("span", { class: "roi-gain t-" + (g.sentiment || "idle"), text: gainText(g) });
  }

  // Carte ROI (design Cockpit) : dot + titre + clé, coût investi, piste de part,
  // mesures rattachées (statut MAJUSCULE), et le GAIN replié (toggle Trimestre/Global
  // chargé à la demande via opts.loadGains).
  function renderRoiCard(row, opts) {
    opts = opts || {};
    var tone = row.tone || "idle";
    var dim = !row.hasCost;
    var body = [];

    body.push(el("div", { class: "roi-card__head" }, [
      el("span", { class: "roi-card__dot" }, [el("span", { class: "dot bg-" + tone })]),
      el("span", { class: "roi-card__title", text: row.name }),
      el("span", { class: "roi-card__key", text: row.key || "" })
    ]));
    body.push(el("div", { class: "roi-divider" }));

    if (dim) {
      body.push(el("div", { class: "roi-cost--zero" }, [
        el("span", { class: "roi-cost__sub", text: "aucun epic Build sur la période" })
      ]));
    } else {
      body.push(el("div", { class: "roi-cost-block" }, [
        el("span", { class: "roi-label", text: "coût investi" }),
        el("div", { class: "roi-cost" }, [
          el("span", { class: "roi-cost__big", text: fmtEur(row.euros) }),
          el("span", { class: "roi-cost__sub", text: fmtJ(row.days) + " j · " + row.epics + " epic" + (row.epics > 1 ? "s" : "") })
        ])
      ]));
      var fill = el("div", { class: "track__fill roi-cost__bar" });
      fill.style.width = Math.round((row.barShare || 0) * 100) + "%";
      body.push(el("div", { class: "track" }, [fill]));
    }

    body.push(el("div", { class: "roi-divider" }));
    body.push(el("div", { class: "roi-label roi-impact-label", text: "impact — mesures rattachées" }));

    var slots = {};
    var ms = el("div", { class: "roi-measures" });
    (row.measures || []).forEach(function (m) {
      var st = m.status || { tone: "idle", label: "—" };
      var slot = el("span", { class: "roi-gain roi-gain--empty" });
      if (m.key) slots[m.key] = slot;
      ms.appendChild(el("div", { class: "roi-measure" }, [
        el("span", { class: "dot bg-" + (st.tone || "idle") }),
        el("span", { class: "roi-measure__name", text: m.name || "Mesure" }),
        slot,
        el("span", { class: "roi-measure__state t-" + (st.tone || "idle"), text: (st.label || "").toUpperCase() })
      ]));
    });
    body.push(ms);

    var keys = Object.keys(slots);
    if (opts.loadGains && keys.length) {
      var btns = {};
      function setMode(mode) {
        Object.keys(btns).forEach(function (mk) { btns[mk].className = "tab" + (mk === mode ? " tab--active" : ""); });
        keys.forEach(function (k) { slots[k].className = "roi-gain roi-gain--empty"; slots[k].textContent = "…"; });
        opts.loadGains(keys, mode).then(function (gains) {
          keys.forEach(function (k) {
            var slot = slots[k], g = gains && gains[k];
            if (!g || g.count === 0) { slot.className = "roi-gain roi-gain--empty"; slot.textContent = "—"; }
            else { slot.className = "roi-gain t-" + (g.sentiment || "idle"); slot.textContent = gainText(g); }
          });
        });
      }
      var tabs = el("span", { class: "tabs" });
      [["quarter", "Trimestre"], ["global", "Global"]].forEach(function (mm) {
        var b = el("button", { class: "tab", text: mm[1] });
        btns[mm[0]] = b;
        b.addEventListener("click", function () { setMode(mm[0]); });
        tabs.appendChild(b);
      });
      body.push(el("div", { class: "roi-gain-toggle" }, [el("span", { class: "roi-gain-toggle__lbl", text: "Gain" }), tabs]));
    }

    return el("div", { class: "roi-card" + (dim ? " roi-card--dim" : "") }, body);
  }

  // Bandeau de tête ROI : période + epics + jours investis ... coût total investi.
  function renderRoiTotal(t) {
    return el("div", { class: "roi-band" }, [
      el("span", { class: "roi-band__period", text: t.period }),
      el("span", { class: "roi-band__num", text: t.epics + " epics" }),
      el("span", { class: "roi-band__sep", text: "·" }),
      el("span", { class: "roi-band__num", text: fmtJ(t.days) + " j investis" }),
      el("span", { class: "roi-band__spacer" }),
      el("div", { class: "roi-band__cost" }, [
        el("span", { class: "roi-label", text: "coût total investi" }),
        el("span", { class: "roi-band__eur", text: fmtEur(t.euros) })
      ])
    ]);
  }

  var api = {
    renderGoal: renderGoal,
    renderMeasure: renderMeasure,
    renderMetric: renderMetric,
    renderCardError: renderCardError,
    buildStateBox: buildStateBox,
    renderRoiCard: renderRoiCard,
    renderRoiTotal: renderRoiTotal,
    renderGain: renderGain
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (root) root.GoalsRender = api;
})(typeof window !== "undefined" ? window : this);
