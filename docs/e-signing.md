# ✍️ E-signing the Standard Lease

Issue #31. Everyone signs the Ontario Standard Lease (Form 2229E) **on one device**: the landlord's phone or laptop,
passed around or used at a lease signing. There is no signing service and no server. The lease, the signatures and
the signed PDF stay in the browser, like the rest of LEASE.

> ⚠️ Information, not legal advice. The notes on Ontario law below explain the design. They are not a legal opinion.

## 🧭 The flow

```
lease page (renderAgreement) ─▶ "Sign on this device" ─▶ startSigning()
    parties = landlord, co-landlord, every tenant on the lease (applicant, co-applicants, typed-in names)   (section 17 order; every name must be filled in)
    terms fingerprint = SHA-256 of canonical JSON(landlord, tenant, rental, every agreement field except generatedAt)
    ui.esign = session      (in memory only: a half-signed lease is never saved)
each party ─▶ tick consent ─▶ draw on the pad, or type their name exactly as printed ─▶ signAs(key)
everyone signed ─▶ finishSigning()
    terms fingerprint unchanged? (no: "The lease changed after signing started")
    generateLease(..., session): the official form with signatures and local dates in section 17, and a second PDF (the
    attachment) with additional terms, the "Electronic signing record" and the signed form's SHA-256
    SHA-256 of both PDFs ─▶ IndexedDB 'signed-lease:<tenancy id>' ─▶ tenancy.signedLease ─▶ audit 'lease_signed'
    ─▶ both PDFs download, named [start date]-[address].pdf and [start date]-[address]-attachment.pdf
signed somewhere else ─▶ "Attach the signed PDF" ─▶ attachSignedLease(file): PDF only, ≤ 20 MB, kept the same way
```

The unit page shows **Signed lease** on the tenancy with a download button. The lease page then shows the signed
copy instead of the signing panel.

| File | What |
|---|---|
| `js/esign.js` | Pure rules (Node export guard): parties, terms fingerprint, consent and signature checks, status, record page lines, what the tenancy keeps, the audit event |
| `js/ui-esign.js` | Panel, signature pads (pointer events, added after render with no inline handlers), IndexedDB storage, downloads |
| `js/lease-form.js` | Fills the official PDF (`templates/`), places the signatures, builds the attachment with the record page |
| Tests | `tests/esign.test.js`, `tests/ux-esign.test.js`, `tests/e2e/esign.spec.js` (draw, type, finish, find it again on the unit page, under the production CSP) |

## 🔐 What is kept where

| Where | What |
|---|---|
| `tenancy.signedLease` (saved data) | `completedAt`, `sha256` of the signed form, `attachmentSha256`, `termsSha256`, `source` (`signed-here` / `attached`), `storeKey`, and per party: role, name, method (`drawn` / `typed`), `signedAt`. **No signature images.** |
| IndexedDB `tenantScreening` / `kv` → `signed-lease:<tenancy id>` | `{name, bytes, extra:{name, bytes}}`: the signed form and its attachment |
| Audit log | `{type:'lease_signed', ref:'tenancy:<id>', sha256, source, parties:<count>}`: no names (ADR-006) |
| The signed PDF | Signatures, names, local dates, and the record page: consent wording, each party's method and UTC time, the terms fingerprint |

⚠️ **Backups don't include the PDF yet.** The encrypted backup holds the saved data (so `signedLease` and its hash
travel), not IndexedDB. The screen tells the landlord to keep the downloaded copy, and the landlord must give the
tenant a copy within 21 days anyway. The hash lets anyone check that a copy is the one signed.

**Retention:** a signed lease belongs to a tenancy (the chosen applicant), so the 90-day rules for applicants who were
not chosen (ADR-005 5h) do not touch it.

## ⚖️ Ontario notes (why it is built this way)

- **Electronic Commerce Act, 2000**, s. 11: an electronic signature can meet a legal requirement for a signature.
  The Act defines an electronic signature as electronic information that a person creates or adopts in order to sign
  a document, and that is in, attached to or associated with the document. s. 3: nobody has to use or accept
  electronic documents without consent, so each party ticks a consent box and the wording is on the record page.
- s. 31 excludes wills, powers of attorney, negotiable instruments, and documents that create or transfer interests
  in land **and require registration** to be effective against third parties. An ordinary residential lease is not
  registered, so it is not on that list. ⚠️ Check this before saying more in the UI.
- The Act asks that the signature reliably identifies the person and is associated with the document. Here that means:
  - each party signs next to their printed name, in person
  - the record page gives the method and time
  - the terms fingerprint ties the signatures to the exact terms shown
  - the SHA-256 of the signed file pins the result
- Form 2229E: the landlord gives the tenant a copy of the signed lease within 21 days (shown on the panel).

## 🛣️ Not built (yet)

- **Remote signing** (send a link, each party signs on their own device, "viewed" tracking). Doing it needs a server
  that holds the lease and the tenants' names and emails until everyone has signed. That conflicts with "nothing
  leaves the device".
  - If it is wanted, the fit is an opt-in **self-hosted DocuSeal or Documenso** (both AGPL-3.0, Docker) next to the
    LEASE self-host, never a hosted service by default.
  - Until then, a lease signed in any tool can be attached.
- The signed PDF in the encrypted backup.
