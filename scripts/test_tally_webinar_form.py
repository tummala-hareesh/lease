"""Tests for the webinar sign-up form builder. Run: python3 -m unittest discover -s scripts"""
import json
import unittest
import uuid

import tally_webinar_form as f

CAL = "https://calendly.com/someone/lease-webinar"


def blocks():
    return f.build_form(CAL)["blocks"]


def labels(bs):
    return " ".join(json.dumps(b["payload"]) for b in bs)


class FormShape(unittest.TestCase):
    def test_every_block_has_the_fields_tally_requires(self):
        for b in blocks():
            for k in ("uuid", "type", "groupUuid", "groupType", "payload"):
                self.assertIn(k, b, b)
            uuid.UUID(b["uuid"])
            uuid.UUID(b["groupUuid"])

    def test_uuids_are_unique(self):
        ids = [b["uuid"] for b in blocks()]
        self.assertEqual(len(ids), len(set(ids)))

    def test_starts_with_the_form_title(self):
        first = blocks()[0]
        self.assertEqual(first["type"], "FORM_TITLE")
        self.assertIn("webinar", first["payload"]["title"].lower())

    def test_created_as_a_draft_that_redirects_to_calendly(self):
        form = f.build_form(CAL)
        self.assertEqual(form["status"], "DRAFT")
        self.assertIn(CAL, form["settings"]["redirectOnCompletion"]["html"])

    def test_without_calendly_there_is_no_redirect_yet(self):
        form = f.build_form(None)
        self.assertNotIn("redirectOnCompletion", form.get("settings", {}))
        self.assertEqual(form["status"], "DRAFT")

    def test_calendly_link_must_be_https_calendly(self):
        for bad in ("http://calendly.com/x", "https://evil.example/x"):
            with self.assertRaises(ValueError):
                f.build_form(bad)


class Questions(unittest.TestCase):
    def test_asks_name_and_email_both_required(self):
        bs = blocks()
        name = [b for b in bs if b["type"] == "INPUT_TEXT"]
        email = [b for b in bs if b["type"] == "INPUT_EMAIL"]
        self.assertEqual(len(name), 1)
        self.assertEqual(len(email), 1)
        self.assertTrue(name[0]["payload"]["isRequired"])
        self.assertTrue(email[0]["payload"]["isRequired"])

    def test_role_is_one_required_choice(self):
        opts = [b for b in blocks() if b["type"] == "MULTIPLE_CHOICE_OPTION"]
        self.assertGreaterEqual(len(opts), 3)
        self.assertEqual(len({o["groupUuid"] for o in opts}), 1, "one question")
        self.assertTrue(all(o["payload"]["isRequired"] for o in opts))
        self.assertTrue(opts[0]["payload"]["isFirst"])
        self.assertTrue(opts[-1]["payload"]["isLast"])
        self.assertEqual([o["payload"]["index"] for o in opts], list(range(len(opts))))
        self.assertIn("Leasing agent", labels(opts))

    def test_consent_boxes_are_separate_and_only_the_webinar_one_is_required(self):
        # CASL: express consent, unticked, and news emails are a separate opt-in.
        boxes = [b for b in blocks() if b["type"] == "CHECKBOX"]
        self.assertEqual(len(boxes), 2)
        self.assertNotEqual(boxes[0]["groupUuid"], boxes[1]["groupUuid"])
        webinar, news = boxes
        self.assertTrue(webinar["payload"]["isRequired"])
        self.assertFalse(news["payload"]["isRequired"])
        self.assertIn("unsubscribe", labels(boxes).lower())
        for b in boxes:
            self.assertNotIn("defaultAnswer", b["payload"])

    def test_every_question_has_a_title_block_before_it(self):
        bs = blocks()
        for i, b in enumerate(bs):
            if b["type"] in ("INPUT_TEXT", "INPUT_EMAIL", "TEXTAREA"):
                self.assertEqual(bs[i - 1]["type"], "TITLE", b)

    def test_copy_follows_lease_rules(self):
        text = labels(blocks()).lower()
        self.assertIn("calendly", text)
        self.assertIn("30-minute", text)
        self.assertNotIn("criteria", text)


class Send(unittest.TestCase):
    def test_request_uses_bearer_key_and_json(self):
        req = f.make_request(f.build_form(CAL), "tly-test")
        self.assertEqual(req.full_url, "https://api.tally.so/forms")
        self.assertEqual(req.get_method(), "POST")
        self.assertEqual(req.get_header("Authorization"), "Bearer tly-test")
        self.assertEqual(req.get_header("Content-type"), "application/json")
        self.assertEqual(json.loads(req.data)["status"], "DRAFT")

    def test_update_sends_only_the_redirect_setting(self):
        req = f.make_update_request("Kpol6V", CAL, "tly-test")
        self.assertEqual(req.full_url, "https://api.tally.so/forms/Kpol6V")
        self.assertEqual(req.get_method(), "PATCH")
        self.assertEqual(json.loads(req.data), {"settings": {"redirectOnCompletion": {"html": CAL}}})

    def test_update_checks_the_calendly_link(self):
        with self.assertRaises(ValueError):
            f.make_update_request("Kpol6V", "https://evil.example/x", "k")

    def test_key_comes_from_env_then_file(self):
        self.assertEqual(f.read_key({"TALLY_API_KEY": " tly-a \n"}, "/nonexistent"), "tly-a")
        self.assertIsNone(f.read_key({}, "/nonexistent"))


if __name__ == "__main__":
    unittest.main()
