// The official Form 2229E is filled in by the browser under the production CSP: two screened applicants on one lease,
// the unit's own answers, text too long for its box, names the form's font can't draw, then everyone signs.
'use strict';
const { test, expect } = require('@playwright/test');
const fs = require('node:fs');
const path = require('node:path');
const { watchCsp } = require('./csp.js');
const pdfjs = require('pdfjs-dist/legacy/build/pdf.js');

const MOD = path.join(__dirname, 'node_modules'), CDN = 'https://cdnjs.cloudflare.com/ajax/libs/';
const LOCAL = { [CDN + 'jspdf/2.5.1/jspdf.umd.min.js']: 'jspdf/dist/jspdf.umd.min.js', [CDN + 'pdf.js/3.11.174/pdf.min.js']: 'pdfjs-dist/build/pdf.min.js', [CDN + 'pdf.js/3.11.174/pdf.worker.min.js']: 'pdfjs-dist/build/pdf.worker.min.js' };
test.skip(!!process.env.LEASE_E2E_NO_BROWSER, 'Chromium could not start: ' + process.env.LEASE_E2E_NO_BROWSER);

let errors;
test.beforeEach(async ({ page, baseURL }) => {
  errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await watchCsp(page, errors);
  await page.route('**/*', (route) => {
    const url = route.request().url();
    if (url.startsWith(baseURL)) return route.continue();
    if (LOCAL[url]) return route.fulfill({ path: path.join(MOD, LOCAL[url]), contentType: 'text/javascript', headers: { 'access-control-allow-origin': '*' } });
    return route.abort('blockedbyclient');
  });
});
test.afterEach(() => expect(errors, 'no errors or CSP violations').toEqual([]));

async function read(file) {
  const pdf = await pdfjs.getDocument({ data: new Uint8Array(fs.readFileSync(file)), isEvalSupported: false }).promise, fields = {};
  let text = '', stamps = 0;
  for (let p = 1; p <= pdf.numPages; p++) {
    const page = await pdf.getPage(p);
    text += (await page.getTextContent()).items.map((i) => i.str).join(' ') + '\n';
    for (const a of await page.getAnnotations()) { if (a.subtype === 'Stamp') stamps++; if (a.fieldName) { const k = a.fieldName.replace('form1[0].page1[0].body[0].', '').replace(/\[0\]/g, ''); fields[k] = a.checkBox || a.radioButton ? a.fieldValue === a.buttonValue || (a.checkBox && a.fieldValue === a.exportValue) : a.fieldValue; } }
  }
  return { pages: pdf.numPages, text, fields, stamps };
}
async function downloads(page, n, act) {
  const got = []; const on = (d) => got.push(d); page.on('download', on); await act();
  await expect.poll(() => got.length, { timeout: 30000 }).toBe(n); page.off('download', on);
  return Promise.all(got.map(async (d) => { const to = path.join(test.info().outputDir, got.indexOf(d) + '-' + d.suggestedFilename()); await d.saveAs(to); return { name: d.suggestedFilename(), path: to }; }));
}

test('two applicants, one official lease, signed by everyone', async ({ page }) => {
  await page.goto('/app');
  const lead = await page.evaluate(() => {
    data.owner = { name: 'Jordan Example', address: '88 Sample Cres, Mississauga ON L5B 0A0', phone: '905-555-0142', email: 'jordan@example.com' };
    const u = addRental(data, { address: '45 Demo Ave, Toronto ON M5V 0A0', label: 'Unit 2' }, uid);
    u.leaseInfo = { parkingSpaces: '1', parkingDescription: 'Stall 3, outdoor', includesHeat: 'yes', includesWater: 'yes', includesElectricity: 'no', internet: 'yes', smokingAllowed: 'false', noAdhesive: 'yes', laundry: 'paid', gas: 'no', airConditioning: 'yes', guestParking: 'free', condo: 'no', insuranceRequired: 'yes' };
    const mk = (name) => { const s = blankScreening(); s.unitId = u.id; s.applicant = { name, email: (/^\w/.test(name) ? 'alex' : 'liming') + '@example.com', phone: '', address: '' }; s.rental = { property: unitAddress(u), rent: '2100', moveIn: '2027-02-01' }; s.decision = { choice: 'offer', text: '', date: '' }; data.screenings.push(s); return s; };
    const a = mk('Alex Sample'); mk('李明'); a.agreement.rentMethod = 'Interac e-Transfer to the address the landlord gives in writing. '.repeat(6); a.agreement.emailNotices = 'yes'; a.agreement.termEnd = '2028-01-31';
    save(); ui = { view: 'rentals', unitId: u.id }; render(); return a.id;
  });
  await page.getByRole('button', { name: 'Prepare one lease' }).click();
  await expect(page).toHaveURL(new RegExp('/applicants/' + lead + '/lease'));
  const draft = await downloads(page, 2, () => page.locator('main [data-onclick="downloadLeasePdf()"]').first().click());
  expect(draft.map((d) => d.name).sort()).toEqual(['2027-02-01-45-Demo-Ave-Toronto-ON-M5V-0A0-Unit-2-attachment.pdf', '2027-02-01-45-Demo-Ave-Toronto-ON-M5V-0A0-Unit-2.pdf']);
  const form = await read(draft.find((d) => !/attachment/.test(d.name)).path), extra = await read(draft.find((d) => /attachment/.test(d.name)).path);
  expect(form.pages).toBe(14);
  expect(form.text).toContain('Standard Form of Lease');
  expect(form.fields['section2.busStreetName']).toBe('Demo Ave');
  expect(form.fields['section2.vehicle']).toBe('1 space: Stall 3, outdoor');
  expect(form.fields['section6.suggestions.service.other.specify']).toBe('High-speed internet');
  expect(form.fields['section5.#subform[3].questiond']).toContain('(see attachment)');
  expect(form.fields['section3.question1.email']).toContain('alex@example.com');
  expect(form.stamps).toBeGreaterThan(0); // 李明, drawn by the browser
  expect(extra.text).toContain('will not use adhesives');
  expect(form.text + extra.text).not.toMatch(/LEASE -|Landlord Essentials/);
  expect(await page.evaluate(() => data.tenancies.map((t) => t.tenants.map((x) => x.name).join()).join(';'))).toBe('Alex Sample,李明');

  await page.getByRole('button', { name: 'Sign on this device' }).click();
  for (const [key, role, name] of [['landlord', 'landlord', ''], ['tenant', 'tenant', 'Alex Sample'], ['tenant-2', 'additional tenant', '李明']]) {
    await page.locator('#es-consent-' + key).check();
    if (name) await page.locator('#es-typed-' + key).fill(name);
    else { const b = await page.locator('#es-pad-' + key).boundingBox(); await page.mouse.move(b.x + 20, b.y + 30); await page.mouse.down(); for (let i = 1; i < 12; i++) await page.mouse.move(b.x + 20 + i * 18, b.y + 30 + (i % 2 ? 14 : -10)); await page.mouse.up(); }
    await page.getByRole('button', { name: 'Sign as ' + role, exact: true }).click();
  }
  const signed = await downloads(page, 2, () => page.getByRole('button', { name: /Finish: save and download/ }).click());
  const sf = await read(signed.find((d) => !/attachment/.test(d.name)).path), rec = await read(signed.find((d) => /attachment/.test(d.name)).path);
  expect(sf.stamps).toBe(form.stamps + 3);
  expect(sf.fields['section17.tenants.signature2.date']).toMatch(/^\d{4}\/\d\d\/\d\d$/);
  expect(rec.text).toContain('Electronic signing record');
  const sha = require('node:crypto').createHash('sha256').update(fs.readFileSync(signed.find((d) => !/attachment/.test(d.name)).path)).digest('hex');
  expect(rec.text).toContain(sha);
});
