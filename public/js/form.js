/* The P2 return form: number entry, keyboard, live totals and checks, validation, saving. */
(function () {
  'use strict';

  const { $, $$, toast, confirmAction, saveDraft, saveNewDraft, unsaved } = window.P2;
  const form = document.getElementById('p2Form');
  const main = document.getElementById('main');
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August',
    'September', 'October', 'November', 'December'];

  const field = name => document.getElementById(name);
  const isNumber = el => el.matches('.js-num, .js-int');
  /** In use: not inside a part that is switched off. Reads no layout, so it is cheap. */
  const inUse = el => !el.closest('[hidden]');

  // ============================================================
  // Numbers
  // ============================================================

  const digitsOf = text => String(text).replace(/[\s,\u20b9]/g, '').replace(/^rs\.?/i, '');
  /** Reads a figure as people type and paste it. Blank gives null, anything unclear NaN. */
  function parseFigure(text) {
    const s = digitsOf(text);
    if (s === '' || /^-+$/.test(s)) return null; // Excel shows zero as "-" in accounting cells.
    return /^(\d+\.?\d*|\.\d+)$/.test(s) ? Number(s) : NaN;
  }

  function numberProblem(el) {
    const n = parseFigure(el.value);
    if (n === null) return '';
    if (/^\s*-/.test(el.value)) return 'Figures cannot be negative.';
    if (Number.isNaN(n)) return 'This is not a number. Example: 1234.50';
    if (el.classList.contains('js-int') && !Number.isInteger(n)) return 'Enter a whole number.';
    return '';
  }

  /** Tidies a figure when the cursor leaves it: "1,234.5" becomes "1234.50". */
  function formatFigure(el) {
    // A required field that is still empty keeps its message until something is typed.
    if (!el.value.trim()) { el.value = ''; return; }
    const problem = numberProblem(el);
    showMessage(el, 'err', problem);
    if (problem) return;
    const n = parseFigure(el.value);
    el.value = n === null ? '' : (el.classList.contains('js-int') ? String(n) : n.toFixed(2));
  }

  form.addEventListener('beforeinput', e => {
    if (e.inputType === 'insertText' && isNumber(e.target) && /[^\d.,\s-]/.test(e.data || '')) e.preventDefault();
  });

  form.addEventListener('focusout', e => {
    if (isNumber(e.target)) { formatFigure(e.target); refresh(); }
  });

  // Some browsers change a focused list when the page is scrolled over it.
  form.addEventListener('wheel', e => {
    if (e.target.matches('select') && e.target === document.activeElement) e.target.blur();
  }, { passive: true });

  form.addEventListener('paste', e => {
    const el = e.target;
    if (!el.matches('input[type=text]')) return;
    const text = e.clipboardData.getData('text').replace(/\r/g, '').replace(/\n+$/, '');
    const cells = text.split('\n').map(line => line.split('\t'));

    if (cells.length > 1 || cells[0].length > 1) {
      e.preventDefault();
      return pasteCells(el, cells);
    }
    if (!isNumber(el)) return;

    e.preventDefault();
    const n = parseFigure(text);
    if (Number.isNaN(n)) return toast(`Not pasted: "${text.trim().slice(0, 40)}" is not a number.`, 'error');
    el.setRangeText(n === null ? '' : digitsOf(text), el.selectionStart, el.selectionEnd, 'end');
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });

  /** Spreads a block copied from Excel over the fields below and to the right. */
  function pasteCells(el, cells) {
    const tableRow = el.closest('.grid-table tr');
    let targetOf;
    if (tableRow) {
      const rows = $$('tr', el.closest('table')).filter(row => $('input', row));
      const column = el.closest('td').cellIndex;
      targetOf = (r, c) => {
        const row = rows[rows.indexOf(tableRow) + r];
        const cell = row && row.cells[column + c];
        return cell && $('input', cell);
      };
    } else if (cells.every(row => row.length === 1) || cells.length === 1) {
      const list = $$('input[type=text]', el.closest('.ledger, .fields, .rep-rows'));
      targetOf = (r, c) => list[list.indexOf(el) + r + c];
    } else {
      return toast('Paste one column at a time here.', 'error');
    }

    let pasted = 0;
    const problems = [];
    cells.forEach((row, r) => row.forEach((text, c) => {
      if (text.trim() === '') return;
      const target = targetOf(r, c);
      if (!target) return problems.push('did not fit');
      if (isNumber(target)) {
        const n = parseFigure(text);
        if (Number.isNaN(n)) return problems.push('was not a number');
        target.value = n === null ? '' : String(n);
        formatFigure(target);
      } else {
        target.value = text.trim();
      }
      pasted += 1;
    }));
    form.dispatchEvent(new Event('input', { bubbles: true }));
    if (problems.length) {
      toast(`Pasted ${pasted} values. ${problems.length} left out: ${[...new Set(problems)].join(', ')}.`, 'error');
    } else {
      toast(`Pasted ${pasted} values.`);
    }
  }

  // ============================================================
  // Keyboard
  // ============================================================

  const fields = () => $$('input, select', form).filter(inUse);

  function goTo(el) {
    if (!el) return;
    el.focus();
    if (el.matches('input[type=text]')) el.select();
  }

  /** The field in the same column of the row above or below. */
  function neighbour(el, step) {
    const cell = el.closest('.grid-table td');
    if (cell) {
      const inColumn = $$('tr', el.closest('table'))
        .map(row => row.cells[cell.cellIndex] && $('input', row.cells[cell.cellIndex]))
        .filter(Boolean);
      return inColumn[inColumn.indexOf(el) + step];
    }
    if (el.closest('.ledger')) {
      const list = $$('.ledger input', form).filter(inUse);
      return list[list.indexOf(el) + step];
    }
    return null;
  }

  form.addEventListener('keydown', e => {
    const el = e.target;
    if (!el.matches('input, select') || e.isComposing) return;

    if (e.key === 'Enter') {
      // Never submit by accident: Enter works like Tab, as in a spreadsheet.
      e.preventDefault();
      const list = fields();
      const next = list[list.indexOf(el) + (e.shiftKey ? -1 : 1)];
      goTo(next || (e.shiftKey ? el : $('#reviewBtn')));
    } else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && el.matches('input[type=text]') && !e.altKey) {
      const target = neighbour(el, e.key === 'ArrowDown' ? 1 : -1);
      if (target) { e.preventDefault(); goTo(target); }
    }
  });

  document.addEventListener('keydown', e => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's' && !$('dialog[open]')) {
      e.preventDefault();
      $('#saveDraft').click();
    }
  });

  // ============================================================
  // Messages next to a field
  // ============================================================

  function showMessage(el, kind, text) {
    const id = `${el.id}-${kind}`;
    let p = document.getElementById(id);
    if ((p ? p.textContent : '') === text) return;
    if (text) {
      if (!p) {
        p = document.createElement('p');
        p.id = id;
        p.className = `fld-msg ${kind}`;
        el.closest('.fld').append(p);
      }
      if (p.textContent !== text) p.textContent = text;
    } else if (p) {
      p.remove();
    }

    const ids = (el.getAttribute('aria-describedby') || '').split(' ').filter(x => x && x !== id);
    if (text) ids.push(id);
    if (ids.length) el.setAttribute('aria-describedby', ids.join(' '));
    else el.removeAttribute('aria-describedby');

    if (kind !== 'err') return;
    if (text) el.setAttribute('aria-invalid', 'true');
    else el.removeAttribute('aria-invalid');
    if (!text) removeFromSummary(el.id);
  }

  const summary = $('#formErrors');

  function updateSummaryTitle() {
    const count = $('#formErrorsList').children.length;
    const problems = `${count} problem${count === 1 ? '' : 's'}`;
    summary.hidden = count === 0;
    $('#formErrorsTitle').textContent = `Fix ${problems} before you continue`;
    $('#problemsLink').hidden = count === 0;
    $('#problemsLink').textContent = `${problems} to fix`;
  }

  function removeFromSummary(name) {
    const item = $(`#formErrorsList [data-for="${name}"]`);
    if (item) { item.remove(); updateSummaryTitle(); }
  }

  /** A link that puts the cursor into a field, for the summary and the points to check. */
  function fieldLink(name, text) {
    const li = document.createElement('li');
    li.dataset.for = name;
    const a = document.createElement('a');
    a.href = `#${name}`;
    a.textContent = text;
    li.append(a);
    return li;
  }

  document.addEventListener('click', e => {
    const link = e.target.closest('[data-for] a');
    if (!link) return;
    e.preventDefault();
    goTo(field(link.parentElement.dataset.for));
  });

  form.addEventListener('input', e => {
    if (e.target.hasAttribute('aria-invalid')) showMessage(e.target, 'err', '');
  });

  // ============================================================
  // Validation (mirrors validateFormData in utils/formFields.js)
  // ============================================================

  function findProblems() {
    const problems = [];
    const need = (name, text) => { if (!field(name).value.trim()) problems.push({ name, text }); };

    need('sugarSeason', 'Choose the sugar season.');
    need('month', 'Choose the month.');
    need('caneCrushedMonth', 'Enter the cane crushed during the month. If there was none, enter 0.');

    fields().forEach(el => {
      if (isNumber(el)) {
        const text = numberProblem(el);
        if (text) problems.push({ name: el.id, text: `${nameOf(el)}: ${text}`, inline: text });
      } else if (el.type === 'date' && !el.value) {
        // Without a date the return would carry today's date as the order date.
        problems.push({ name: el.id, text: `${nameOf(el)}: enter the date.`, inline: 'Enter the date, or switch this part off.' });
      }
    });

    if (!field('declaration_certified').checked) {
      problems.push({ name: 'declaration_certified', text: 'Tick the declaration (section 10) to certify it.' });
    }
    return problems;
  }

  /** A name for a field that also makes sense away from its place in the form. */
  function nameOf(el) {
    const label = el.getAttribute('aria-label')
      || (el.getAttribute('aria-labelledby') || '').split(' ').filter(Boolean).map(id => field(id).textContent.trim()).join(', ')
      || (el.labels[0] ? el.labels[0].textContent.trim() : el.name);
    const part = el.closest('.part');
    return part ? `${$('.part-head label, h3', part).textContent.trim().split(' ')[0]} ${label}` : label;
  }

  form.addEventListener('submit', e => {
    const problems = findProblems();
    const list = $('#formErrorsList');
    $$('[aria-invalid]', form).forEach(el => showMessage(el, 'err', ''));
    list.replaceChildren(...problems.map(p => fieldLink(p.name, p.text)));
    updateSummaryTitle();
    problems.forEach(p => showMessage(field(p.name), 'err', p.inline || p.text));

    if (problems.length) {
      e.preventDefault();
      goTo(field(problems[0].name));
      return;
    }
    keepCopy();
  });

  // ============================================================
  // Points to check. Warnings only: they never block a filing.
  // ============================================================

  const amount = name => { const el = field(name); return el && inUse(el) ? parseFigure(el.value) : null; };
  const total = names => names.split(',').reduce((sum, name) => sum + (amount(name) || 0), 0);
  const typed = names => names.split(',').some(name => amount(name) !== null);

  function findWarnings() {
    const list = [];
    const warn = (name, short, text) => list.push({ name, short, text });

    const end = periodEnd();
    if (end && end > new Date()) warn('month', 'This month has not ended yet.', `${periodName()} has not ended yet.`);

    [['recovery_purity', '4(i) Purity'], ['recovery_pol', '4(ii) Pol'],
      ...[1, 2, 3, 4].map(i => [`cane_prev${i}_recovery`, `Sugar recovery ${$(`#season-${i}`).textContent}`])
    ].forEach(([name, label]) => {
      if (amount(name) > 100) warn(name, 'Over 100%.', `${label} is over 100%.`);
    });

    ['611', '612', '613', '614'].forEach(id => {
      const released = amount(`disp_${id}_qty_released`);
      if (released !== null && amount(`disp_${id}_qty_dispatched`) > released) {
        warn(`disp_${id}_qty_dispatched`, 'More than the quantity released.',
          `6.1.${id[2]}: more was dispatched than released.`);
      }
    });

    const hsnFields = 'hsn_17011490,hsn_17019990,hsn_others';
    const domesticFields = 'disp_611_qty_dispatched,disp_612_qty_dispatched,disp_613_qty_dispatched,disp_614_qty_dispatched';
    const hsn = total(hsnFields);
    const domestic = total(domesticFields);
    if (typed(hsnFields) && typed(domesticFields) && Math.abs(hsn - domestic) > 0.005) {
      warn('hsn_17011490', '', `HSN sales (${hsn.toFixed(2)}) and domestic dispatch (${domestic.toFixed(2)}) differ.`);
    }

    [['cane_current', 'This season'], ...[1, 2, 3, 4].map(i => [`cane_prev${i}`, `Season ${$(`#season-${i}`).textContent}`])]
      .forEach(([key, label]) => {
        const payable = amount(`${key}_payable`);
        if (payable !== null && amount(`${key}_paid`) > payable) {
          warn(`${key}_paid`, 'More than payable.', `${label}: cane price paid is more than payable.`);
        }
      });

    $$('.rep-row', form).filter(inUse).forEach(row => {
      const [code, qty] = $$('input', row);
      if (parseFigure(qty.value) > 0 && !code.value.trim()) {
        warn(code.id, 'No plant code: filed as 0.', `6.${code.id[6]}, row ${$('.rep-num', row).textContent}: quantity without a plant code.`);
      }
    });
    return list;
  }

  let warned = [];
  function refreshWarnings() {
    const list = findWarnings();
    const names = list.map(w => w.name);
    warned.filter(name => !names.includes(name) && field(name)).forEach(name => showMessage(field(name), 'warn', ''));
    list.forEach(w => showMessage(field(w.name), 'warn', w.short));
    warned = names;
    const box = $('#checks');
    if (list.map(w => w.text).join() === $$('li', box).map(li => li.textContent).join()) return;
    box.replaceChildren(...list.map(w => fieldLink(w.name, w.text)));
    $('#checksNone').hidden = list.length > 0;
  }

  // ============================================================
  // Everything that follows from the entries
  // ============================================================

  function seasonStart() {
    return parseInt(field('sugarSeason').value, 10) || null;
  }
  const seasonName = year => `${year}-${String(year + 1).slice(-2)}`;

  /** The season runs October to September, so January 2027 belongs to 2026-27. */
  function periodYear() {
    const index = MONTHS.indexOf(field('month').value);
    const start = seasonStart();
    return start && index >= 0 ? start + (index < 9 ? 1 : 0) : null;
  }
  const periodName = () => (periodYear() ? `${field('month').value} ${periodYear()}` : '');
  const periodEnd = () => (periodYear() ? new Date(periodYear(), MONTHS.indexOf(field('month').value) + 1, 1) : null);

  const figures = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const days = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'long', year: 'numeric' });

  /** Runs on every keystroke, so it touches only what changed: each write costs a layout. */
  function setText(el, text) {
    if (el.textContent !== text) el.textContent = text;
  }

  function refreshNow() {
    setText($('#periodHint'), periodName() ? `This return covers ${periodName()}.` : '');
    const start = seasonStart();
    $$('[data-season]').forEach(el => {
      const back = Number(el.dataset.season);
      setText(el, start ? seasonName(start - back) : (back ? `Previous ${back}` : ''));
    });

    $$('[data-sum]').forEach(out => setText(out, figures.format(total(out.dataset.sum))));

    // A date picker shows 01/11 or 11/01 depending on the computer. Words are unambiguous.
    $$('input[type=date]', form).filter(inUse).forEach(el => {
      showMessage(el, 'note', el.value ? days.format(new Date(`${el.value}T00:00`)) : '');
    });

    const entered = {};
    const count = root => { if (root) entered[root.id] = (entered[root.id] || 0) + 1; };
    $$('input[type=text], input[type=date]', form).forEach(el => {
      if (!el.value.trim() || !inUse(el)) return;
      count(el.closest('.sec'));
      count(el.closest('.part-body'));
    });
    $$('[data-count-for]').forEach(out => {
      const n = entered[out.dataset.countFor];
      setText(out, n ? String(n) : '');
      out.title = n ? `${n} entered` : '';
    });
    $$('[data-state-for]').forEach(out => {
      const n = entered[`${out.dataset.stateFor}-body`];
      setText(out, n ? `${n} entered` : 'filed as zero');
      out.classList.toggle('has-values', Boolean(n));
    });
    refreshWarnings();
  }

  let scheduled = false;
  function refresh() {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => { scheduled = false; refreshNow(); });
  }

  form.addEventListener('input', refresh);
  form.addEventListener('change', refresh);

  // ============================================================
  // Parts that can be switched off, and Import yes/no
  // ============================================================

  // Values in a part that is switched off would still be filed. So a part can only be
  // switched off together with its values, and "off" always means "filed as zero".
  const valuesIn = root => $$('input[type=text], input[type=date]', root).filter(el => el.value.trim());

  function clearValues(list) {
    list.forEach(el => {
      el.value = '';
      showMessage(el, 'err', '');
      showMessage(el, 'warn', '');
    });
  }

  form.addEventListener('change', async e => {
    const el = e.target;
    if (el.matches('[role=switch]')) {
      const body = field(`${el.id}-body`);
      const values = el.checked ? [] : valuesIn(body);
      if (values.length) {
        el.checked = true; // Stays on until the answer is known.
        const name = el.labels[0].textContent.trim();
        const yes = await confirmAction({
          title: 'Clear this part?',
          text: `${name} has ${values.length} value${values.length === 1 ? '' : 's'}. Switching it off clears ${values.length === 1 ? 'it' : 'them'}, and the part is filed as zero.`,
          action: 'Clear and switch off',
          cancel: 'Keep it'
        });
        if (!yes) return;
        clearValues(values);
        el.checked = false;
      }
      body.hidden = !el.checked;
      if (!el.checked) $$('[aria-invalid]', body).forEach(x => showMessage(x, 'err', ''));
      form.dispatchEvent(new Event('input'));
    } else if (el.id === 'import_applicable') {
      const box = field('importFields');
      const values = el.value === 'No' ? valuesIn(box) : [];
      if (values.length) {
        el.value = 'Yes';
        const yes = await confirmAction({
          title: 'Clear the import quantities?',
          text: 'With "No", all three import quantities are filed as 0.00. The figures you typed are cleared.',
          action: 'Clear and choose No',
          cancel: 'Keep them'
        });
        if (!yes) return;
        clearValues(values);
        el.value = 'No';
      }
      box.hidden = el.value !== 'Yes';
      form.dispatchEvent(new Event('input'));
    }
  });

  // ============================================================
  // Repeating rows (6.3, 6.4, 6.5)
  // ============================================================

  // The server reads <prefix>_1_..., <prefix>_2_... in order, so names must not have gaps.
  function renumber(repeater) {
    const prefix = repeater.dataset.prefix;
    $$('.rep-row', repeater).forEach((row, i) => {
      const n = i + 1;
      const [code, qty] = $$('input', row);
      if (code.id === `${prefix}_${n}_plant_code`) return;
      [code, qty].forEach(el => { showMessage(el, 'err', ''); showMessage(el, 'warn', ''); });
      code.id = code.name = `${prefix}_${n}_plant_code`;
      qty.id = qty.name = `${prefix}_${n}_qty`;
      code.setAttribute('aria-label', `Row ${n}, plant code of receiving mill`);
      qty.setAttribute('aria-label', `Row ${n}, quantity transferred in MT`);
      $('.rep-num', row).textContent = n;
      $('.rep-remove', row).setAttribute('aria-label', `Remove row ${n}`);
    });
  }

  function addRow(repeater) {
    const rows = $('.rep-rows', repeater);
    if (rows.children.length >= Number(repeater.dataset.max)) return null;
    const row = rows.lastElementChild.cloneNode(true);
    $$('.fld-msg', row).forEach(p => p.remove());
    $$('input', row).forEach(el => { el.value = ''; el.removeAttribute('aria-invalid'); el.removeAttribute('aria-describedby'); });
    rows.append(row);
    renumber(repeater);
    return row;
  }

  form.addEventListener('click', e => {
    const repeater = e.target.closest('.repeater');
    if (!repeater) return;
    if (e.target.closest('.rep-add')) {
      const row = addRow(repeater);
      if (!row) return toast(`NSWS takes at most ${repeater.dataset.max} rows here.`, 'error');
      $('input', row).focus();
    }
    const remove = e.target.closest('.rep-remove');
    if (remove) {
      const row = remove.closest('.rep-row');
      if (row.parentElement.children.length === 1) {
        clearValues($$('input', row));
      } else {
        const next = row.nextElementSibling || row.previousElementSibling;
        // Messages are found by field id, so they go before the ids move up.
        $$('input', row).forEach(el => { showMessage(el, 'err', ''); showMessage(el, 'warn', ''); });
        row.remove();
        renumber(repeater);
        $('input', next).focus();
      }
      form.dispatchEvent(new Event('input'));
    }
  });

  // ============================================================
  // Copy in this browser, in case the page is lost
  // ============================================================

  const userId = form.dataset.user;
  let draft = form.dataset.draftId ? { id: form.dataset.draftId, name: form.dataset.draftName } : null;
  const copyKey = () => (draft ? draft.id : 'new');
  const time = at => new Date(at).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
  const status = text => { $('#saveStatus').textContent = text; };

  /** The form as the server receives it, in the shape the drafts API takes. */
  function snapshot() {
    const data = {};
    $$('input, select', form).forEach(el => {
      const value = el.type === 'checkbox' ? (el.checked ? 'on' : '') : el.value.trim();
      if (value) data[el.name] = value;
    });
    return data;
  }

  /** The number of values that were typed, as opposed to chosen or preselected. */
  const typedCount = data => Object.keys(data)
    .filter(name => !/^(sugarSeason|month|import_applicable|declaration_certified)$|_enabled$/.test(name)).length;

  let offered = null; // A found copy that was neither restored nor discarded yet.
  let timer = null;

  function keepCopy() {
    clearTimeout(timer);
    timer = null;
    const data = snapshot();
    if (!typedCount(data)) return;
    // A few new entries must not replace a fuller copy the user has not decided on.
    if (offered && typedCount(data) < typedCount(offered.data)) return;
    if (unsaved.write(userId, copyKey(), data)) {
      status(draft
        ? `Changes kept in this browser, ${time(Date.now())}. Save the draft to keep them in your account.`
        : `Kept in this browser, ${time(Date.now())}.`);
    }
  }

  form.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(keepCopy, 600); });
  window.addEventListener('pagehide', () => { if (timer) keepCopy(); });

  function restore(data) {
    // Rows 2 and up do not exist yet on a fresh form.
    $$('.repeater', form).forEach(repeater => {
      const numbers = Object.keys(data)
        .map(name => new RegExp(`^${repeater.dataset.prefix}_(\\d+)_`).exec(name))
        .filter(Boolean).map(match => Number(match[1]));
      for (let have = $$('.rep-row', repeater).length; have < Math.max(1, ...numbers); have++) addRow(repeater);
    });
    $$('input, select', form).forEach(el => {
      if (el.id === 'declaration_certified') el.checked = false; // Certified anew each time.
      else if (el.type === 'checkbox') el.checked = data[el.name] === 'on';
      else el.value = data[el.name] || (el.id === 'import_applicable' ? 'No' : '');
      if (el.value && isNumber(el)) formatFigure(el);
    });
    syncParts();
    refresh();
  }

  /** Shows and hides the parts to match their switches. */
  function syncParts() {
    $$('[role=switch]', form).forEach(el => {
      const body = field(`${el.id}-body`);
      if (valuesIn(body).length) el.checked = true;
      body.hidden = !el.checked;
    });
    field('importFields').hidden = field('import_applicable').value !== 'Yes';
  }

  /**
   * Offers a kept copy only where it belongs: a new return, or the very draft it was
   * typed in. A form that was just posted holds the same entries, so nothing is offered.
   */
  function offerCopy() {
    if (!draft && !('new' in form.dataset)) return;
    const copy = unsaved.read(userId, copyKey());
    if (!copy || !typedCount(copy.data)) return;
    const now = snapshot();
    const same = ['declaration_certified', ...Object.keys(copy.data), ...Object.keys(now)]
      .every(name => name === 'declaration_certified' || /_enabled$/.test(name) || (now[name] || '') === (copy.data[name] || ''));
    if (same) return;

    offered = copy;
    const count = typedCount(copy.data);
    const when = new Date(copy.at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
    const what = [copy.data.month, copy.data.sugarSeason].filter(Boolean).join(' ');
    $('#restoreText').textContent = draft
      ? `This draft has changes from ${when} that were not saved. Restore them?`
      : `You have unsaved entries from ${when}${what ? ` for ${what}` : ''} (${count} value${count === 1 ? '' : 's'}). Restore them?`;
    $('#restoreBar').hidden = false;
  }

  function closeOffer() {
    offered = null;
    $('#restoreBar').hidden = true;
    main.focus({ preventScroll: true });
  }

  $('#restoreYes').addEventListener('click', () => {
    restore(offered.data);
    closeOffer();
    toast('Entries restored. Tick the declaration again before you send.');
  });
  $('#restoreNo').addEventListener('click', () => {
    unsaved.remove(userId, copyKey());
    closeOffer();
  });

  // ============================================================
  // Drafts, clearing
  // ============================================================

  const suggestion = () => [field('month').value, field('sugarSeason').value].filter(Boolean).join(' ') || 'Draft';

  function onSaved(saved) {
    clearTimeout(timer);
    timer = null;
    unsaved.remove(userId, copyKey());
    draft = saved;
    unsaved.remove(userId, copyKey());
    if (offered) closeOffer();
    $('#draftBar').hidden = false;
    $('#draftBarName').textContent = draft.name;
    status(`Draft saved, ${time(Date.now())}.`);
    toast(`Draft "${draft.name}" saved.`);
  }

  $('#saveDraft').addEventListener('click', () => {
    if (document.activeElement && isNumber(document.activeElement)) formatFigure(document.activeElement);
    saveDraft({ draft, suggestion: suggestion(), getFormData: snapshot, onSaved });
  });
  $('#saveAsNew').addEventListener('click', () => {
    saveNewDraft({ suggestion: suggestion(), getFormData: snapshot, onSaved });
  });

  $('#clearForm').addEventListener('click', async () => {
    const yes = await confirmAction({
      title: 'Clear all entries?',
      text: draft
        ? 'Every figure on this page is removed. The saved draft stays as it is until you save it again.'
        : 'Every figure on this page is removed. The season and month stay.',
      action: 'Clear all entries'
    });
    if (!yes) return;
    $$('.repeater', form).forEach(repeater => $$('.rep-row', repeater).slice(1).forEach(row => row.remove()));
    restore({ sugarSeason: field('sugarSeason').value, month: field('month').value });
    $$('[aria-invalid]', form).forEach(el => showMessage(el, 'err', ''));
    $('#formErrorsList').replaceChildren();
    updateSummaryTitle();
    unsaved.remove(userId, copyKey());
    status('All entries cleared.');
  });

  // ============================================================
  // Start
  // ============================================================

  // Marks the section that is being read, without measuring the page on every scroll.
  if ('IntersectionObserver' in window) {
    const links = new Map($$('.toc a').map(a => [a.hash.slice(1), a]));
    const visible = new Set();
    const observer = new IntersectionObserver(entries => {
      entries.forEach(x => (x.isIntersecting ? visible.add(x.target.id) : visible.delete(x.target.id)));
      const current = [...links.keys()].find(id => visible.has(id));
      if (!current) return;
      links.forEach((a, id) => (id === current ? a.setAttribute('aria-current', 'true') : a.removeAttribute('aria-current')));
    }, { rootMargin: '-80px 0px -55% 0px' });
    links.forEach((a, id) => observer.observe(field(id)));
  }

  // Drafts saved before figures were checked can hold text that is not a number.
  $$('.js-num, .js-int', form).filter(el => el.value).forEach(formatFigure);
  syncParts();
  refreshNow();
  if (!summary.hidden) updateSummaryTitle(); // problems found by the server
  offerCopy();
  // The server found problems: start at the first one.
  const firstProblem = $('[aria-invalid]', form);
  if (firstProblem) goTo(firstProblem);
  else if (!summary.hidden) summary.scrollIntoView();
})();
