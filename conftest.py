# -*- coding: utf-8 -*-
"""pytest 公共夹具：读取配置、矩阵、问题清单、截图清单。"""
import csv
import json
import pathlib
import re

import pytest

ROOT = pathlib.Path(__file__).resolve().parent


def _json(rel):
    return json.loads((ROOT / rel).read_text(encoding="utf-8"))


@pytest.fixture(scope="session")
def repo_root():
    return ROOT


@pytest.fixture(scope="session")
def cfg():
    return _json("harness/config.json")


@pytest.fixture(scope="session")
def contract():
    return _json("matrix/contract.json")


@pytest.fixture(scope="session")
def devices():
    return _json("matrix/devices.json")


@pytest.fixture(scope="session")
def redact_words():
    return _json("matrix/redact_list.json")["words"]


@pytest.fixture(scope="session")
def matrix_rows(contract):
    path = ROOT / contract["matrix_csv"]
    assert path.exists(), "矩阵 CSV 不存在：%s（先跑 harness/generate.py）" % path
    with path.open(encoding="utf-8-sig", newline="") as f:
        return list(csv.DictReader(f))


@pytest.fixture(scope="session")
def manifest(contract):
    path = ROOT / contract["manifest"]
    assert path.exists(), "截图清单不存在：%s（先跑 harness/generate.py）" % path
    return _json(contract["manifest"])


ISSUE_HEAD = re.compile(r"^##\s+([A-Z]+-\d{3})\s+·\s+(.+?)\s+·\s+(.+?)\s+·\s+(.+?)\s*$")
FIELD = re.compile(r"^-\s*([^：:]+)[：:]\s*(.*)$")
STEP = re.compile(r"^\s{2,}(\d+)\.\s+(.*)$")


def parse_issues(text):
    """把 issues.md 解析成 [{id, fields:{...}, steps:[...]}]。"""
    issues = []
    cur = None
    in_steps = False
    for line in text.splitlines():
        m = ISSUE_HEAD.match(line)
        if m:
            cur = {"id": m.group(1), "device_name": m.group(2), "page": m.group(3),
                   "check": m.group(4), "fields": {}, "steps": []}
            issues.append(cur)
            in_steps = False
            continue
        if cur is None:
            continue
        s = STEP.match(line)
        if s and in_steps:
            cur["steps"].append(s.group(2).strip())
            continue
        f = FIELD.match(line)
        if f:
            key = f.group(1).strip()
            if key == "复现步骤":
                in_steps = True
                continue
            in_steps = False
            cur["fields"][key] = f.group(2).strip()
    return issues


@pytest.fixture(scope="session")
def issues(contract):
    path = ROOT / contract["issues_md"]
    assert path.exists(), "问题清单不存在：%s（先跑 harness/generate.py）" % path
    return parse_issues(path.read_text(encoding="utf-8"))


@pytest.fixture(scope="session")
def issues_text(contract):
    return (ROOT / contract["issues_md"]).read_text(encoding="utf-8")


@pytest.fixture(scope="session")
def matrix_text(contract):
    return (ROOT / contract["matrix_csv"]).read_text(encoding="utf-8-sig")
