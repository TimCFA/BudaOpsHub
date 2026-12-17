// The applicants' page, /apply (Tim, Dec 17 2026: the store's Google form
// "Applicant Questionnaire", filled in before the 1:1 interview). The forms
// engine with that one form open: no sign-in (forms_api.py lets a `public`
// form through), no back to a list of forms, nothing kept on the device
// (noDraft, noRemember), so the next applicant on a store iPad starts clean.
// Answers go to Forms → Inbox for directors and the Admin Team.
(function () {
  'use strict';
  var root = document.getElementById('applyRoot');
  var defs = (window.OPS_FORM_DEFINITIONS || []).filter(function (d) { return d.id === 'applicant'; });
  if (!root || !defs.length || !window.OpsForms) return;
  root.innerHTML = '';
  var app = OpsForms.mount(root, { endpoint: '/api/forms', definitions: defs, categories: [], stores: [{ v: 'buda', l: 'Buda' }], single: true });
  app.open('applicant');
  window.scrollTo(0, 0);   // the engine scrolls to the form; keep the store's name in sight
})();
