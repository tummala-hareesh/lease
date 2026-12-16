#!/usr/bin/env python3
"""Create the LEASE free-webinar sign-up form in Tally, as a draft.

Sign-ups are counted and kept by Tally, never by LEASE. After the form is submitted, Tally
redirects to the Calendly 30-minute webinar event.

Usage:
  python3 scripts/tally_webinar_form.py [--calendly https://calendly.com/<you>/<event>] [--dry-run]
  python3 scripts/tally_webinar_form.py --update <form id> --calendly https://calendly.com/<you>/<event>

The API key is read from TALLY_API_KEY, or else from ~/.config/tally/api_key.
Create one at https://tally.so/settings/api-keys. Standard library only.
"""
import argparse
import json
import os
import sys
import urllib.error
import urllib.request
import uuid

API = "https://api.tally.so/forms"
KEY_FILE = os.path.expanduser("~/.config/tally/api_key")

TITLE = "Free LEASE webinar: 30 minutes, live"
INTRO = (
    "<p>See LEASE in action: one screening from collected documents to a filled-in Standard Lease, "
    "the notices, and your questions.</p>"
    "<p>A free 30-minute webinar for Ontario landlords and leasing agents. "
    "After you sign up, you'll pick a time on Calendly.</p>"
)
ROLES = [
    "Landlord, 1–2 units",
    "Landlord, 3 or more units",
    "Leasing agent or property manager",
    "Something else",
]
CONSENT_WEBINAR = (
    "Email me about this webinar: the link, a reminder and the recording. "
    "I can unsubscribe at any time."
)
CONSENT_NEWS = "Also email me now and then when LEASE adds something new. I can unsubscribe at any time."
PRIVACY = (
    "<p>Your answers are used only to run the webinar and are never sold or shared. "
    "Information, not legal advice.</p>"
)


def _id():
    return str(uuid.uuid4())


def _block(type_, payload, group_type=None, group=None):
    u = _id()
    return {
        "uuid": u,
        "type": type_,
        "groupUuid": group or u,
        "groupType": group_type or type_,
        "payload": payload,
    }


def _question(html):
    return _block("TITLE", {"html": html}, group_type="QUESTION")


def _choices(type_, group_type, texts, required):
    group = _id()
    n = len(texts)
    return [
        _block(
            type_,
            {"index": i, "isFirst": i == 0, "isLast": i == n - 1, "text": t, "isRequired": required},
            group_type=group_type,
            group=group,
        )
        for i, t in enumerate(texts)
    ]


def _check_calendly(url):
    if url is not None and not url.startswith("https://calendly.com/"):
        raise ValueError("--calendly must be an https://calendly.com/... event link")


def build_form(calendly_url):
    _check_calendly(calendly_url)
    blocks = [
        _block("FORM_TITLE", {"title": TITLE, "button": {"label": "Sign up and pick a time"}}),
        _block("TEXT", {"html": INTRO}),
        _question("First name"),
        _block("INPUT_TEXT", {"isRequired": True, "placeholder": "Sam"}),
        _question("Email"),
        _block("INPUT_EMAIL", {"isRequired": True, "placeholder": "you@example.com"}),
        _question("Which describes you best?"),
        *_choices("MULTIPLE_CHOICE_OPTION", "MULTIPLE_CHOICE", ROLES, required=True),
        _question("Anything you'd like us to cover? (optional)"),
        _block("TEXTAREA", {"isRequired": False, "placeholder": "e.g. N4 notices, checking pay stubs"}),
        *_choices("CHECKBOX", "CHECKBOXES", [CONSENT_WEBINAR], required=True),
        *_choices("CHECKBOX", "CHECKBOXES", [CONSENT_NEWS], required=False),
        _block("TEXT", {"html": PRIVACY}),
    ]
    settings = {"redirectOnCompletion": {"html": calendly_url}} if calendly_url else {}
    return {"status": "DRAFT", "settings": settings, "blocks": blocks}


def make_request(form, key):
    return urllib.request.Request(
        API,
        data=json.dumps(form).encode(),
        method="POST",
        headers={"Authorization": f"Bearer {key}", "Content-Type": "application/json"},
    )


def make_update_request(form_id, calendly_url, key):
    """PATCH only the redirect, so questions edited in Tally's editor are left alone."""
    if not calendly_url:
        raise ValueError("--update needs --calendly")
    _check_calendly(calendly_url)
    body = {"settings": {"redirectOnCompletion": {"html": calendly_url}}}
    return urllib.request.Request(
        f"{API}/{form_id}",
        data=json.dumps(body).encode(),
        method="PATCH",
        headers={"Authorization": f"Bearer {key}", "Content-Type": "application/json"},
    )


def read_key(env=os.environ, path=KEY_FILE):
    k = env.get("TALLY_API_KEY")
    if not k and os.path.exists(path):
        with open(path) as fh:
            k = fh.read()
    return k.strip() if k else None


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--calendly", help="Calendly 30-minute webinar event link (can be set later in Tally)")
    p.add_argument("--update", metavar="FORM_ID", help="set the Calendly redirect on an existing form")
    p.add_argument("--dry-run", action="store_true", help="print the request body, send nothing")
    a = p.parse_args(argv)
    if a.update:
        key = read_key()
        if not key:
            print(f"No API key: set TALLY_API_KEY or save it to {KEY_FILE}", file=sys.stderr)
            return 1
        try:
            with urllib.request.urlopen(make_update_request(a.update, a.calendly, key)) as r:
                out = json.load(r)
        except urllib.error.HTTPError as e:
            print(f"Tally said {e.code}: {e.read().decode(errors='replace')}", file=sys.stderr)
            return 1
        print(f"Updated {out.get('id')}: redirect -> {a.calendly}")
        return 0
    form = build_form(a.calendly)
    if a.dry_run:
        print(json.dumps(form, indent=2, ensure_ascii=False))
        return 0
    key = read_key()
    if not key:
        print(f"No API key: set TALLY_API_KEY or save it to {KEY_FILE}", file=sys.stderr)
        return 1
    try:
        with urllib.request.urlopen(make_request(form, key)) as r:
            out = json.load(r)
    except urllib.error.HTTPError as e:
        print(f"Tally said {e.code}: {e.read().decode(errors='replace')}", file=sys.stderr)
        return 1
    fid = out.get("id")
    print(f"Created draft form {fid} ({out.get('name')})")
    print(f"Edit and publish:  https://tally.so/forms/{fid}/edit")
    print(f"Landing page link: https://tally.so/r/{fid}")
    if not a.calendly:
        print("No Calendly redirect yet: set it in Tally (Settings > Redirect on completion).")
    return 0


if __name__ == "__main__":
    sys.exit(main())
