#!/usr/bin/env python3
"""Validate one exam track's question bank under content/<track>/.

Checks the track's exam settings, its concept map, its optional case-study
script and every items/stage-N.json file against the schema described in
content/CONTENT-GUIDE.md. Domains, weights, stages, task statements and the
mock-pool target all come from the track's exam.json.

Exit status is 1 when any schema error is found. Coverage shortfalls (too few
items for a concept, or too few mock-pool Pressure items for a domain) are
printed as warnings and do not change the exit status, so content can land
one stage at a time.

Usage: python3 tools/validate_content.py [--track ID | --content-dir DIR]
"""

import argparse
import datetime
import glob
import json
import math
import os
import re
import sys

from tracks import find_track

REPO_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TAGS = ("weak", "core")
COUNT_TARGETS = {"weak": 8, "core": 5}
ROUND_TYPES = ("architecture_gap", "distractor_strike", "service_duel", "pressure")
ROUND_SHORT = {
    "architecture_gap": "gap",
    "distractor_strike": "strike",
    "service_duel": "duel",
    "pressure": "pressure",
}
REASON_TAGS = (
    "wrong-service",
    "misses-constraint",
    "extra-overhead",
    "wrong-scope",
    "insecure",
)
POOLS = ("session", "mock")
SKILL_RE = re.compile(r"^[1-5]\.[1-9]\.[1-9][0-9]?$")
DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
STAGE_FILE_RE = re.compile(r"^stage-([1-9][0-9]*)\.json$")


class Exam(object):
    """The rules exam.json sets for one track: domains, stages, task statements, mock pool."""

    def __init__(self, domains, stages, tasks, pool_target):
        self.domains = domains  # {id: (name, weight)}, in exam order
        self.stages = stages  # (1, 2, ...)
        self.tasks = tasks  # set of task statements like "2.4", or None when the track lists none
        self.pool_target = pool_target

    def mock_targets(self):
        """Mock-pool Pressure items needed per domain, by the exam's domain weights."""
        return {d: int(math.ceil(self.pool_target * w - 1e-9)) for d, (_, w) in self.domains.items()}


def check_exam(data, result):
    """Reads exam.json into an Exam, or returns None after reporting why it cannot."""
    if not isinstance(data, dict):
        result.error("exam.json: expected an object")
        return None
    domains = {}
    for d in data.get("domains") or []:
        if not isinstance(d, dict) or not _is_int(d.get("id")) or _blank(d.get("name")):
            result.error("exam.json: every domain needs an integer 'id' and a 'name'")
            return None
        weight = d.get("weight")
        if isinstance(weight, bool) or not isinstance(weight, (int, float)) or not 0 < weight <= 1:
            result.error("exam.json: domain %s needs a 'weight' between 0 and 1" % d["id"])
            return None
        domains[d["id"]] = (d["name"], weight)
    if not domains:
        result.error("exam.json: missing 'domains'")
        return None
    if abs(sum(w for _, w in domains.values()) - 1) > 1e-6:
        result.error("exam.json: domain weights must add up to 1")
    stage_nums = [st.get("stage") for st in data.get("stages") or [] if isinstance(st, dict) and not _blank(st.get("title"))]
    if not stage_nums or stage_nums != list(range(1, len(stage_nums) + 1)):
        result.error("exam.json: 'stages' must list stages 1, 2, ... in order, each with a 'title'")
        return None
    tasks = data.get("tasks")
    if tasks is not None:
        if not isinstance(tasks, list) or not all(isinstance(t, str) and re.match(r"^[1-9]\.[1-9]$", t) for t in tasks):
            result.error("exam.json: 'tasks' must be a list like [\"1.1\", \"2.4\"]")
            return None
        tasks = set(tasks)
    mock = data.get("mock") if isinstance(data.get("mock"), dict) else {}
    pool_target = mock.get("pool_target")
    if not _is_int(pool_target) or pool_target < 1:
        result.error("exam.json: mock needs a positive 'pool_target'")
        return None
    return Exam(domains, tuple(stage_nums), tasks, pool_target)


class Result(object):
    def __init__(self):
        self.errors = []
        self.warnings = []
        self.report = []

    def error(self, msg):
        self.errors.append(msg)

    def warn(self, msg):
        self.warnings.append(msg)


def _span(values):
    values = sorted(values)
    return "%d-%d" % (values[0], values[-1]) if len(values) > 1 else str(values[0])


def _blank(value):
    return not isinstance(value, str) or not value.strip()


def _is_int(value):
    return isinstance(value, int) and not isinstance(value, bool)


def _https(value):
    return isinstance(value, str) and value.startswith("https://") and len(value) > len("https://")


def _load_json(path, result):
    try:
        with open(path, encoding="utf-8") as fh:
            return json.load(fh)
    except FileNotFoundError:
        result.error("%s: file not found" % path)
    except ValueError as exc:
        result.error("%s: invalid JSON (%s)" % (path, exc))
    return None


# ---------------------------------------------------------------- concepts


def check_concepts(data, exam, result):
    concepts = {}
    if not isinstance(data, dict) or not isinstance(data.get("concepts"), list):
        result.error("concepts.json: expected an object with a 'concepts' list")
        return concepts
    for idx, c in enumerate(data["concepts"]):
        if not isinstance(c, dict) or _blank(c.get("id")):
            result.error("concepts.json: concept #%d has no id" % idx)
            continue
        cid = c["id"]
        where = "concept %s" % cid
        if cid in concepts:
            result.error("%s: duplicate concept id" % where)
            continue
        for field in ("name", "summary"):
            if _blank(c.get(field)):
                result.error("%s: missing or blank '%s'" % (where, field))
        if c.get("tag") not in TAGS:
            result.error("%s: 'tag' must be one of %s" % (where, ", ".join(TAGS)))
        if c.get("domain") not in exam.domains or not _is_int(c.get("domain")):
            result.error("%s: 'domain' must be one of the exam's domains %s" % (where, _span(exam.domains)))
        if c.get("stage") not in exam.stages or not _is_int(c.get("stage")):
            result.error("%s: missing 'stage' (an integer %s)" % (where, _span(exam.stages)))
        task = c.get("exam_task")
        if exam.tasks is not None:
            if task not in exam.tasks:
                result.error("%s: 'exam_task' must be one of the exam's task statements, like '2.4'" % where)
            elif _is_int(c.get("domain")) and task.split(".")[0] != str(c["domain"]):
                result.error("%s: exam_task %s is not in domain %s" % (where, task, c.get("domain")))
        skill = c.get("exam_skill")
        if c.get("tag") == "weak" and skill is None:
            result.error("%s: weak-spot concepts need 'exam_skill' (for example '2.4.1')" % where)
        if skill is not None:
            if not isinstance(skill, str) or not SKILL_RE.match(skill):
                result.error("%s: 'exam_skill' must look like '2.4.1'" % where)
            elif isinstance(task, str) and not skill.startswith(task + "."):
                result.error("%s: exam_skill %s is not under exam_task %s" % (where, skill, task))
        urls = c.get("source_urls")
        if not isinstance(urls, list) or not urls or not all(_https(u) for u in urls):
            result.error("%s: 'source_urls' must be a non-empty list of https URLs" % where)
        concepts[cid] = c
    return concepts


# -------------------------------------------------------------- case study


def check_case_study(data, concepts, exam, result):
    if not isinstance(data, dict):
        result.error("case-study.json: expected an object")
        return
    company = data.get("company")
    if not isinstance(company, dict):
        result.error("case-study.json: missing 'company'")
    else:
        for field in ("name", "premise", "role"):
            if _blank(company.get(field)):
                result.error("case-study.json: company is missing '%s'" % field)
    stages = data.get("stages")
    if not isinstance(stages, list):
        result.error("case-study.json: missing 'stages' list")
        return
    introduced = {}
    beat_ids = set()
    seen_stages = []
    for st in stages:
        num = st.get("stage") if isinstance(st, dict) else None
        if num not in exam.stages or not _is_int(num):
            result.error("case-study.json: every stage needs 'stage' (an integer %s)" % _span(exam.stages))
            continue
        if num in seen_stages:
            result.error("case-study.json: stage %d appears twice" % num)
        seen_stages.append(num)
        for field in ("title", "intro"):
            if _blank(st.get(field)):
                result.error("case-study.json: stage %d is missing '%s'" % (num, field))
        beats = st.get("beats")
        if not isinstance(beats, list):
            result.error("case-study.json: stage %d is missing 'beats'" % num)
            continue
        for beat in beats:
            bid = beat.get("id") if isinstance(beat, dict) else None
            if _blank(bid):
                result.error("case-study.json: a beat in stage %d has no id" % num)
                continue
            if bid in beat_ids:
                result.error("case-study.json: duplicate beat id %s" % bid)
            beat_ids.add(bid)
            if _blank(beat.get("text")):
                result.error("case-study.json: beat %s has no text" % bid)
            bconcepts = beat.get("concepts")
            if not isinstance(bconcepts, list) or not 1 <= len(bconcepts) <= 2:
                result.error("case-study.json: beat %s must introduce one or two concepts" % bid)
                continue
            for cid in bconcepts:
                if cid not in concepts:
                    result.error("case-study.json: beat %s references unknown concept %s" % (bid, cid))
                    continue
                if concepts[cid].get("stage") != num:
                    result.error(
                        "case-study.json: beat %s is in stage %d but concept %s is in stage %s"
                        % (bid, num, cid, concepts[cid].get("stage"))
                    )
                if cid in introduced:
                    result.error(
                        "case-study.json: concept %s is introduced by both %s and %s"
                        % (cid, introduced[cid], bid)
                    )
                introduced[cid] = bid
    if seen_stages != sorted(seen_stages):
        result.error("case-study.json: stages must be listed in order")
    for cid in concepts:
        if cid not in introduced:
            result.error("concept %s is not introduced by any case study beat" % cid)


# ------------------------------------------------------------------- items


def _check_own_source(entry, label, result):
    """A duel card or multiple-answer option cites its own page and quote."""
    if not _https(entry.get("source_url")):
        result.error("%s: missing 'source_url' (an https URL of the page its answer rests on)" % label)
    if _blank(entry.get("evidence")):
        result.error("%s: missing 'evidence' (a sentence quoted from that page)" % label)


def _check_options(item, where, result, reason_tags=False, own_sources=False):
    """Validate an option list; returns (n_options, n_correct) or None."""
    options = item.get("options")
    if not isinstance(options, list) or not options:
        result.error("%s: missing 'options' list" % where)
        return None
    ids = set()
    n_correct = 0
    for i, opt in enumerate(options):
        if not isinstance(opt, dict):
            result.error("%s: option #%d is not an object" % (where, i))
            continue
        oid = opt.get("id")
        label = "%s option %s" % (where, oid if not _blank(oid) else "#%d" % i)
        if _blank(oid):
            result.error("%s: missing 'id'" % label)
        elif oid in ids:
            result.error("%s: duplicate option id" % label)
        ids.add(oid)
        if _blank(opt.get("text")):
            result.error("%s: missing 'text'" % label)
        if _blank(opt.get("explanation")):
            result.error("%s: missing 'explanation' (every option needs one)" % label)
        if own_sources:
            _check_own_source(opt, label, result)
        if not isinstance(opt.get("correct"), bool):
            result.error("%s: 'correct' must be true or false" % label)
            continue
        if opt["correct"]:
            n_correct += 1
            continue
        if _blank(opt.get("ref")):
            result.error("%s: distractor needs 'ref' naming the real service, feature or setting" % label)
        if reason_tags and opt.get("reason_tag") not in REASON_TAGS:
            result.error(
                "%s: distractor needs 'reason_tag' (one of %s)" % (label, ", ".join(REASON_TAGS))
            )
    return len(options), n_correct


def _check_architecture_gap(item, where, result):
    nodes = item.get("nodes")
    if not isinstance(nodes, list) or len(nodes) < 2 or not all(isinstance(n, str) for n in nodes):
        result.error("%s: 'nodes' must be a list of at least two strings" % where)
    gap = item.get("gap_index")
    if not _is_int(gap) or not isinstance(nodes, list) or not 0 <= gap < len(nodes):
        result.error("%s: 'gap_index' must point at one of the nodes" % where)
    counts = _check_options(item, where, result)
    if counts:
        n, correct = counts
        if n < 3:
            result.error("%s: needs at least 3 options" % where)
        if correct != 1:
            result.error("%s: needs exactly 1 correct option, found %d" % (where, correct))


def _check_distractor_strike(item, where, result):
    counts = _check_options(item, where, result, reason_tags=True)
    if counts:
        n, correct = counts
        if correct != 1:
            result.error("%s: needs exactly 1 correct option, found %d" % (where, correct))
        if n - correct < 2:
            result.error("%s: needs at least 2 distractors to strike" % where)


def _check_service_duel(item, where, result):
    duel = item.get("duel")
    if not isinstance(duel, dict) or _blank(duel.get("left")) or _blank(duel.get("right")):
        result.error("%s: 'duel' needs 'left' and 'right' service names" % where)
    elif duel["left"].strip() == duel["right"].strip():
        result.error("%s: duel sides must differ" % where)
    cards = item.get("cards")
    if not isinstance(cards, list) or len(cards) < 3:
        result.error("%s: needs at least 3 scenario 'cards'" % where)
        return
    sides = set()
    for i, card in enumerate(cards):
        label = "%s card #%d" % (where, i)
        if not isinstance(card, dict):
            result.error("%s: not an object" % label)
            continue
        if _blank(card.get("text")):
            result.error("%s: missing 'text'" % label)
        if card.get("answer") not in ("left", "right"):
            result.error("%s: 'answer' must be 'left' or 'right'" % label)
        else:
            sides.add(card["answer"])
        if _blank(card.get("explanation")):
            result.error("%s: missing 'explanation'" % label)
        _check_own_source(card, label, result)
    if len(sides) < 2:
        result.error("%s: cards must include at least one for each side" % where)


def _check_pressure(item, where, result):
    if item.get("pool") not in POOLS:
        result.error("%s: 'pool' must be 'session' or 'mock'" % where)
    response = item.get("response")
    if response not in ("single", "multiple"):
        result.error("%s: 'response' must be 'single' or 'multiple'" % where)
        return
    counts = _check_options(item, where, result, own_sources=response == "multiple")
    if not counts:
        return
    n, correct = counts
    if response == "single":
        if n != 4:
            result.error("%s: single-response items need exactly 4 options" % where)
        if correct != 1:
            result.error("%s: single-response items need exactly 1 correct option" % where)
    else:
        if n < 5:
            result.error("%s: multiple-response items need at least 5 options" % where)
        if correct < 2:
            result.error("%s: multiple-response items need at least 2 correct options" % where)
        if correct >= n:
            result.error("%s: multiple-response items need at least 1 wrong option" % where)


ROUND_CHECKS = {
    "architecture_gap": _check_architecture_gap,
    "distractor_strike": _check_distractor_strike,
    "service_duel": _check_service_duel,
    "pressure": _check_pressure,
}


def _check_date(value):
    if not isinstance(value, str) or not DATE_RE.match(value):
        return False
    try:
        datetime.date.fromisoformat(value)
    except ValueError:
        return False
    return True


def check_item(item, file_stage, concepts, exam, seen_ids, result, fname):
    iid = item.get("id") if isinstance(item, dict) else None
    if _blank(iid):
        result.error("%s: an item has no id" % fname)
        return None
    where = "item %s" % iid
    if iid in seen_ids:
        result.error("%s: duplicate item id (also in %s)" % (where, seen_ids[iid]))
        return None
    seen_ids[iid] = fname

    cid = item.get("concept")
    concept = concepts.get(cid)
    if concept is None:
        result.error("%s: unknown concept %s" % (where, cid))
    elif concept.get("stage") != file_stage:
        result.error(
            "%s: concept %s is in stage %s, but the item is in %s"
            % (where, cid, concept.get("stage"), fname)
        )
    rtype = item.get("round_type")
    if rtype not in ROUND_TYPES:
        result.error("%s: 'round_type' must be one of %s" % (where, ", ".join(ROUND_TYPES)))
    level = item.get("level")
    if not _is_int(level) or level not in (1, 2, 3):
        result.error("%s: 'level' must be 1, 2 or 3" % where)
    domain = item.get("domain")
    if not _is_int(domain) or domain not in exam.domains:
        result.error("%s: 'domain' must be one of the exam's domains %s" % (where, _span(exam.domains)))
    elif concept is not None and concept.get("domain") != domain:
        result.error("%s: domain %d does not match concept %s (domain %s)" % (where, domain, cid, concept.get("domain")))
    if _blank(item.get("stem")):
        result.error("%s: missing 'stem'" % where)
    if not _https(item.get("source_url")):
        result.error("%s: missing 'source_url' (an https URL of the documentation page)" % where)
    if _blank(item.get("evidence")):
        result.error("%s: missing 'evidence' (a sentence quoted from the source page)" % where)
    if not _check_date(item.get("verified_on")):
        result.error("%s: missing or invalid 'verified_on' (YYYY-MM-DD)" % where)
    extra = item.get("extra_sources")
    if extra is not None:
        if not isinstance(extra, list) or not all(
            isinstance(s, dict) and _https(s.get("url")) and not _blank(s.get("evidence")) for s in extra
        ):
            result.error("%s: 'extra_sources' entries need an https 'url' and an 'evidence' quote" % where)
    if rtype in ROUND_CHECKS:
        ROUND_CHECKS[rtype](item, where, result)
    return item


def check_items(content_dir, concepts, exam, result):
    items = []
    seen_ids = {}
    paths = sorted(glob.glob(os.path.join(content_dir, "items", "*.json")))
    for path in paths:
        fname = "items/" + os.path.basename(path)
        match = STAGE_FILE_RE.match(os.path.basename(path))
        if not match or int(match.group(1)) not in exam.stages:
            result.error("%s: item files must be named stage-1.json to stage-%d.json" % (fname, exam.stages[-1]))
            continue
        stage = int(match.group(1))
        data = _load_json(path, result)
        if data is None:
            continue
        if not isinstance(data, dict) or not isinstance(data.get("items"), list):
            result.error("%s: expected an object with an 'items' list" % fname)
            continue
        for item in data["items"]:
            checked = check_item(item, stage, concepts, exam, seen_ids, result, fname)
            if checked is not None:
                items.append(checked)
    return items


# ---------------------------------------------------------------- coverage


def coverage(concepts, items, exam, result):
    per_concept = {cid: [] for cid in concepts}
    session_pool = {d: 0 for d in exam.domains}
    mock_pool = {d: 0 for d in exam.domains}
    for item in items:
        is_pressure = item.get("round_type") == "pressure"
        domain = item.get("domain")
        if is_pressure and item.get("pool") == "mock":
            if domain in mock_pool:
                mock_pool[domain] += 1
            continue  # mock-pool items are never served in sessions
        if is_pressure and domain in session_pool:
            session_pool[domain] += 1
        if item.get("concept") in per_concept:
            per_concept[item["concept"]].append(item)

    lines = result.report
    lines.append("Session items per concept (target: weak %d, core %d)" % (COUNT_TARGETS["weak"], COUNT_TARGETS["core"]))
    width = max([len(c) for c in concepts] + [10])
    # Stable sort keeps concepts.json order (introduction order) within a stage.
    ordered = sorted(concepts.values(), key=lambda c: c.get("stage") if _is_int(c.get("stage")) else 0)
    for c in ordered:
        cid = c["id"]
        target = COUNT_TARGETS.get(c.get("tag"), 0)
        got = per_concept[cid]
        types = " ".join(
            "%s %d" % (ROUND_SHORT[t], sum(1 for i in got if i.get("round_type") == t)) for t in ROUND_TYPES
        )
        levels = " ".join("L%d %d" % (lv, sum(1 for i in got if i.get("level") == lv)) for lv in (1, 2, 3))
        lines.append(
            "  %-*s  %-4s S%s D%s  %d/%d   %s   %s"
            % (width, cid, c.get("tag"), c.get("stage"), c.get("domain"), len(got), target, types, levels)
        )
        if len(got) < target:
            result.warn("concept %s has %d session items, target %d" % (cid, len(got), target))

    lines.append("")
    lines.append("Session-pool Pressure items per domain")
    for d in exam.domains:
        lines.append("  D%d  %d" % (d, session_pool[d]))

    targets = exam.mock_targets()
    lines.append("")
    lines.append("Mock-pool Pressure items per domain (target %d in total, by domain weight)" % exam.pool_target)
    for d in exam.domains:
        lines.append("  D%d  %d/%d" % (d, mock_pool[d], targets[d]))
        if mock_pool[d] < targets[d]:
            result.warn("mock pool has %d Pressure items for domain %d, target %d" % (mock_pool[d], d, targets[d]))
    total = sum(mock_pool.values())
    lines.append("  total  %d/%d" % (total, exam.pool_target))
    if total < exam.pool_target:
        result.warn("mock pool has %d Pressure items in total, target %d" % (total, exam.pool_target))


# -------------------------------------------------------------------- main


def validate(content_dir):
    result = Result()
    exam_data = _load_json(os.path.join(content_dir, "exam.json"), result)
    exam = check_exam(exam_data, result) if exam_data is not None else None
    if exam is None:
        return result
    concepts_data = _load_json(os.path.join(content_dir, "concepts.json"), result)
    concepts = check_concepts(concepts_data, exam, result) if concepts_data is not None else {}
    case_path = os.path.join(content_dir, "case-study.json")
    if os.path.exists(case_path):  # a story is optional; a track without one has no beats
        case_data = _load_json(case_path, result)
        if case_data is not None:
            check_case_study(case_data, concepts, exam, result)
    items = check_items(content_dir, concepts, exam, result)
    coverage(concepts, items, exam, result)
    result.report.insert(0, "%d concepts, %d items" % (len(concepts), len(items)))
    result.report.insert(1, "")
    return result


def track_content_dir(track_id):
    """The content folder content/tracks.json names for a track."""
    return os.path.join(REPO_ROOT, "content", find_track(track_id, REPO_ROOT)["content"])


def main(argv=None):
    parser = argparse.ArgumentParser(description="Validate one exam track's question bank.")
    parser.add_argument("--track", default="aws", help="track id from content/tracks.json (default: aws)")
    parser.add_argument("--content-dir", help="a track's content folder, instead of --track")
    args = parser.parse_args(argv)

    result = validate(args.content_dir or track_content_dir(args.track))
    for line in result.report:
        print(line)
    if result.warnings:
        print("")
        for msg in result.warnings:
            print("WARNING: " + msg)
    if result.errors:
        print("")
        for msg in result.errors:
            print("ERROR: " + msg)
        print("")
        print("%d error(s), %d warning(s)" % (len(result.errors), len(result.warnings)))
        return 1
    print("")
    print("OK: no schema errors, %d warning(s)" % len(result.warnings))
    return 0


if __name__ == "__main__":
    sys.exit(main())
