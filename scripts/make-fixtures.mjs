// Generates tests/fixtures/sample.pdf: 12 text pages, an AcroForm on p1, /Rotate 90 on p3, a CropBox [50 100 500 750] on p4.
import { PDFDocument, StandardFonts, degrees, rgb } from 'pdf-lib';
import { mkdirSync, writeFileSync } from 'node:fs';

const doc = await PDFDocument.create();
const font = await doc.embedFont(StandardFonts.Helvetica);
const bold = await doc.embedFont(StandardFonts.HelveticaBold);
const times = await doc.embedFont(StandardFonts.TimesRoman);
for (let i = 0; i < 12; i++) {
  const p = doc.addPage([595.28, 841.89]);
  p.drawText(`Invoice #${1000 + i}`, { x: 72, y: 760, size: 22, font: bold });
  p.drawText('Folio Test Company Ltd. — 42 Example Street, Sample City', { x: 72, y: 730, size: 11, font });
  for (let l = 0; l < 30; l++) {
    p.drawText(`Line ${l + 1}: The quick brown fox jumps over the lazy dog. Amount due: $${(l * 13.37).toFixed(2)}`, { x: 72, y: 690 - l * 18, size: 10.5, font: l % 5 === 0 ? times : font });
  }
  p.drawRectangle({ x: 72, y: 90, width: 451, height: 40, borderColor: rgb(0.2, 0.3, 0.8), borderWidth: 1 });
  p.drawText(`Page ${i + 1}`, { x: 280, y: 40, size: 9, font });
  if (i === 2) p.setRotation(degrees(90));
  if (i === 3) p.setCropBox(50, 100, 450, 650);
}
const form = doc.getForm();
const name = form.createTextField('applicant.name');
name.addToPage(doc.getPage(0), { x: 72, y: 100, width: 220, height: 22 });
const agree = form.createCheckBox('agree');
agree.addToPage(doc.getPage(0), { x: 310, y: 102, width: 18, height: 18 });
const country = form.createDropdown('country');
country.addOptions(['Norway', 'Germany', 'Japan']);
country.addToPage(doc.getPage(0), { x: 340, y: 100, width: 150, height: 22 });
mkdirSync('tests/fixtures', { recursive: true });
writeFileSync('tests/fixtures/sample.pdf', await doc.save());
console.log('wrote tests/fixtures/sample.pdf');
