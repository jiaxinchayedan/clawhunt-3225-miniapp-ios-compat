# -*- coding: utf-8 -*-
"""校验 1：矩阵完整性（行数、机型、页面集合、检查项、n/a 原因、设备与微信版本留痕）。"""
import collections


def test_matrix_shape(matrix_rows, contract, devices):
    assert len(matrix_rows) == contract["expected_rows"] == 36, "矩阵必须是 36 行 = 3 机型 × 12 页面"
    labels = {r["档位"] for r in matrix_rows}
    assert labels == {d["label"] for d in devices["devices"]}, "档位集合必须等于 devices.json 的 3 个机型"
    assert len(labels) == contract["expected_devices"] == 3
    pages = {r["页面"] for r in matrix_rows}
    assert pages == set(contract["pages"]), "页面集合必须逐字等于工单列出的 12 个中文页名"
    assert len(pages) == 12
    combos = collections.Counter((r["档位"], r["页面"]) for r in matrix_rows)
    dup = [k for k, v in combos.items() if v != 1]
    assert not dup, "机型×页面组合必须各出现恰 1 次，重复：%s" % dup


def test_check_items(matrix_rows, contract):
    names = [c["name"] for c in contract["checks"]]
    for n in names:
        assert n in matrix_rows[0], "矩阵缺检查项列：%s" % n
    assert "安全区" in names and "键盘遮挡" in names, "安全区与键盘遮挡必须有专门检查项"
    for n in names:
        vals = [r[n] for r in matrix_rows]
        assert len(vals) == 36, "%s 列必须有 36 条记录" % n
        assert all(v.strip() for v in vals), "%s 列不允许空值" % n
        bad = [v for v in vals if v not in contract["result_enum"]]
        assert not bad, "%s 列出现非法取值：%s" % (n, set(bad))
    # n/a 必须有原因
    for r in matrix_rows:
        for n in names:
            if r[n] == "n/a":
                assert r["notes"].strip(), "n/a 必须写原因：%s / %s / %s" % (r["档位"], r["页面"], n)
                assert n in r["notes"], "notes 必须点名该检查项的原因：%s / %s" % (r["页面"], n)
    # 键盘遮挡对 input_pages 100% 覆盖
    for r in matrix_rows:
        if r["页面"] in contract["input_pages"]:
            assert r["键盘遮挡"].strip(), "input_pages 的键盘遮挡列不得为空：%s" % r["页面"]


def test_device_trace_recorded(matrix_rows):
    for r in matrix_rows:
        src = r["数据来源"]
        assert (src in ("automator 实测（微信开发者工具模拟器）", "未采集")
                or src.startswith("automator 实测（微信开发者工具模拟器）；部分检查项为 mock/模拟验证")), \
            "数据来源取值非法：%s" % src
        if r["数据来源"].startswith("automator"):
            assert r["设备"] not in ("", "未采集"), "实测行必须写 systemInfo.model：%s" % r["页面"]
            assert r["微信版本"] not in ("", "未采集"), "实测行必须写微信版本：%s" % r["页面"]
            assert r["iOS版本"] not in ("", "未采集"), "实测行必须写系统版本：%s" % r["页面"]
        else:
            assert "未采集" in r["设备"]


def test_verdict_and_issue_columns(matrix_rows, contract):
    for r in matrix_rows:
        assert r["结论"] in contract["verdict_enum"], "结论取值非法：%s" % r["结论"]
        assert r["问题"] in ("0", "1")
        if r["问题"] == "1":
            assert r["问题编号"].strip(), "问题格必须有问题编号"
            assert r["结论"] == "有问题"
        else:
            assert not r["问题编号"].strip()
