"""Tests for tools/validate_content.py, run against temporary fixture content."""

import copy
import io
import json
import os
import sys
import tempfile
import unittest
from contextlib import redirect_stdout

REPO_ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, os.path.join(REPO_ROOT, "tools"))

import validate_content  # noqa: E402

SOURCE = "https://docs.aws.amazon.com/apigateway/latest/developerguide/api-gateway-method-request-validation.html"
EVIDENCE = "When the validation fails, API Gateway immediately fails the request, returns a 400 error response to the caller."


def own_source(entry):
    """Gives a duel card or multiple-answer option its own source page and quote."""
    entry.update(source_url=SOURCE, evidence=EVIDENCE)
    return entry


def option(oid, text, correct, **extra):
    opt = {"id": oid, "text": text, "correct": correct, "explanation": "Because " + text + "."}
    if not correct:
        opt["ref"] = text
    opt.update(extra)
    return opt


def base_concepts():
    return {
        "concepts": [
            {
                "id": "apigw-request-validation",
                "name": "API Gateway request validation",
                "tag": "weak",
                "domain": 2,
                "exam_task": "2.4",
                "exam_skill": "2.4.1",
                "stage": 1,
                "summary": "Reject malformed requests before they reach the backend.",
                "source_urls": [SOURCE],
            },
            {
                "id": "bedrock-runtime-apis",
                "name": "Bedrock runtime APIs",
                "tag": "core",
                "domain": 2,
                "exam_task": "2.4",
                "stage": 1,
                "summary": "InvokeModel versus Converse.",
                "source_urls": [SOURCE],
            },
        ]
    }


def base_case_study():
    return {
        "company": {"name": "Example Co", "premise": "A fictional company.", "role": "GenAI engineer"},
        "stages": [
            {
                "stage": 1,
                "title": "API front door",
                "intro": "Build the front door.",
                "beats": [
                    {
                        "id": "s1-b1",
                        "concepts": ["apigw-request-validation", "bedrock-runtime-apis"],
                        "text": "The first beat.",
                    }
                ],
            }
        ],
    }


def common(item_id, round_type, **fields):
    item = {
        "id": item_id,
        "concept": "apigw-request-validation",
        "round_type": round_type,
        "level": 1,
        "domain": 2,
        "stem": "Which option fits?",
        "source_url": SOURCE,
        "evidence": EVIDENCE,
        "verified_on": "2026-12-01",
    }
    item.update(fields)
    return item


def four_options():
    return [
        option("a", "Request validator", True),
        option("b", "AWS WAF", False, reason_tag="wrong-service"),
        option("c", "Lambda authorizer", False, reason_tag="wrong-service"),
        option("d", "Usage plan", False, reason_tag="misses-constraint"),
    ]


def base_items():
    return {
        "items": [
            common(
                "s1-gap-01",
                "architecture_gap",
                nodes=["Client", "?", "Lambda"],
                gap_index=1,
                options=[
                    option("a", "Amazon API Gateway", True),
                    option("b", "Amazon CloudFront", False),
                    option("c", "AWS AppSync", False),
                    option("d", "Elastic Load Balancing", False),
                ],
            ),
            common("s1-strike-01", "distractor_strike", options=four_options()),
            common(
                "s1-duel-01",
                "service_duel",
                duel={"left": "AWS Wavelength", "right": "AWS Global Accelerator"},
                cards=[
                    own_source({"text": "5G edge compute", "answer": "left", "explanation": "Wavelength sits in carrier networks."}),
                    own_source({"text": "Static anycast IPs", "answer": "right", "explanation": "Global Accelerator provides static IPs."}),
                    own_source({"text": "Data must stay in a metro area", "answer": "left", "explanation": "Wavelength runs in a given geography."}),
                ],
            ),
            common(
                "s1-pressure-01",
                "pressure",
                response="single",
                pool="session",
                options=[option(o["id"], o["text"], o["correct"]) for o in four_options()],
            ),
            common(
                "s1-pressure-02",
                "pressure",
                response="multiple",
                pool="mock",
                options=[
                    own_source(option("a", "Request validator", True)),
                    own_source(option("b", "Model schema", True)),
                    own_source(option("c", "AWS WAF", False)),
                    own_source(option("d", "Usage plan", False)),
                    own_source(option("e", "Lambda authorizer", False)),
                ],
            ),
        ]
    }


def base_exam():
    return {
        "name": "Fixture exam",
        "short_name": "Fixture",
        "code": "FIX-01",
        "domains": [
            {"id": 1, "name": "One", "weight": 0.31},
            {"id": 2, "name": "Two", "weight": 0.26},
            {"id": 3, "name": "Three", "weight": 0.2},
            {"id": 4, "name": "Four", "weight": 0.12},
            {"id": 5, "name": "Five", "weight": 0.11},
        ],
        "tasks": ["1.1", "2.4", "3.1", "4.1", "5.1"],
        "stages": [{"stage": n, "title": "Stage %d" % n} for n in range(1, 6)],
        "mock": {"questions": 40, "minutes": 96, "pass_overall_percent": 80, "pass_domain_percent": 70,
                 "ready_streak": 2, "pool_target": 80},
    }


class ContentFixture(object):
    """Writes exam settings, concepts, an optional case study and stage files into a temp directory."""

    def __init__(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.dir = self.tmp.name
        os.makedirs(os.path.join(self.dir, "items"))
        self.exam = base_exam()
        self.concepts = base_concepts()
        self.case_study = base_case_study()  # None writes no case-study.json
        self.stage_files = {1: base_items()}

    def write(self):
        with open(os.path.join(self.dir, "exam.json"), "w") as fh:
            json.dump(self.exam, fh)
        with open(os.path.join(self.dir, "concepts.json"), "w") as fh:
            json.dump(self.concepts, fh)
        if self.case_study is not None:
            with open(os.path.join(self.dir, "case-study.json"), "w") as fh:
                json.dump(self.case_study, fh)
        for stage, data in self.stage_files.items():
            with open(os.path.join(self.dir, "items", "stage-%d.json" % stage), "w") as fh:
                json.dump(data, fh)
        return self.dir

    def item(self, item_id):
        for data in self.stage_files.values():
            for item in data["items"]:
                if item["id"] == item_id:
                    return item
        raise KeyError(item_id)

    def cleanup(self):
        self.tmp.cleanup()


def run_cli(content_dir):
    buf = io.StringIO()
    with redirect_stdout(buf):
        code = validate_content.main(["--content-dir", content_dir])
    return code, buf.getvalue()


class ValidateContentTests(unittest.TestCase):
    def setUp(self):
        self.fx = ContentFixture()

    def tearDown(self):
        self.fx.cleanup()

    def assertErrorMentions(self, *needles):
        result = validate_content.validate(self.fx.write())
        joined = "\n".join(result.errors)
        self.assertTrue(result.errors, "expected schema errors, got none")
        for needle in needles:
            self.assertIn(needle, joined)
        code, _ = run_cli(self.fx.dir)
        self.assertNotEqual(code, 0)
        return result

    def test_valid_seed_items_for_each_round_type_pass(self):
        result = validate_content.validate(self.fx.write())
        self.assertEqual(result.errors, [])
        code, out = run_cli(self.fx.dir)
        self.assertEqual(code, 0, out)

    def test_missing_source_url_fails_with_item_id(self):
        del self.fx.item("s1-gap-01")["source_url"]
        self.assertErrorMentions("s1-gap-01", "source_url")

    def test_missing_evidence_fails_with_item_id(self):
        del self.fx.item("s1-strike-01")["evidence"]
        self.assertErrorMentions("s1-strike-01", "evidence")

    def test_missing_verified_on_fails_with_item_id(self):
        del self.fx.item("s1-duel-01")["verified_on"]
        self.assertErrorMentions("s1-duel-01", "verified_on")

    def test_blank_evidence_fails(self):
        self.fx.item("s1-pressure-01")["evidence"] = "   "
        self.assertErrorMentions("s1-pressure-01", "evidence")

    def test_malformed_verified_on_fails(self):
        self.fx.item("s1-pressure-01")["verified_on"] = "Dec 1"
        self.assertErrorMentions("s1-pressure-01", "verified_on")

    def test_distractor_strike_without_reason_tag_on_each_distractor_fails(self):
        del self.fx.item("s1-strike-01")["options"][2]["reason_tag"]
        self.assertErrorMentions("s1-strike-01", "reason_tag")

    def test_distractor_strike_with_unknown_reason_tag_fails(self):
        self.fx.item("s1-strike-01")["options"][1]["reason_tag"] = "because"
        self.assertErrorMentions("s1-strike-01", "reason_tag")

    def test_multiple_response_pressure_with_fewer_than_two_correct_fails(self):
        opts = self.fx.item("s1-pressure-02")["options"]
        opts[1]["correct"] = False
        opts[1]["ref"] = "Model schema"
        self.assertErrorMentions("s1-pressure-02", "at least 2 correct")

    def test_duel_card_without_its_own_evidence_fails_with_item_and_card(self):
        del self.fx.item("s1-duel-01")["cards"][1]["evidence"]
        self.assertErrorMentions("s1-duel-01 card #1", "evidence")

    def test_duel_card_with_a_non_https_source_fails(self):
        self.fx.item("s1-duel-01")["cards"][0]["source_url"] = "docs.aws.amazon.com/waf.html"
        self.assertErrorMentions("s1-duel-01 card #0", "source_url")

    def test_multiple_response_option_without_its_own_source_fails_with_item_and_option(self):
        del self.fx.item("s1-pressure-02")["options"][2]["source_url"]
        self.assertErrorMentions("s1-pressure-02 option c", "source_url")

    def test_single_response_and_strike_options_need_no_source_of_their_own(self):
        own_source(self.fx.item("s1-strike-01")["options"][0])
        result = validate_content.validate(self.fx.write())
        self.assertEqual(result.errors, [])

    def test_the_real_content_bank_passes(self):
        result = validate_content.validate(os.path.join(REPO_ROOT, "content", "aws"))
        self.assertEqual(result.errors, [])

    def test_every_track_in_the_real_registry_passes(self):
        with open(os.path.join(REPO_ROOT, "content", "tracks.json")) as fh:
            track_ids = [t["id"] for t in json.load(fh)["tracks"]]
        for track_id in track_ids:
            with self.subTest(track=track_id):
                result = validate_content.validate(validate_content.track_content_dir(track_id))
                self.assertEqual(result.errors, [])

    def test_domains_come_from_the_tracks_exam_settings(self):
        self.fx.exam["domains"] = [{"id": 1, "name": "One", "weight": 0.5}, {"id": 2, "name": "Two", "weight": 0.5}]
        result = validate_content.validate(self.fx.write())
        self.assertEqual(result.errors, [])
        self.fx.concepts["concepts"][1]["domain"] = 3
        self.assertErrorMentions("bedrock-runtime-apis", "domain")

    def test_a_track_without_a_case_study_passes(self):
        self.fx.case_study = None
        result = validate_content.validate(self.fx.write())
        self.assertEqual(result.errors, [])

    def test_exam_task_is_optional_only_when_the_track_lists_no_task_statements(self):
        del self.fx.concepts["concepts"][1]["exam_task"]
        self.assertErrorMentions("bedrock-runtime-apis", "exam_task")
        del self.fx.exam["tasks"]
        result = validate_content.validate(self.fx.write())
        self.assertEqual(result.errors, [])

    def test_missing_exam_settings_fail(self):
        self.fx.write()
        os.remove(os.path.join(self.fx.dir, "exam.json"))
        result = validate_content.validate(self.fx.dir)
        self.assertTrue(any("exam.json" in e for e in result.errors))

    def test_exam_weights_that_do_not_add_up_fail(self):
        self.fx.exam["domains"][0]["weight"] = 0.5
        self.assertErrorMentions("exam.json", "add up to 1")

    def test_track_option_finds_the_content_folder_in_the_registry(self):
        self.assertEqual(validate_content.track_content_dir("aws"), os.path.join(REPO_ROOT, "content", "aws"))
        with self.assertRaises(SystemExit):
            validate_content.track_content_dir("no-such-track")

    def test_pressure_item_without_valid_pool_fails(self):
        self.fx.item("s1-pressure-01")["pool"] = "practice"
        self.assertErrorMentions("s1-pressure-01", "pool")

    def test_duplicate_item_ids_across_stage_files_fail(self):
        dup = copy.deepcopy(self.fx.item("s1-gap-01"))
        dup["concept"] = "stage-two-concept"
        self.fx.concepts["concepts"].append(
            {
                "id": "stage-two-concept",
                "name": "Stage two concept",
                "tag": "core",
                "domain": 2,
                "exam_task": "2.4",
                "stage": 2,
                "summary": "A stage two concept.",
                "source_urls": [SOURCE],
            }
        )
        self.fx.case_study["stages"].append(
            {
                "stage": 2,
                "title": "Routing",
                "intro": "Next.",
                "beats": [{"id": "s2-b1", "concepts": ["stage-two-concept"], "text": "Beat."}],
            }
        )
        self.fx.stage_files[2] = {"items": [dup]}
        self.assertErrorMentions("s1-gap-01", "duplicate")

    def test_item_referencing_unknown_concept_fails(self):
        self.fx.item("s1-duel-01")["concept"] = "no-such-concept"
        self.assertErrorMentions("s1-duel-01", "no-such-concept")

    def test_distractor_without_ref_fails(self):
        del self.fx.item("s1-gap-01")["options"][1]["ref"]
        self.assertErrorMentions("s1-gap-01", "'ref'")

    def test_option_without_explanation_fails(self):
        del self.fx.item("s1-gap-01")["options"][0]["explanation"]
        self.assertErrorMentions("s1-gap-01", "explanation")

    def test_concept_without_stage_fails(self):
        del self.fx.concepts["concepts"][1]["stage"]
        self.assertErrorMentions("bedrock-runtime-apis", "stage")

    def test_concept_missing_from_case_study_fails(self):
        self.fx.case_study["stages"][0]["beats"][0]["concepts"] = ["apigw-request-validation"]
        self.assertErrorMentions("bedrock-runtime-apis", "case study")

    def test_concept_below_count_target_warns_but_passes(self):
        result = validate_content.validate(self.fx.write())
        self.assertEqual(result.errors, [])
        warnings = "\n".join(result.warnings)
        self.assertIn("apigw-request-validation", warnings)
        self.assertIn("bedrock-runtime-apis", warnings)
        code, out = run_cli(self.fx.dir)
        self.assertEqual(code, 0)
        self.assertIn("WARNING", out)

    def test_report_lists_per_concept_counts_and_pool_counts_per_domain(self):
        code, out = run_cli(self.fx.write())
        self.assertEqual(code, 0)
        # The mock-pool item is not counted toward session coverage.
        self.assertRegex(out, r"apigw-request-validation\s.*\b4/8\b")
        self.assertRegex(out, r"bedrock-runtime-apis\s.*\b0/5\b")
        self.assertRegex(out, r"Session-pool Pressure items.*\n(.*\n)*?\s*D2\b[^\n]*\b1\b")
        self.assertRegex(out, r"Mock-pool Pressure items.*\n(.*\n)*?\s*D2\b[^\n]*\b1/21\b")


if __name__ == "__main__":
    unittest.main()
