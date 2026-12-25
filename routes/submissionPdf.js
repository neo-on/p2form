// Loaded on the first download only: pdfkit and its font tools are large, and most
// sessions never ask for a PDF.
const PDFDocument = require('pdfkit');

const MARGIN = 40;
const FOOTER_SPACE = 14;
const COLOR = { accent: '#4f46e5', text: '#1e293b', label: '#475569', line: '#cbd5e1', tint: '#eef2ff' };

/** The built-in PDF fonts only cover Latin characters; anything else prints as garbage. */
function printable(value) {
  const text = value === undefined || value === null || value === '' ? '-' : String(value);
  return text.replace(/₹/g, 'Rs ').replace(/[^\n\x20-\x7e\xa0-\xff–—‘’“”•…]/g, '?');
}

/** Sections of the filed payload; also survives records whose payload is not as expected. */
function sectionsOf(p2Json) {
  const sections = Array.isArray(p2Json) && p2Json[0]?.forms?.[0]?.sections;
  return Array.isArray(sections) ? sections.filter(Boolean) : [];
}

/** Entries are wrapped in arrays since November 2026; older filings hold them directly. */
function fieldsOf(section) {
  return (section?.fieldResponses || []).flat().filter(field => field && field.fieldName);
}

/** Draws the report of one filing. The caller pipes the returned document and ends it. */
function createSubmissionPdf(user, submission) {
  // Pages stay in memory until the total for "Page 1 of 5" is known.
  const doc = new PDFDocument({ size: 'A4', margin: MARGIN, bufferPages: true });
  const width = doc.page.width - MARGIN * 2;
  const bottom = doc.page.height - MARGIN - FOOTER_SPACE;
  const valueX = MARGIN + width * 0.64;
  let y = MARGIN;

  /** Starts a new page unless `height` still fits on this one. */
  function reserve(height) {
    if (y + height <= bottom) return;
    doc.addPage();
    y = MARGIN;
  }

  function sectionTitle(title) {
    reserve(70); // keep the title together with its first rows
    y += 8;
    doc.rect(MARGIN, y, width, 20).fill(COLOR.accent);
    doc.font('Helvetica-Bold').fontSize(9.5).fillColor('#ffffff').text(printable(title), MARGIN + 8, y + 6);
    y += 24;
  }

  function groupTitle(title) {
    doc.font('Helvetica-Bold').fontSize(8.5);
    const height = doc.heightOfString(printable(title), { width: width - 16 }) + 8;
    reserve(height + 20);
    doc.rect(MARGIN, y, width, height).fill(COLOR.tint);
    doc.fillColor(COLOR.accent).text(printable(title), MARGIN + 8, y + 5, { width: width - 16 });
    y += height;
  }

  function row(label, value) {
    const labelText = printable(label);
    const valueText = printable(value);
    const labelBox = { width: valueX - MARGIN - 20 };
    const valueBox = { width: MARGIN + width - valueX - 8 };
    const labelHeight = doc.font('Helvetica').fontSize(8.5).heightOfString(labelText, labelBox);
    const valueHeight = doc.font('Helvetica-Bold').heightOfString(valueText, valueBox);
    const height = Math.max(labelHeight, valueHeight) + 6;

    reserve(height);
    doc.font('Helvetica').fillColor(COLOR.label).text(labelText, MARGIN + 8, y + 3.5, labelBox);
    doc.font('Helvetica-Bold').fillColor(COLOR.text).text(valueText, valueX, y + 3.5, valueBox);
    y += height;
    doc.moveTo(MARGIN, y).lineTo(MARGIN + width, y).lineWidth(0.4).strokeColor(COLOR.line).stroke();
  }

  const sections = sectionsOf(submission.p2Json);
  // The mill as it was filed. The account may have been edited since.
  const mill = fieldsOf(sections.find(s => s.sectionName === 'Sugar Mill Details'));
  const filed = (name, fallback) => mill.find(field => field.fieldName === name)?.inputValue || fallback;
  const plant = filed('Plant Name', user.plantName);

  doc.font('Helvetica-Bold').fontSize(17).fillColor(COLOR.text).text('P2 Return - Submission Report', MARGIN, y);
  doc.font('Helvetica').fontSize(9).fillColor(COLOR.label)
    .text('Directorate of Sugar, filed through the National Single Window System (NSWS)', MARGIN, y + 21);
  y += 40;

  row('NSWS acknowledgement ID', submission.uniqueId || 'Not recorded');
  row('Filed on', new Date(submission.createdAt)
    .toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'long', timeStyle: 'short' }));
  row('Sugar season and month', `${submission.sugarSeason || '-'}, ${submission.month || '-'}`);
  row('Undertaking', filed('Name of the Undertaking/Group', user.undertakingName));
  row('Plant', `${plant} (${filed('Plant Code', user.plantCode)})`);
  row('SWS ID', submission.p2Json?.[0]?.swsId || user.swsId);
  row('Reference in this app', submission._id);

  for (const section of sections) {
    sectionTitle(section.sectionName);
    for (const field of fieldsOf(section)) {
      if (field.fieldName === 'Select') continue; // only lists the groups that follow
      if (Array.isArray(field.subFields)) {
        groupTitle(field.serialNumber ? `${field.fieldName} (#${field.serialNumber})` : field.fieldName);
        for (const sub of field.subFields) row(sub.fieldName, sub.inputValue);
      } else {
        row(field.fieldName, field.inputValue);
      }
    }
  }

  sectionTitle('NSWS response');
  row('HTTP status', submission.statusCode);
  doc.font('Courier').fontSize(7.5).fillColor(COLOR.label);
  y += 6;
  for (const line of (JSON.stringify(submission.apiResponse, null, 2) || '').slice(0, 5000).split('\n')) {
    const text = printable(line);
    const height = doc.heightOfString(text, { width: width - 16 });
    reserve(height);
    doc.text(text, MARGIN + 8, y, { width: width - 16 });
    y += height + 1;
  }

  const { count } = doc.bufferedPageRange();
  const footer = printable(`${plant} - ${submission.sugarSeason || ''} ${submission.month || ''}`);
  for (let page = 0; page < count; page++) {
    doc.switchToPage(page);
    // pdfkit adds a page for any text below the bottom margin, and the footer is there.
    doc.page.margins.bottom = 0;
    const footerY = doc.page.height - MARGIN;
    doc.font('Helvetica').fontSize(7.5).fillColor(COLOR.label)
      .text(footer, MARGIN, footerY, { width: width * 0.75, height: 9, ellipsis: true })
      .text(`Page ${page + 1} of ${count}`, MARGIN, footerY, { width, align: 'right' });
  }
  return doc;
}

module.exports = createSubmissionPdf;
