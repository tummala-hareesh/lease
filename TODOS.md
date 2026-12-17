# TODOS

Open work is tracked as GitHub issues (label `megastar:backlog`). This file keeps the reasoning for items that are not
issues yet.

## ES modules (`type="module"`)
- **What:** Load `js/` as ES modules with explicit imports instead of classic scripts sharing one global scope.
- **Why not now:** The security goal of #21 is met without it: there are no inline handlers (`js/actions.js`) and the
  CSP is enforced without `'unsafe-inline'` (#22). Modules would mean rewriting every cross-file reference and the
  Node test loader (`tests/load-app.js`), for tidiness rather than safety.
- **When:** If a bundler is adopted, or global-name clashes start costing time (`tests/split.test.js` catches them today).
- **Priority:** P4.
