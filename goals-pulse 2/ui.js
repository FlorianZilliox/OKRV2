/*
 * ui.js — primitives DOM + éditeur d'action générique.
 * Aucune connaissance métier : le quoi (construire l'input, décrire le récap,
 * valider) vit dans GoalsCore. Ici on ne gère que le squelette d'interaction
 * commun à toute écriture : ouvrir, saisir, préparer (récap avant/après),
 * confirmer, envoyer, afficher le retour. Les champs propres à chaque action
 * sont injectés via renderFields ; ajouter une action ne touche pas ce fichier.
 */
(function (root) {
  "use strict";

  /* ---------- primitives DOM ---------- */
  function el(tag, attrs, children) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (k === "class") node.className = attrs[k];
        else if (k === "text") node.textContent = attrs[k];
        else node.setAttribute(k, attrs[k]);
      });
    }
    (children || []).forEach(function (c) {
      if (c) node.appendChild(typeof c === "string" ? document.createTextNode(c) : c);
    });
    return node;
  }
  function clear(n) { while (n.firstChild) n.removeChild(n.firstChild); }
  function pct(p) { return p === null || p === undefined ? null : Math.round(p); }

  /*
   * Éditeur d'action générique. Flux : un déclencheur propre à l'action (choix
   * dans un select, saisie d'une valeur) appelle host.arm() dès qu'un changement
   * valide est prêt ; apparaît alors un récap "avant -> après" et un bouton
   * unique "Enregistrer". host.disarm() revient à l'état neutre.
   * opts = {
   *   type:        clé d'action GoalsCore (ex. "metric_value", "status"),
   *   goalRelayId: id Relay de l'objectif ciblé,
   *   renderFields(panel, host) -> { getParams(), getCtx(), reset() }
   *                insère les champs dans panel et câble leur déclencheur sur
   *                host.arm()/host.disarm() ; reset() (optionnel) restaure l'état,
   *   toggleLabel: libellé du bouton d'ouverture (défaut : actionLabel(type)),
   *   wrapClass:   classe CSS additionnelle sur le wrapper (optionnel),
   *   invalidMsg:  message si l'envoi est tenté avec une saisie invalide,
   *   onDone():    appelé après envoi réussi (ex. recharger).
   * }
   */
  function buildActionEditor(opts) {
    var core = root.GoalsCore;
    var type = opts.type;
    var toggle = el("button", { class: "linkish editor-toggle", text: opts.toggleLabel || core.actionLabel(type) });
    var panel = el("div", { class: "editor hidden" });

    var recap = el("div", { class: "editor__recap hidden" });
    var saveBtn = el("button", { class: "btn btn--primary hidden", text: "Enregistrer" });
    var cancelBtn = el("button", { class: "linkish hidden", text: "Annuler" });
    var status = el("div", { class: "editor__status hidden" });
    var noteInput = opts.noNote ? null : el("textarea", { class: "editor__note", rows: "2", placeholder: "Note (optionnelle)" });

    function collectParams() {
      var p = fields.getParams() || {};
      if (noteInput) p.note = noteInput.value;
      return p;
    }
    function showErr(msg) {
      status.className = "editor__status editor__status--err";
      status.textContent = msg;
      status.classList.remove("hidden");
    }
    // Armer = un changement valide est prêt : on montre le récap + Enregistrer.
    // Désarmer = retour à l'état neutre (pas de changement à confirmer).
    function arm() {
      if (!core.buildActionMessage(type, opts.goalRelayId, collectParams())) { disarm(); return; }
      status.classList.add("hidden");
      recap.textContent = core.describeAction(type, collectParams(), fields.getCtx ? fields.getCtx() : {});
      recap.classList.remove("hidden");
      saveBtn.classList.remove("hidden");
      cancelBtn.classList.remove("hidden");
      saveBtn.disabled = false;
    }
    function disarm() {
      recap.classList.add("hidden");
      saveBtn.classList.add("hidden");
      cancelBtn.classList.add("hidden");
      status.classList.add("hidden");
      saveBtn.disabled = false;
    }

    var host = { arm: arm, disarm: disarm };
    var fields = opts.renderFields(panel, host);

    toggle.addEventListener("click", function () {
      panel.classList.toggle("hidden");
      if (panel.classList.contains("hidden")) { disarm(); if (fields.reset) fields.reset(); }
    });
    cancelBtn.addEventListener("click", function () { disarm(); if (fields.reset) fields.reset(); });

    saveBtn.addEventListener("click", function () {
      var message = core.buildActionMessage(type, opts.goalRelayId, collectParams());
      if (!message) { showErr(opts.invalidMsg || "Saisie invalide, envoi bloqué."); return; }
      saveBtn.disabled = true;
      status.className = "editor__status";
      status.textContent = "Envoi…";
      status.classList.remove("hidden");
      chrome.runtime.sendMessage(message).then(function (resp) {
        if (resp && resp.ok) {
          status.textContent = "Enregistré. Actualisation…";
          if (typeof opts.onDone === "function") setTimeout(opts.onDone, 700);
        } else {
          saveBtn.disabled = false;
          var m = (resp && resp.error && resp.error.message) || "Échec de l'envoi.";
          if (resp && resp.error && resp.error.kind === "permission") m = "Droit d'édition refusé sur cet objectif.";
          showErr(m);
        }
      });
    });

    if (noteInput) panel.appendChild(noteInput);
    panel.appendChild(recap);
    panel.appendChild(el("div", { class: "editor__actions" }, [saveBtn, cancelBtn]));
    panel.appendChild(status);

    // Déclencheur et panneau RENVOYÉS SÉPARÉMENT : l'appelant place le bouton
    // (ex. dans le pied de carte) et le panneau pleine largeur ailleurs.
    return { toggle: toggle, panel: panel };
  }

  var api = { el: el, clear: clear, pct: pct, buildActionEditor: buildActionEditor };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (root) root.GoalsUI = api;
})(typeof window !== "undefined" ? window : this);
