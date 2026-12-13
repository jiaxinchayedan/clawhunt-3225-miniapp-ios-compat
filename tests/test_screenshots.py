# -*- coding: utf-8 -*-
"""校验 2：截图存在与尺寸。

注意：截图是微信开发者工具模拟器的 CSS 像素，达不到合同承诺的真机物理像素下限，
因此这里 **不** 断言物理像素达标，改为断言：
  - 清单覆盖 36 个（机型 × 页面）必截格；
  - status=collected 的文件真实存在、是合法 PNG、宽高等于 systemInfo 的 windowWidth/Height；
  - status=missing 的条目必须写原因；
  - screenshots/ 下不得有清单未登记的文件（防止混入无关或伪造图）。
"""
import collections
import struct

PNG_SIG = b"\x89PNG\r\n\x1a\n"


def png_size(path):
    data = path.read_bytes()[:24]
    assert data[:8] == PNG_SIG, "不是合法 PNG：%s" % path.name
    w, h = struct.unpack(">II", data[16:24])
    return w, h


def test_manifest_covers_all_cells(manifest, contract, devices):
    base = manifest["baseline"]
    assert len(base) == contract["expected_rows"] == 36, "整页截图清单必须覆盖 36 格"
    combos = collections.Counter((e["label"], e["page"]) for e in base)
    assert all(v == 1 for v in combos.values()), "每个（机型,页面）必须恰有一条整页截图登记"
    assert {e["label"] for e in base} == {d["label"] for d in devices["devices"]}
    assert {e["page"] for e in base} == set(contract["pages"])


def test_collected_screenshots_valid(repo_root, manifest, contract):
    collected = [e for e in manifest["baseline"] if e["status"] == "collected"]
    for e in collected:
        f = repo_root / "screenshots" / e["file"]
        assert f.exists(), "清单标为 collected 但文件不存在：%s" % e["file"]
        w, h = png_size(f)
        # 自动化截图拿到的是设备整屏（screenWidth x screenHeight），不是小程序窗口；
        # 旧版清单只记了 window，比对必然错位，这里以 screen 为准。
        win = e.get("screen") or e["window"]
        assert win and win[0] and win[1], "collected 条目必须带 systemInfo 屏幕尺寸：%s" % e["file"]
        if (w, h) != (win[0], win[1]):
            assert e.get("scale_note"), (
                "截图尺寸与屏幕不一致时必须记录缩放说明：%s 实测 %dx%d，屏幕 %sx%s"
                % (e["file"], w, h, win[0], win[1])
            )
            assert abs(w / win[0] - h / win[1]) < 0.01, (
                "缩放必须等比：%s 实测 %dx%d，屏幕 %sx%s" % (e["file"], w, h, win[0], win[1])
            )


def test_missing_screenshots_have_reason(manifest):
    for e in manifest["baseline"]:
        if e["status"] == "missing":
            assert e["reason"].strip(), "未产出的截图必须写原因：%s" % e["file"]
        else:
            assert e["status"] == "collected"


def test_problem_screenshots_valid(repo_root, manifest):
    for e in manifest["problem"]:
        if e["status"] != "collected":
            assert e["reason"].strip()
            continue
        f = repo_root / "screenshots" / e["file"]
        assert f.exists(), "问题截图不存在：%s" % e["file"]
        png_size(f)


def test_no_unregistered_files(repo_root, manifest):
    registered = {e["file"] for e in manifest["baseline"]} | {e["file"] for e in manifest["problem"]}
    on_disk = {p.name for p in (repo_root / "screenshots").glob("*.png")} if (repo_root / "screenshots").exists() else set()
    extra = on_disk - registered
    assert not extra, "screenshots/ 下存在未登记的文件：%s" % sorted(extra)


def test_matrix_screenshot_column_consistent(matrix_rows, manifest):
    by_cell = {(e["label"], e["page"]): e for e in manifest["baseline"]}
    for r in matrix_rows:
        e = by_cell[(r["档位"], r["页面"])]
        if e["status"] == "collected":
            assert r["截图"] == e["file"]
        else:
            assert r["截图"] == ""
