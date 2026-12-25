/* Behaviour shared by every page: theme, messages, dialogs, copying, drafts, lists. */
(function () {
  'use strict';

  const $ = (selector, root) => (root || document).querySelector(selector);
  const $$ = (selector, root) => Array.from((root || document).querySelectorAll(selector));

  // ---------- Messages ----------
  function toast(message, type) {
    const box = $('#toasts');
    if (!box) return;
    const el = document.createElement('div');
    el.className = 'toast-msg' + (type === 'error' ? ' is-error' : '');
    if (type === 'error') el.setAttribute('role', 'alert');
    el.textContent = message;
    box.append(el);
    // Errors stay long enough to be read and acted on.
    setTimeout(() => el.remove(), type === 'error' ? 9000 : 4000);
  }

  // ---------- Dialogs ----------
  // <dialog> traps the focus, closes on Escape and gives the focus back by itself.
  document.addEventListener('click', e => {
    const opener = e.target.closest('[data-dialog-open]');
    if (opener) return document.getElementById(opener.dataset.dialogOpen).showModal();
    const closer = e.target.closest('[data-dialog-close]');
    if (closer) return closer.closest('dialog').close();
  });

  /** Asks a yes/no question. Resolves to true only when the action was confirmed. */
  function confirmAction({ title, text, action, cancel }) {
    return new Promise(resolve => {
      const dialog = document.createElement('dialog');
      dialog.className = 'dlg';
      dialog.setAttribute('aria-labelledby', 'confirmTitle');
      const h = document.createElement('h2');
      h.id = 'confirmTitle';
      h.textContent = title;
      const p = document.createElement('p');
      p.textContent = text;
      const actions = document.createElement('div');
      actions.className = 'dlg-actions';
      const button = (label, className, value) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'btn ' + className;
        b.textContent = label;
        b.addEventListener('click', () => dialog.close(value));
        actions.append(b);
        return b;
      };
      const no = button(cancel || 'Cancel', 'btn-quiet', '');
      button(action, 'btn-danger-solid', 'yes');
      dialog.append(h, p, actions);
      dialog.addEventListener('close', () => {
        dialog.remove();
        resolve(dialog.returnValue === 'yes');
      });
      document.body.append(dialog);
      dialog.showModal();
      no.focus();
    });
  }

  // ---------- Copy and download ----------
  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
    } catch (e) {
      // The clipboard API needs HTTPS; this works on plain HTTP too.
      const area = document.createElement('textarea');
      area.value = text;
      area.className = 'visually-hidden';
      document.body.append(area);
      area.select();
      document.execCommand('copy');
      area.remove();
    }
    toast('Copied.');
  }

  document.addEventListener('click', e => {
    const copy = e.target.closest('[data-copy], [data-copy-from]');
    if (copy) return copyText(copy.dataset.copy || document.getElementById(copy.dataset.copyFrom).textContent);

    const download = e.target.closest('[data-download-from]');
    if (download) {
      const text = document.getElementById(download.dataset.downloadFrom).textContent;
      const link = document.createElement('a');
      link.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
      link.download = download.dataset.filename;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
      return;
    }

    if (e.target.closest('[data-theme-toggle]')) {
      const next = document.documentElement.getAttribute('data-bs-theme') === 'dark' ? 'light' : 'dark';
      document.documentElement.setAttribute('data-bs-theme', next);
      try { localStorage.setItem('p2-theme', next); } catch (err) { /* storage blocked */ }
      return;
    }

    const eye = e.target.closest('[data-show-password]');
    if (eye) {
      const input = document.getElementById(eye.dataset.showPassword);
      const show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      eye.textContent = show ? 'Hide' : 'Show';
      eye.setAttribute('aria-pressed', String(show));
    }
  });

  // ---------- Forms that must be sent only once ----------
  document.addEventListener('submit', e => {
    const form = e.target;
    if (!form.matches('[data-once]') || e.defaultPrevented) return;
    if (form.dataset.sent) return e.preventDefault();
    form.dataset.sent = '1';
    const button = $('[type=submit]', form) || $(`[form="${form.id}"][type=submit]`);
    if (!button) return;
    button.dataset.label = button.textContent;
    button.textContent = button.dataset.busy || 'Please wait…';
    button.setAttribute('aria-disabled', 'true');
  });

  // ---------- Account forms: keep what was typed when the server reports an error ----------
  const kept = $('form[data-keep]');
  if (kept) {
    const key = `p2-kept:${kept.action}`;
    const inputs = $$('input:not([type=password]), select', kept);
    kept.addEventListener('submit', () => {
      sessionStorage.setItem(key, JSON.stringify(inputs.map(el => el.value)));
    });
    const values = JSON.parse(sessionStorage.getItem(key) || 'null');
    sessionStorage.removeItem(key);
    if (values && $('[role=alert]')) {
      inputs.forEach((el, i) => { el.value = values[i] || el.value; });
      const next = $$('input, select', kept).find(el => !el.value);
      if (next) next.focus();
    }
  }

  // The Back button can bring a page back exactly as it was left, still marked as sent.
  window.addEventListener('pageshow', e => {
    if (!e.persisted) return;
    $$('[data-once][data-sent]').forEach(form => delete form.dataset.sent);
    $$('[data-label]').forEach(button => {
      button.textContent = button.dataset.label;
      button.removeAttribute('aria-disabled');
      delete button.dataset.label;
    });
  });

  // ---------- Copies of unsaved entries, kept in this browser ----------
  // Mill offices share computers, so every copy belongs to one account and to one form:
  // "new" for a new return, otherwise the id of the draft that is being edited.
  const PREFIX = 'p2-unsaved:';
  const KEEP_MS = 7 * 24 * 60 * 60 * 1000;

  const unsaved = {
    read(userId, form) {
      try { return JSON.parse(localStorage.getItem(`${PREFIX}${userId}:${form}`)); } catch (e) { return null; }
    },
    write(userId, form, data) {
      try {
        localStorage.setItem(`${PREFIX}${userId}:${form}`, JSON.stringify({ at: Date.now(), data }));
        return true;
      } catch (e) { return false; }
    },
    remove(userId, form) {
      try { localStorage.removeItem(`${PREFIX}${userId}:${form}`); } catch (e) { /* storage blocked */ }
    },
    /** Removes the copies of one filed month, whichever form they were typed in. */
    removePeriod(userId, sugarSeason, month) {
      unsaved.each((key, copy) => {
        if (key.startsWith(`${PREFIX}${userId}:`) && copy.data.sugarSeason === sugarSeason && copy.data.month === month) {
          localStorage.removeItem(key);
        }
      });
    },
    each(callback) {
      try {
        Object.keys(localStorage).filter(key => key.startsWith(PREFIX)).forEach(key => {
          let copy = null;
          try { copy = JSON.parse(localStorage.getItem(key)); } catch (e) { /* damaged copy */ }
          if (!copy || !copy.data || Date.now() - copy.at > KEEP_MS) localStorage.removeItem(key);
          else callback(key, copy);
        });
      } catch (e) { /* storage blocked */ }
    }
  };
  unsaved.each(() => {}); // Drops expired copies.
  try { localStorage.removeItem('p2-form-autosave'); } catch (e) { /* old copy, shared between accounts */ }

  const filed = $('[data-filed-by]');
  if (filed) unsaved.removePeriod(filed.dataset.filedBy, filed.dataset.season, filed.dataset.month);

  // ---------- Drafts ----------
  async function api(method, url, body) {
    try {
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body)
      });
      const data = await res.json();
      return data.success ? data : { status: res.status, error: data.error || 'The server did not accept the request.' };
    } catch (e) {
      return { status: 0, error: 'No answer from the server. Check your connection and try again.' };
    }
  }

  /**
   * Opens the "Save as draft" dialog and creates the draft.
   * `getFormData` is left out on the review page, where the server already has the entries.
   */
  function saveNewDraft({ suggestion, getFormData, onSaved }) {
    const dialog = $('#draftDialog');
    const input = $('#draftName');
    const error = $('#draftNameError');
    const button = $('#draftSubmit');
    input.value = suggestion;
    error.textContent = '';
    input.removeAttribute('aria-invalid');

    $('#draftForm').onsubmit = async e => {
      e.preventDefault();
      if (button.disabled) return;
      const name = input.value.trim();
      if (!name) {
        error.textContent = 'Enter a name for the draft.';
        input.setAttribute('aria-invalid', 'true');
        input.focus();
        return;
      }
      button.disabled = true;
      const result = await api('POST', '/drafts', getFormData ? { name, formData: getFormData() } : { name });
      button.disabled = false;
      if (result.error) { error.textContent = result.error; return; }
      dialog.close();
      onSaved({ id: result.id, name });
    };
    dialog.showModal();
    input.select();
  }

  /** Updates an open draft. Falls back to a new one if it was deleted in the meantime. */
  async function saveDraft({ draft, suggestion, getFormData, onSaved }) {
    if (!draft) return saveNewDraft({ suggestion, getFormData, onSaved });
    const result = await api('PUT', `/drafts/${encodeURIComponent(draft.id)}`, getFormData ? { formData: getFormData() } : {});
    if (result.status === 404) {
      toast('This draft was deleted. Save your entries as a new draft.', 'error');
      return saveNewDraft({ suggestion, getFormData, onSaved });
    }
    if (result.error) return toast(`Draft not saved. ${result.error}`, 'error');
    onSaved(draft);
  }

  // ---------- Lists with a filter ----------
  $$('[data-filter]').forEach(input => {
    const rows = $$(`#${input.dataset.filter} tbody tr`);
    const status = document.getElementById(input.getAttribute('aria-describedby'));
    input.addEventListener('input', () => {
      const words = input.value.toLowerCase().split(/\s+/).filter(Boolean);
      let shown = 0;
      rows.forEach(row => {
        const match = words.every(word => row.dataset.search.includes(word));
        row.hidden = !match;
        if (match) shown += 1;
      });
      status.textContent = words.length ? `${shown} of ${rows.length} shown` : '';
    });
  });

  // ---------- Figures of a return ----------
  const hideZeros = $('#hideZeros');
  if (hideZeros) {
    const apply = () => $('#figures').classList.toggle('hide-zeros', hideZeros.checked);
    hideZeros.addEventListener('change', apply);
    apply(); // Some browsers keep the tick when the page is reloaded.
  }

  // ---------- Drafts page ----------
  $$('[data-draft-row]').forEach(row => {
    const copy = unsaved.read(row.dataset.user, row.dataset.draftRow);
    if (copy) $('[data-unsaved]', row).hidden = false;
  });

  document.addEventListener('click', async e => {
    const button = e.target.closest('[data-delete-draft]');
    if (!button) return;
    const row = button.closest('[data-draft-row]');
    const yes = await confirmAction({
      title: 'Delete this draft?',
      text: `"${row.dataset.name}" is deleted for good.`,
      action: 'Delete draft',
      cancel: 'Keep it'
    });
    if (!yes) return;
    const result = await api('DELETE', `/drafts/${encodeURIComponent(row.dataset.draftRow)}`);
    // Already gone, for example deleted in another tab: the row is out of date.
    if (result.error && result.status !== 404) return toast(`Not deleted. ${result.error}`, 'error');
    unsaved.remove(row.dataset.user, row.dataset.draftRow);
    row.remove();
    toast('Draft deleted.');
    if (!$('[data-draft-row]')) return location.reload();
    $('#main').focus();
  });

  window.P2 = { $, $$, toast, confirmAction, api, saveDraft, saveNewDraft, unsaved };
})();
