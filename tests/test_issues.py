# -*- coding: utf-8 -*-
"""校验 3：问题清单字段、证据齐备、与矩阵问题格互相覆盖、只用虚构数据。"""
import re

PHONE = re.compile(r"1[3-9]\d{9}")
EMAIL = re.compile(r"[\w.+-]+@([\w-]+\.[\w.-]+)")
TRACE = re.compile(r"设备\s+\S+.*·\s*\d{4}-\d{2}-\d{2}")

REQUIRED = ["机型", "设备", "系统版本", "微信版本", "页面", "检查项", "现象",
            "复现步骤来源", "期望", "实际", "严重度", "截图文件名", "设备留痕"]


def test_issue_fields(issues, contract):
    ids = [i["id"] for i in issues]
    assert len(ids) == len(set(ids)), "问题编号必须唯一"
    for i in issues:
        assert re.fullmatch(r"IOS-\d{3}", i["id"]), "编号必须形如 IOS-001：%s" % i["id"]
        for f in REQUIRED:
            assert i["fields"].get(f, "").strip(), "%s 缺字段「%s」" % (i["id"], f)
        assert i["fields"]["严重度"] in contract["severity_enum"] or \
            i["fields"]["严重度"].split("（")[0] in contract["severity_enum"], \
            "%s 严重度取值非法：%s" % (i["id"], i["fields"]["严重度"])
        assert TRACE.search(i["fields"]["设备留痕"]), "%s 设备留痕格式不对：%s" % (i["id"], i["fields"]["设备留痕"])
        assert i["fields"]["设备"] != "未采集", "%s 设备留痕不得为未采集" % i["id"]


def test_each_issue_has_evidence(issues, repo_root):
    for i in issues:
        assert len(i["steps"]) >= 3, "%s 复现步骤必须 >= 3 步，实际 %d" % (i["id"], len(i["steps"]))
        shot = i["fields"]["截图文件名"].strip("`").strip()
        assert shot, "%s 缺截图文件名" % i["id"]
        f = repo_root / "screenshots" / shot
        assert f.exists(), "%s 引用的截图不存在：%s" % (i["id"], shot)
        assert f.read_bytes()[:8] == b"\x89PNG\r\n\x1a\n", "%s 引用的截图不是合法 PNG" % i["id"]


def test_issues_cover_matrix_problem_cells(matrix_rows, issues):
    cells = set()
    for r in matrix_rows:
        for c in ("安全区", "键盘遮挡", "下拉刷新", "地图手势", "分享卡片"):
            if r[c] == "问题":
                cells.add((r["机型"], r["页面"], c))
    covered = {(re.sub(r"（档位\s*\S+）$", "", i["fields"]["机型"]).strip(),
                i["fields"]["页面"], i["fields"]["检查项"])
               for i in issues}
    missing = cells - covered
    assert not missing, "矩阵中的问题格未被问题清单覆盖：%s" % sorted(missing)
    assert len(issues) >= len(cells), "问题条数不得少于矩阵问题格数"
    for r in matrix_rows:
        if r["问题"] == "1":
            ids = r["问题编号"].split()
            assert ids, "问题格必须有问题编号"
            for iid in ids:
                assert any(i["id"] == iid for i in issues), "矩阵引用了不存在的问题编号：%s" % iid


def test_no_real_data(matrix_text, issues_text, redact_words):
    for w in redact_words:
        assert w not in matrix_text, "矩阵出现屏蔽词：%s" % w
        assert w not in issues_text, "问题清单出现屏蔽词：%s" % w
    for m in PHONE.finditer(matrix_text + issues_text):
        assert m.group(0)[:3] in ("138", "139"), "手机号必须是 138/139 测试号段：%s" % m.group(0)
    for m in EMAIL.finditer(matrix_text + issues_text):
        assert m.group(1) in ("example.com", "example.org"), "邮箱域名必须是 example.com/org：%s" % m.group(1)
