const path = require('path');
const ejs = require('ejs');
const { buildP2Json, DECLARATION_TEXT } = require('../utils/jsonBuilder');
const { CHECKBOX_FIELDS, normalizeFormData } = require('../utils/formFields');

/**
 * A misspelt input name would not raise an error anywhere: the field would simply be
 * filed as 0.00. So type a unique value into every input and look for it in the payload.
 */
describe('views/home.ejs — every input reaches the NSWS payload', () => {
  const user = {
    _id: '000000000000000000000001', email: 'a@b.c', approvalId: 'A', swsId: 'S', projectNumber: 'P',
    undertakingName: 'U', plantName: 'N', plantCode: 'C', state: 'T', capacity: '1'
  };
  let html;
  let names;

  beforeAll(async () => {
    html = await ejs.renderFile(path.join(__dirname, '../views/home.ejs'), { user, assetVersion: 'test' });
    const form = html.slice(html.indexOf('id="p2Form"'), html.indexOf('</form>', html.indexOf('id="p2Form"')));
    names = [...new Set([...form.matchAll(/<(?:input|select|textarea)\b[^>]*?\sname="([^"]+)"/g)].map(m => m[1]))];
  });

  test('the form still has the full set of inputs', () => {
    expect(names.length).toBeGreaterThan(110);
    expect(names).toEqual(expect.arrayContaining(CHECKBOX_FIELDS));
  });

  test('each value typed into the form appears in the payload', () => {
    const period = ['sugarSeason', 'month', 'import_applicable'];
    const typed = names.filter(n => !CHECKBOX_FIELDS.includes(n) && !period.includes(n));
    const formData = { sugarSeason: '2026-27', month: 'November', import_applicable: 'Yes' };
    const expected = {};

    typed.forEach((name, i) => {
      const unique = 1001 + i;
      if (/_date$/.test(name)) {
        const day = new Date(Date.UTC(2001, 0, 1 + i)).toISOString().slice(0, 10);
        formData[name] = day;
        expected[name] = day.split('-').reverse().join('/');
      } else {
        formData[name] = String(unique);
        expected[name] = String(unique);
      }
    });

    const values = new Set();
    JSON.stringify(buildP2Json(user, normalizeFormData(formData)), (key, value) => {
      if (key === 'inputValue') values.add(value).add(value.replace(/\.00$/, ''));
      return value;
    });
    expect(typed.filter(name => !values.has(expected[name]))).toEqual([]);
  });

  test('shows the exact declaration that is filed, and never pre-ticks it', () => {
    const plain = html.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/\s+/g, ' ');
    expect(plain).toContain(DECLARATION_TEXT);
    expect(html).toMatch(/<input(?=[^>]*name="declaration_certified")(?![^>]*\schecked)[^>]*>/);
  });
});
