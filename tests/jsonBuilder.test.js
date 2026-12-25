const fs = require('fs');
const path = require('path');
const { buildP2Json, findEmptyPayloadValues, listFieldResponses, DECLARATION_TEXT, helpers } = require('../utils/jsonBuilder');
const { normalizeFormData, CHECKBOX_FIELDS } = require('../utils/formFields');

const readFixture = name => JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', name), 'utf8'));

/** The saveP2Data request NSWS shared with the declaration; identifiers anonymised. */
const samplePayload = readFixture('nsws-declaration-sample.json');

/** The previous, unwrapped format, still available through NSWS_PAYLOAD_SHAPE=flat. */
const referencePayload = readFixture('nsws-reference-payload.json');

const sectionOf = (payload, name) => payload[0].forms[0].sections.find(s => s.sectionName === name);

/** The mill account and form input behind the NSWS sample. */
const sampleUser = {
  approvalId: 'M009_D001_A076', swsId: 'SW0000000000', projectNumber: 'P_14',
  undertakingName: 'SAMPLE UNDERTAKING', plantName: 'SAMPLE PLANT', plantCode: '99999',
  state: 'KARNATAKA', capacity: '100.00'
};

const sampleFormData = {
  sugarSeason: '2026-27', month: 'November',
  caneCrushedMonth: '101.11', estimatedCrushRemaining: '101.22', estimatedProductionSeason: '101.33',
  white_from_cane: '1.11', white_from_reprocessing: '2.11', white_from_raw_procured: '3.11',
  white_from_transferred: '4.11', white_from_own_raw: '5.11', white_from_own_raw_produced: '6.11',
  raw_from_cane: '7.11', raw_from_reprocessing: '8.11', raw_procured_domestic: '9.11',
  procured_internal_transfer: '10.11', procured_transfer_plant_code: '11.11',
  procured_transfer_plant_name: 'plant 15', procured_imported_raw: '12.11',
  div_syrup_ethanol: '13.11', div_bheavy_ethanol: '14.11', div_cheavy_ethanol: '15.11',
  div_bheavy_sale: '16.11', div_syrup_sale: '17.11', div_cheavy_sale: '18.11',
  ethanol_syrup: '19.11', ethanol_bheavy: '20.11', ethanol_cheavy: '21.11',
  recovery_purity: '40.22', recovery_pol: '23.11',
  disp_611_date: '2024-12-01', disp_611_qty_released: '1', disp_611_qty_dispatched: '25.11', disp_611_remarks: 'r1',
  disp_612_date: '2024-12-02', disp_612_qty_released: '2', disp_612_qty_dispatched: '27.11', disp_612_remarks: 'r2',
  disp_613_date: '2024-12-03', disp_613_qty_released: '3', disp_613_qty_dispatched: '29.11', disp_613_remarks: 'r3',
  disp_614_date: '2024-12-04', disp_614_qty_released: '4', disp_614_qty_dispatched: '31.11', disp_614_remarks: 'r4',
  disp_62_date: '2024-12-05', disp_62_qty: '32.11',
  disp_63_1_plant_code: '1', disp_63_1_qty: '33.11', disp_63_2_plant_code: '2', disp_63_2_qty: '34.11', disp_63_3_plant_code: '0', disp_63_3_qty: '0',
  disp_64_1_plant_code: '3', disp_64_1_qty: '35.11', disp_64_2_plant_code: '4', disp_64_2_qty: '36.11', disp_64_3_plant_code: '0', disp_64_3_qty: '0',
  disp_65_1_plant_code: '5', disp_65_1_qty: '37.11', disp_65_2_plant_code: '6', disp_65_2_qty: '38.11', disp_65_3_plant_code: '0.00', disp_65_3_qty: '0.00',
  hsn_17011490: '39.11', hsn_17019990: '40.11', hsn_others: '41.11',
  exp_661_order_no: '1', exp_661_date: '2024-12-08', exp_661_qty_released: '42.11', exp_661_qty_dispatched: '43.11',
  exp_662_order_no: '2', exp_662_date: '2024-12-09', exp_662_qty_released: '44.11', exp_662_qty_dispatched: '45.11',
  exp_663_order_no: '3', exp_663_date: '2024-12-10', exp_663_qty_dispatched: '46.11', exp_663_mill_name: 'mill nammmee',
  exp_66b_order_no: '4', exp_66b_date: '2024-12-11', exp_66b_qty_released: '47.11', exp_66b_qty_received: '48.11',
  import_applicable: 'Yes', import_ogl_white: '49.11', import_ogl_raw: '50.11', import_aas: '51.11',
  stock_factory_white_open: '211.11', stock_factory_biss_open: '52.11', stock_factory_biss_close: '53.11',
  stock_factory_raw_open: '193.11', stock_godown_white_open: '54.11', stock_godown_white_close: '55.11',
  stock_godown_biss_open: '56.11', stock_godown_biss_close: '57.11', stock_godown_raw_open: '58.11', stock_godown_raw_close: '79.33',
  pack_jute_50: '65.22', pack_jute_100: '61.11', pack_pp_50: '62.11', pack_other: '63.11',
  cane_current_payable: '65.11', cane_current_paid: '64.11', cane_current_farmers: '450',
  cane_prev1_crushed: '66.22', cane_prev1_production: '67.22', cane_prev1_recovery: '68.22', cane_prev1_payable: '70.22', cane_prev1_paid: '1', cane_prev1_farmers: '450',
  cane_prev2_crushed: '71.22', cane_prev2_production: '72.22', cane_prev2_recovery: '73.22', cane_prev2_payable: '75.22', cane_prev2_paid: '0.01', cane_prev2_farmers: '452',
  cane_prev3_crushed: '76.22', cane_prev3_production: '77.22', cane_prev3_recovery: '78.22', cane_prev3_payable: '80.22', cane_prev3_paid: '0.01', cane_prev3_farmers: '452',
  cane_prev4_crushed: '81.22', cane_prev4_production: '82.22', cane_prev4_recovery: '83.22', cane_prev4_payable: '85.22', cane_prev4_paid: '0.01', cane_prev4_farmers: '454',
  declaration_certified: 'on'
};

/**
 * The sample writes some quantities as "1" where we always send two decimals ("1.00").
 * Quantity fields are the ones carrying a unit; codes, counts and text must match as is.
 */
function withTwoDecimals(node) {
  if (Array.isArray(node)) return node.map(withTwoDecimals);
  if (!node || typeof node !== 'object') return node;
  const out = Object.fromEntries(Object.entries(node).map(([k, v]) => [k, withTwoDecimals(v)]));
  if (/\((MT|in MT|in Rs Cr)\)/.test(out.fieldName || '') && /^\d+$/.test(out.inputValue || '')) {
    out.inputValue = Number(out.inputValue).toFixed(2);
  }
  return out;
}

describe('utils/jsonBuilder.js — matches the NSWS sample request', () => {
  const payload = buildP2Json(sampleUser, normalizeFormData(sampleFormData));

  test('reproduces the sample: same nesting, field names, order and values', () => {
    expect(JSON.stringify(payload, null, 1)).toBe(JSON.stringify(withTwoDecimals(samplePayload), null, 1));
  });

  test('a blank return keeps the same fields, with one row per repeatable section', () => {
    const names = p => p[0].forms[0].sections.map(s => [s.sectionName, s.fieldResponses.map(entry =>
      [].concat(entry).slice(0, 1).map(fr => [fr.fieldName, (fr.subFields || []).map(sf => sf.fieldName)]))]);
    const blank = buildP2Json(sampleUser, { sugarSeason: '2026-27', month: 'November' });
    expect(names(blank)).toEqual(names(samplePayload));
    expect(findEmptyPayloadValues(blank)).toEqual([]);
  });

  test('every entry is wrapped in an array except the Declaration', () => {
    for (const section of payload[0].forms[0].sections) {
      const wrapped = section.fieldResponses.map(Array.isArray);
      expect(new Set(wrapped)).toEqual(new Set([section.sectionName !== 'Declaration']));
    }
  });

  test('the declaration is "Yes" only when the filer certified it', () => {
    const answer = formData => sectionOf(buildP2Json(sampleUser, normalizeFormData(formData)), 'Declaration').fieldResponses;
    expect(answer({ declaration_certified: 'on' })).toEqual([{ fieldName: DECLARATION_TEXT, inputValue: 'Yes' }]);
    expect(answer({})[0].inputValue).toBe('No');
  });

  test('findEmptyPayloadValues finds blanks inside wrapped entries', () => {
    const blankState = buildP2Json({ ...sampleUser, state: ' ' }, sampleFormData);
    expect(findEmptyPayloadValues(blankState)).toEqual(['Sugar Mill Details > State']);
  });

  test('listFieldResponses reads both payload shapes', () => {
    const flat = buildP2Json(sampleUser, sampleFormData, 'flat');
    const count = p => p[0].forms[0].sections.map(s => listFieldResponses(s).length);
    expect(count(payload)).toEqual(count(flat));
    expect(listFieldResponses(undefined)).toEqual([]);
  });
});

/** The exact mill account behind the previously accepted NSWS request. */
const referenceUser = {
  approvalId: 'M009_D001_A076',
  swsId: 'SW0000000001',
  projectNumber: 'P_1',
  undertakingName: 'EXAMPLE SUGARS PRIVATE LIMITED',
  plantName: 'EXAMPLE',
  plantCode: '99998',
  state: 'UTTAR PRADESH',
  capacity: '2500'
};

/** Form input that must reproduce the reference payload byte for byte. */
const referenceFormData = {
  sugarSeason: '2025-26',
  month: 'February',
  caneCrushedMonth: '12054.80',
  estimatedCrushRemaining: '0',
  estimatedProductionSeason: '0',
  declaration_certified: true,

  prod_white_enabled: true,
  white_from_cane: '1487.90',
  white_from_reprocessing: '0',
  white_from_raw_procured: '0',
  white_from_transferred: '0',
  white_from_own_raw: '0',
  white_from_own_raw_produced: '0',

  prod_raw_enabled: true,
  raw_from_cane: '0',
  raw_from_reprocessing: '0',
  raw_procured_domestic: '0',

  prod_procured_enabled: true,
  procured_internal_transfer: '0',
  procured_transfer_plant_code: '0',
  procured_transfer_plant_name: '0',
  procured_imported_raw: '0',

  prod_diversion_enabled: true,
  div_syrup_ethanol: '0',
  div_bheavy_ethanol: '0',
  div_cheavy_ethanol: '0',
  div_bheavy_sale: '0',
  div_syrup_sale: '0',
  div_cheavy_sale: '0',

  prod_ethanol_enabled: true,
  ethanol_syrup: '0',
  ethanol_bheavy: '0',
  ethanol_cheavy: '0',

  recovery_purity: '80.90',
  recovery_pol: '11.53',

  disp_611_enabled: true,
  disp_611_date: '2026-01-30',
  disp_611_qty_released: '1278',
  disp_611_qty_dispatched: '1133',
  disp_611_remarks: '0',

  disp_612_enabled: true,
  disp_612_date: '16/03/2026',
  disp_612_qty_released: '0',
  disp_612_qty_dispatched: '0',
  disp_612_remarks: '0',

  disp_613_enabled: true,
  disp_613_date: '16/03/2026',
  disp_613_qty_released: '0',
  disp_613_qty_dispatched: '0',
  disp_613_remarks: '0',

  disp_614_enabled: true,
  disp_614_date: '16/03/2026',
  disp_614_qty_released: '0',
  disp_614_qty_dispatched: '0',
  disp_614_remarks: '0',

  disp_62_enabled: true,
  disp_62_date: '16/03/2026',
  disp_62_qty: '0',

  disp_63_enabled: true,
  disp_63_1_plant_code: '0',
  disp_63_1_qty: '0',

  disp_64_enabled: true,
  disp_64_1_plant_code: '0',
  disp_64_1_qty: '0',

  disp_65_enabled: true,
  disp_65_1_plant_code: '0',
  disp_65_1_qty: '0',

  hsn_17011490: '1133',
  hsn_17019990: '0',
  hsn_others: '0',

  exp_661_enabled: true,
  exp_661_order_no: '0',
  exp_661_date: '16/03/2026',
  exp_661_qty_released: '0',
  exp_661_qty_dispatched: '0',

  exp_662_enabled: true,
  exp_662_order_no: '0',
  exp_662_date: '16/03/2026',
  exp_662_qty_released: '0',
  exp_662_qty_dispatched: '0',

  exp_663_enabled: true,
  exp_663_order_no: '0',
  exp_663_date: '16/03/2026',
  exp_663_qty_dispatched: '0',
  exp_663_mill_name: '0',

  exp_66b_enabled: true,
  exp_66b_order_no: '0',
  exp_66b_date: '16/03/2026',
  exp_66b_qty_released: '0',
  exp_66b_qty_received: '0',

  import_applicable: 'Yes',
  import_ogl_white: '0',
  import_ogl_raw: '0',
  import_aas: '0',

  stock_factory_white_open: '7879.70',
  stock_factory_biss_open: '0',
  stock_factory_biss_close: '0',
  stock_factory_raw_open: '0',
  stock_godown_white_open: '0',
  stock_godown_white_close: '0',
  stock_godown_biss_open: '0',
  stock_godown_biss_close: '0',
  stock_godown_raw_open: '0',
  stock_godown_raw_close: '0',

  pack_jute_50: '0',
  pack_jute_100: '0',
  pack_pp_50: '8234.60',
  pack_other: '0',

  cane_current_payable: '4.68',
  cane_current_paid: '4.24',
  cane_current_farmers: '699',

  cane_prev1_crushed: '75428',
  cane_prev1_production: '6548.10',
  cane_prev1_recovery: '8.68',
  cane_prev1_payable: '25.52',
  cane_prev1_paid: '0',
  cane_prev1_farmers: '710',

  cane_prev2_crushed: '122454.80',
  cane_prev2_production: '12331.50',
  cane_prev2_recovery: '0',
  cane_prev2_payable: '42.21',
  cane_prev2_paid: '0',
  cane_prev2_farmers: '0',

  cane_prev3_crushed: '0',
  cane_prev3_production: '0',
  cane_prev3_recovery: '0',
  cane_prev3_payable: '32.14',
  cane_prev3_paid: '0',
  cane_prev3_farmers: '0',

  cane_prev4_crushed: '117367.50',
  cane_prev4_production: '11674.00',
  cane_prev4_recovery: '9.95',
  cane_prev4_payable: '38.48',
  cane_prev4_paid: '0',
  cane_prev4_farmers: '986'
};

/** The remaining suites describe the previous format and the rules common to both. */
const buildFlat = (user, formData) => buildP2Json(user, formData, 'flat');

/** Walks the payload and collects "section > field > subField" paths. */
function collectPaths(payload) {
  const paths = [];
  for (const section of payload[0].forms[0].sections) {
    for (const fr of section.fieldResponses) {
      const base = `${section.sectionName} > ${fr.fieldName}${fr.serialNumber ? ` #${fr.serialNumber}` : ''}`;
      if (Array.isArray(fr.subFields)) {
        for (const sf of fr.subFields) paths.push(`${base} > ${sf.fieldName}`);
      } else {
        paths.push(base);
      }
    }
  }
  return paths;
}

/**
 * The builder must reproduce the captured NSWS request EXACTLY - no additions.
 *
 * A previous revision sent a "superset" payload (cumulative/arrears figures for every
 * previous season, both farmer-count labels, and a Closing Stock for the two factory
 * rows NSWS derives itself) on the theory that NSWS ignores subField names it does not
 * know. It does not: those 26 extra subFields made the API answer HTTP 500. The known-
 * good request is the contract, so parity is asserted strictly and in both directions.
 */
const FARMERS_FIELD = 'No. of farmers from which cane procured';
const FARMERS_FIELD_MONTH = 'No. of farmers from which cane procured - During the Month';

/** The exact set of subFields NSWS defines for a previous sugar season, in order. */
const PREV_SEASON_SUBFIELDS = [
  'Cane Crushed',
  'Sugar Production (in MT)',
  'Sugar Recovery',
  'Cane Price Payable (in Rs Cr) - During the Sugar Season',
  'Cane Price Paid (in Rs Cr) - During the Month'
];

describe('utils/jsonBuilder.js — previous format (NSWS_PAYLOAD_SHAPE=flat)', () => {
  const payload = buildFlat(referenceUser, referenceFormData);

  test('reproduces the known-good NSWS payload exactly', () => {
    expect(payload).toEqual(referencePayload);
  });

  test('sends no field the known-good request did not, and drops none of its fields', () => {
    const ours = collectPaths(payload);
    const theirs = collectPaths(referencePayload);
    expect(ours.filter(p => !theirs.includes(p))).toEqual([]);
    expect(theirs.filter(p => !ours.includes(p))).toEqual([]);
  });

  test('the farmer-count label follows how recent the season is', () => {
    const dues = payload[0].forms[0].sections.find(s => s.sectionName === 'Cane Dues Data');
    expect(dues.fieldResponses).toHaveLength(5);

    const labelOf = fr => fr.subFields[fr.subFields.length - 1].fieldName;

    // Current season and the two OLDEST previous seasons use the plain label...
    expect(labelOf(dues.fieldResponses[0])).toBe(FARMERS_FIELD);
    expect(labelOf(dues.fieldResponses[3])).toBe(FARMERS_FIELD);
    expect(labelOf(dues.fieldResponses[4])).toBe(FARMERS_FIELD);
    // ...while the two most recent previous seasons use the monthly variant. NSWS
    // answers "Kindly provide mandatory subField under Field Sugar Season - <season>"
    // for exactly these two when the plain label is used, so this is not cosmetic.
    expect(labelOf(dues.fieldResponses[1])).toBe(FARMERS_FIELD_MONTH);
    expect(labelOf(dues.fieldResponses[2])).toBe(FARMERS_FIELD_MONTH);
  });

  test('a previous season carries exactly the six subFields NSWS defines', () => {
    const dues = payload[0].forms[0].sections.find(s => s.sectionName === 'Cane Dues Data');
    for (const [idx, season] of dues.fieldResponses.slice(1).entries()) {
      expect(season.subFields.map(sf => sf.fieldName)).toEqual([
        ...PREV_SEASON_SUBFIELDS,
        idx < 2 ? FARMERS_FIELD_MONTH : FARMERS_FIELD
      ]);
    }
  });

  test('the current season carries exactly its three subFields', () => {
    const dues = payload[0].forms[0].sections.find(s => s.sectionName === 'Cane Dues Data');
    expect(dues.fieldResponses[0].subFields.map(sf => sf.fieldName)).toEqual([
      'Cane Price Payable (in Rs Cr) - During the Month',
      'Cane Price Paid (in Rs Cr) - During the Month',
      FARMERS_FIELD
    ]);
  });

  test('NSWS derives closing stock for the two factory rows, so it is never sent', () => {
    const stock = payload[0].forms[0].sections.find(s => s.sectionName === 'Stock of Sugar (In MT)');
    expect(stock.fieldResponses).toHaveLength(6);

    const byName = Object.fromEntries(
      stock.fieldResponses.map(fr => [fr.fieldName, fr.subFields.map(sf => sf.fieldName)])
    );
    expect(byName['Factory Premises - White Sugar']).toEqual(['Opening Stock']);
    expect(byName['Factory Premises - Raw Sugar']).toEqual(['Opening Stock']);

    // Every other row still reports both figures.
    for (const name of [
      'Factory Premises - BISS / Brown Sugar, If any',
      'Outside Godown (Duty paid) - White Sugar',
      'Outside Godown (Duty paid) - BISS / Brown Sugar, If any',
      'Outside Godown (Duty paid) - Raw Sugar'
    ]) {
      expect(byName[name]).toEqual(['Opening Stock', 'Closing Stock']);
    }
  });

  test('field name coverage matches the reference payload with no gaps', () => {
    expect(collectPaths(payload)).toEqual(collectPaths(referencePayload));
  });

  test('fieldResponses is always a flat array of objects (never nested arrays)', () => {
    for (const section of payload[0].forms[0].sections) {
      expect(Array.isArray(section.fieldResponses)).toBe(true);
      for (const fr of section.fieldResponses) {
        expect(Array.isArray(fr)).toBe(false);
        expect(typeof fr).toBe('object');
        expect(typeof fr.fieldName).toBe('string');
        if (fr.subFields) {
          for (const sf of fr.subFields) {
            expect(Array.isArray(sf)).toBe(false);
            expect(typeof sf.inputValue).toBe('string');
          }
        } else {
          expect(typeof fr.inputValue).toBe('string');
        }
      }
    }
  });

  test('every inputValue is a non-empty string', () => {
    for (const section of payload[0].forms[0].sections) {
      for (const fr of section.fieldResponses) {
        const values = fr.subFields ? fr.subFields.map(sf => sf.inputValue) : [fr.inputValue];
        for (const v of values) {
          expect(typeof v).toBe('string');
          expect(v.length).toBeGreaterThan(0);
        }
      }
    }
  });

  test('Import field names use ASCII hyphens, not en dashes', () => {
    const importSection = payload[0].forms[0].sections.find(s => s.sectionName === 'Import');
    for (const fr of importSection.fieldResponses) {
      expect(fr.fieldName).not.toMatch(/[\u2013\u2014]/);
    }
  });

  test('Declaration section carries mandatory DFPD undertaking with value Yes', () => {
    const declSection = payload[0].forms[0].sections.find(s => s.sectionName === 'Declaration');
    expect(declSection).toBeDefined();
    expect(declSection.fieldResponses).toHaveLength(1);
    expect(declSection.fieldResponses[0].inputValue).toBe('Yes');
    expect(declSection.fieldResponses[0].fieldName).toContain('Sugar Management Portal');
  });
});

describe('utils/jsonBuilder.js — defaults & coercion', () => {
  test('blank form still produces a structurally valid payload with 0.00 defaults', () => {
    const payload = buildFlat(referenceUser, { sugarSeason: '2024-25', month: 'November' });
    const sections = payload[0].forms[0].sections;

    const caneCrushed = sections.find(s => s.sectionName === 'Cane Crushed');
    expect(caneCrushed.fieldResponses[1].inputValue).toBe('0.00');
    expect(caneCrushed.fieldResponses[2].inputValue).toBe('0.00');
    expect(caneCrushed.fieldResponses[3].inputValue).toBe('0.00');

    // The P2 return is a complete declaration: every subsection is always sent,
    // zero-filled, exactly as the accepted reference payload does.
    const production = sections.find(s => s.sectionName.startsWith('Production of white'));
    expect(production.fieldResponses).toHaveLength(7);
    expect(production.fieldResponses[6].fieldName).toBe('4. Recovery % age');

    const dispatches = sections.find(s => s.sectionName === 'Dispatches');
    expect(dispatches.fieldResponses[dispatches.fieldResponses.length - 1].fieldName)
      .toBe('HSN code and related details');
    expect(dispatches.fieldResponses[1].fieldName).toBe('6.1.1 Domestic Dispatch w.r.t. monthly release quantity');

    const exportSection = sections.find(s => s.sectionName === 'Export');
    expect(exportSection.fieldResponses).toHaveLength(5);

    const importSection = sections.find(s => s.sectionName === 'Import');
    expect(importSection.fieldResponses).toHaveLength(4);
    expect(importSection.fieldResponses[0].inputValue).toBe('No');
  });

  test('every "Select" list is always the full NSWS list, whatever the toggles say', () => {
    const refSelect = sectionName => referencePayload[0].forms[0].sections
      .find(s => s.sectionName === sectionName).fieldResponses
      .find(fr => fr.fieldName === 'Select').inputValue;

    for (const formData of [
      { sugarSeason: '2025-26' },
      normalizeFormData({ sugarSeason: '2025-26' }),
      { ...referenceFormData }
    ]) {
      const sections = buildFlat(referenceUser, formData)[0].forms[0].sections;
      for (const name of ['Production of white / refined / Raw Sugar from Domestic sources', 'Dispatches', 'Export']) {
        const select = sections.find(s => s.sectionName === name).fieldResponses[0];
        expect(select.fieldName).toBe('Select');
        expect(select.inputValue).toBe(refSelect(name));
      }
    }
  });

  test('the payload field set is identical whether section toggles are on or off', () => {
    const base = { sugarSeason: '2025-26', month: 'FEBRUARY' };
    const allOn = {};
    for (const key of CHECKBOX_FIELDS) allOn[key] = 'on';

    const off = collectPaths(buildFlat(referenceUser, normalizeFormData(base)));
    const on = collectPaths(buildFlat(referenceUser, normalizeFormData({ ...base, ...allOn })));
    const ref = collectPaths(referencePayload);

    expect(off).toEqual(ref);
    expect(on).toEqual(ref);
  });

  test('Import always sends all four fields, zero-filled when not applicable', () => {
    for (const answer of ['No', '', undefined, 'Yes']) {
      const sections = buildFlat(referenceUser, {
        sugarSeason: '2025-26',
        import_applicable: answer
      })[0].forms[0].sections;
      const importSection = sections.find(s => s.sectionName === 'Import');

      expect(importSection.fieldResponses.map(fr => fr.fieldName)).toEqual([
        'Is there any import applicable?',
        '6.7 (a) Import under OGL - (i) White/refined Sugar - Qty Received - During the Month (MT)',
        '6.7 (a) Import under OGL - (ii) Raw Sugar - Qty Received - During the Month (MT)',
        '6.7 (b) Import under AAS - Qty Received - During the Month (MT)'
      ]);
      expect(importSection.fieldResponses.slice(1).map(fr => fr.inputValue)).toEqual(['0.00', '0.00', '0.00']);
    }
  });

  test('Import quantities are zeroed when the mill answers "No", even if values were typed', () => {
    const sections = buildFlat(referenceUser, {
      sugarSeason: '2025-26',
      import_applicable: 'No',
      import_ogl_white: '120.50',
      import_ogl_raw: '80',
      import_aas: '15.25'
    })[0].forms[0].sections;
    const importSection = sections.find(s => s.sectionName === 'Import');
    expect(importSection.fieldResponses.slice(1).map(fr => fr.inputValue)).toEqual(['0.00', '0.00', '0.00']);
  });

  test('month is uppercased in the previous format', () => {
    const payload = buildFlat(referenceUser, { sugarSeason: '2025-26', month: 'February' });
    const applied = payload[0].forms[0].sections[0];
    expect(applied.fieldResponses[1].inputValue).toBe('FEBRUARY');
  });

  test('cane dues seasons are derived from the selected sugar season', () => {
    const payload = buildFlat(referenceUser, { sugarSeason: '2025-26' });
    const caneDues = payload[0].forms[0].sections.find(s => s.sectionName === 'Cane Dues Data');
    expect(caneDues.fieldResponses.map(fr => fr.fieldName)).toEqual([
      'Sugar Season - 2025-26',
      'Sugar Season - 2024-25',
      'Sugar Season - 2023-24',
      'Sugar Season - 2022-23',
      'Sugar Season - 2021-22'
    ]);
  });

  test('serial rows are renumbered contiguously and blank rows are skipped', () => {
    const payload = buildFlat(referenceUser, {
      sugarSeason: '2025-26',
      disp_63_enabled: true,
      disp_63_1_plant_code: '',
      disp_63_1_qty: '',
      disp_63_2_plant_code: '12345',
      disp_63_2_qty: '10',
      disp_63_3_plant_code: '67890',
      disp_63_3_qty: '20.5'
    });
    const dispatches = payload[0].forms[0].sections.find(s => s.sectionName === 'Dispatches');
    const rows = dispatches.fieldResponses.filter(fr => fr.fieldName.startsWith('6.3 '));
    expect(rows.map(r => r.serialNumber)).toEqual(['1', '2']);
    expect(rows[0].subFields[0].inputValue).toBe('12345');
    expect(rows[1].subFields[1].inputValue).toBe('20.50');
  });

  test('helpers coerce values the way NSWS expects', () => {
    expect(helpers.num('1,234.5')).toBe('1234.50');
    expect(helpers.num('')).toBe('0.00');
    expect(helpers.num('abc')).toBe('0.00');
    expect(helpers.int('699.4')).toBe('699');
    expect(helpers.text('  ')).toBe('0');
    expect(helpers.date('2026-01-30')).toBe('30/01/2026');
    expect(helpers.date('16/03/2026')).toBe('16/03/2026');
    expect(helpers.date('')).toMatch(/^\d{2}\/\d{2}\/\d{4}$/);
    expect(helpers.seasonLabel(2025)).toBe('2025-26');
    expect(helpers.seasonStartYear('2025-26')).toBe(2025);
  });
});
