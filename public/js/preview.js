/* The review page: hiding zeros, saving the draft, and sending exactly once. */
(function () {
  'use strict';

  const { $, $$, toast, saveDraft, saveNewDraft, unsaved } = window.P2;
  const page = JSON.parse($('#previewData').textContent);
  let draft = page.draft;

  const views = $$('[data-view]');
  views.forEach(button => button.addEventListener('click', () => {
    views.forEach(b => {
      const current = b === button;
      b.setAttribute('aria-pressed', String(current));
      document.getElementById(b.dataset.view).hidden = !current;
      $$(`[data-with="${b.dataset.view}"]`).forEach(el => { el.hidden = !current; });
    });
  }));

  function onSaved(saved) {
    unsaved.remove(page.user, draft ? draft.id : 'new');
    draft = saved;
    $('#draftBar').hidden = false;
    $('#draftBarName').textContent = draft.name;
    toast(`Draft "${draft.name}" saved.`);
  }
  $('#saveDraft').addEventListener('click', () => saveDraft({ draft, suggestion: page.suggestion, onSaved }));
  $('#saveAsNew').addEventListener('click', () => saveNewDraft({ suggestion: page.suggestion, onSaved }));

  // While the return is on its way the dialog stays open. Closing it would suggest that
  // the sending was cancelled, which is not possible.
  const dialog = $('#sendDialog');
  const form = $('#sendForm');
  dialog.addEventListener('cancel', e => { if (form.dataset.sent) e.preventDefault(); });
  form.addEventListener('submit', () => { $('[data-dialog-close]', dialog).hidden = true; });
  window.addEventListener('pageshow', () => { $('[data-dialog-close]', dialog).hidden = false; });
})();
