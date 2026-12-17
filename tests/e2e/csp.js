// Collects Content Security Policy violations into a spec's error list (#22). The test server sends vercel.json's
// headers, so a violation here is one a visitor would hit in production.
'use strict';
async function watchCsp(page, out) {
  page.on('console', (m) => { if (/Content Security Policy/i.test(m.text())) out.push('CSP: ' + m.text()); });
  await page.addInitScript(() => document.addEventListener('securitypolicyviolation', (e) =>
    console.error('Content Security Policy violation: ' + e.violatedDirective + ' ' + e.blockedURI)));
}
module.exports = { watchCsp };
