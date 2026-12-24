# 🔐 Data and privacy

LEASE has **no account and no database**. Everything the landlord enters lives in their own browser's
`localStorage`, with an encrypted backup file for moving between devices. No applicant data is sent anywhere unless
the landlord points the app at their own self-host.

## 💾 Saved data (`js/store.js`)

| Key | What |
|---|---|
| `localStorage['lease:v2']` | The whole store. `save()` writes it and increments `rev`. |
| `localStorage['tenantScreening:v1']` | A copy in the old format, written on every save, so redeploying an older version (rollback) still shows current screenings and owner profiles. Never deleted. |
| IndexedDB `tenantScreening` / `kv` | The LTB decisions catalogue, and each signed lease PDF under `signed-lease:<tenancy id>` (not in backups yet; see [E-signing](e-signing.md)). |

**v2 shape:** `{schema:2, rev, updatedAt, migratedFromV1At, lastBackupAt, settings, owner, ownerProfiles[],
screenings[], properties[], units[], tenancies[], ledger[], notices[], auditLog[], retainedRecords[]}`.
`units[].policies[]` appear once a unit's screening policy is fixed. The lease stays in `screening.agreement`;
a tenancy points at it through `screeningId` (one copy only). A signed lease adds `tenancies[].signedLease`
(hashes, times, methods; [E-signing](e-signing.md)).

```
first load:  lease:v2 present? ── yes ─▶ use it (unreadable → read-only + "nothing was deleted" + export)
                  │ no
             tenantScreening:v1 present? ── no ─▶ empty store (nothing written until the first change)
                  │ yes
             migrateV1() ─▶ write lease:v2 ─▶ "Upgraded…" (rental addresses → properties + units, leases → tenancies)
                  │ fails
             read-only; v1 untouched; offer an export of the raw saved data
```

**Rule:** unreadable saved data is **never overwritten**. The app goes read-only and offers an export of the data as
stored (Settings > Your data). Other tabs pick up changes through the `storage` event. Tests: `tests/store.test.js`,
`tests/legacy-data.test.js` (data saved by older versions still loads).

## 🔑 Encrypted backup (`js/backup.js`)

```
data ──JSON──▶ UTF-8 ──AES-GCM-256(key, iv)──▶ ciphertext ──base64──▶ file
passphrase + salt ──PBKDF2-SHA256 × 600,000──▶ key (never stored)
file: {"format":"lease-backup","version":1,"createdAt",…,"kdf":{…},"cipher":{name,iv},"data":…}
```

Passphrase at least 8 characters. AES-GCM authenticates the data, so a wrong passphrase and an edited file fail the
same way with nothing decrypted. Needs WebCrypto, so the app must be opened from its web address, not as a saved
file. The backup includes the audit log. Home reminds the landlord when the last backup is old.

## ✍️ Consent first (`js/consent.js`, ADR-005 5f)

LEASE generates a **per-purpose consent form** for the applicant to sign: identity, credit check, references and
rental history, income, employment contact, public records. It covers retention, the right to withdraw and to see
one's information; no fee, no SIN. The landlord records consent received per purpose (date, and how: signed paper,
e-signature or email).

A document whose purpose has no recorded consent **is not read**: nothing from the file is kept. Screenings from
before purposes existed keep working: their old per-check consents map onto purposes.

## 📏 Same policy for every applicant (`js/policy.js`, ADR-005 5d)

A unit's screening policy (minimum credit score as a stated fact, references, required documents) is **fixed before
the first applicant** and append-only: `unit.policies[] = {version, lockedAt, criteria, requiredDocs}`. A screening
started from the unit snapshots the current version once; a change makes the next version, for new applicants only.
Policy events go to the audit log.

## ⛓️ Audit log (`js/audit.js`, ADR-006 6a)

Append-only and **hash-chained**: each entry's hash is SHA-256 of the previous hash and the event. It is
**tamper-evident, not tamper-proof**: the data is in the landlord's own browser, so the log shows that an entry was
changed, removed or reordered after it was sealed, but cannot stop someone rewriting everything.

- **Events:** consent recorded or withdrawn, policy fixed or versioned, document admitted (file hash and type),
  signals run (ruleset and rule ids), value corrected (field name only), decision recorded (that a reason exists,
  not its text), a stage marked Verified or Issue Found (stage and mark, never the reason), exports, retention receipts.
- **No personal data**, so it doubles as the 1-year minimal record.
- Callers append synchronously; hashing (WebCrypto, async) runs right after each save and before every export.
  Entries written before the chain existed are sealed once on load and never rewritten.
- Settings > Your data shows "Audit log: N events · chain verified ✓" (or where it breaks) and exports it as JSON.

## 🗑️ Retention (`js/retention.js`, ADR-005 5h)

Runs on app load (before anything is shown) and from Settings > Your data > Run retention now. Pure, with the clock
passed in (`tests/retention.test.js`).

| When | What happens |
|---|---|
| Applicant **not selected**, decision date + **90 days** | The screening (names, contact, document fields, notes, consents, reason text) is removed. A minimal record goes to `retainedRecords`: decision date, document types, signal ids fired/passed, policy version, whether a reason was recorded. |
| Decision date + **365 days** | The minimal record is removed (Human Rights Tribunal complaint window over). |
| Selected applicant (linked to a tenancy) or lease-only record | Never removed: it belongs to the tenancy. |
| No decision recorded | Never removed automatically; a reminder after 180 days. |

Every removal appends a receipt with counts to the audit log. Retention does not run when saved data could not be
read. Removed data also leaves the v1 copy and later backups. Document images are **never persisted** at all.

## 📑 Evidence file (`js/evidence.js`, ADR-006 6b and 6c)

One model behind the report screen, its PDF and its JSON export:

| Part | Content |
|---|---|
| Header | Unit, applicant, policy version, ruleset version (`ON-2026.12`), generated at |
| Disclaimer (fixed) | "Automated signals for review. Not a determination of authenticity." |
| Completeness | "n of m complete", what is missing, what to collect |
| Checks (screen and PDF) | Each check's status, source and date; for Issue Found, the landlord's own reason. The reason is not in the realtor summary |
| Signals | Fired signals with their evidence and a question each |
| Rules | One line: how many ran, fired, passed, abstained |
| Decision | The **landlord's own** decision and reason, labelled as theirs |
| Footer | Audit log head hash |

The realtor summary (`js/realtor.js`) is the short variant, with no outcome. **Points to clarify** (6c) gives the
applicant only the questions and missing items, in neutral words: no points, bands, rule ids or evidence text.

## 🌐 What leaves the browser

| Destination | What is sent | When |
|---|---|---|
| `api/employer-search.js` → Brave or Google search | The **employer name** only, never the applicant | Preliminary employment check, if configured |
| Wikidata, OpenStreetMap | Employer name | Fallback employer lookup |
| `api/pulse.js` | `{"event": "report_downloaded" \| "lease_downloaded" \| "notice_downloaded"}` and one optional answer | Unless switched off (Settings > Backup > Privacy) |
| Ontario Open Data | Nothing (downloads the public LTB catalogue) | LTB records check |
| cdnjs, jsDelivr, Google Fonts | Nothing (library and font downloads) | On load / first photo |
| The landlord's self-host | Documents, by the landlord's choice | Only when configured |
