# Templates

`ontario-standard-lease-2229e.pdf`: the official Ontario Standard Form of Lease (2229E, 2020/12), unmodified, from
[forms.mgcs.gov.on.ca](https://forms.mgcs.gov.on.ca/dataset/edff7620-980b-455f-9666-643196d8312f/resource/05677ea2-3173-4c0e-9a14-7a06cbcb41b9/download/2229e_standard-lease_static.pdf)
(static version, downloaded 2026-12-18). `js/lease-form.js` fills a copy of it in the browser.

SHA-256 `bb5df10cd31bd614329a3f4c18b1129191a7f7e85ec0390f529f4bbb4cf74f90`, checked by `tests/lease-form.test.js`.
To move to a newer form: replace the file, update the hash, and run `make test` and `make e2e`. Filling stops with an
error if a field LEASE uses is no longer in the form, so nothing is dropped silently.
