#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""把 raw/collect-*.json 汇总成：兼容矩阵（CSV + Markdown）、问题清单、截图清单、机型实测信息。

设计原则（诚实优先）：
  - 未采集的机型/页面/检查项一律写 n/a 并附原因，绝不补「通过」。
  - 截图只登记真实存在的文件；缺失的写 status=missing + 原因。
  - 问题清单只由矩阵中 result=问题 的格生成。
"""
import csv
import datetime
import json
import pathlib
import re

ROOT = pathlib.Path(__file__).resolve().parents[1]
CFG = json.loads((ROOT / "harness" / "config.json").read_text(encoding="utf-8"))
CONTRACT = json.loads((ROOT / "matrix" / "contract.json").read_text(encoding="utf-8"))
DEVICES_PATH = ROOT / "matrix" / "devices.json"
DEVICES = json.loads(DEVICES_PATH.read_text(encoding="utf-8"))

RESULT_ENUM = CONTRACT["result_enum"]
SEVERITY_ENUM = CONTRACT["severity_enum"]
CHECKS = CFG["checks"]
CHECK_NAME = {c["key"]: c["name"] for c in CHECKS}
PAGES = CFG["pages"]

REASON_DEVICE = ("未采集：miniprogram-automator 没有切换机型的 API，需在微信开发者工具顶部机型下拉框"
                 "手动切换到该机型后重跑 node harness/collect.js --device-label {label}")
REASON_PAGE = "未采集：该页导航或 runChecks() 失败，详见 raw/collect-{label}.json"
REASON_CHECK = "未采集：页面 runChecks() 未返回该检查项"
REASON_RAW = "未采集：raw/collect-{label}.json 不存在（该机型尚未运行 harness）"

TEMPLATE_STEPS = [
    "在微信开发者工具顶部机型下拉框选择目标机型，重新连接自动化端口后进入「{page}」",
    "按检查项「{check}」执行对应操作（见现象栏）",
    "观察并记录实际表现，与期望对比",
]


def now():
    return datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S")


def today():
    return datetime.datetime.now().strftime("%Y-%m-%d")


def load_raw(label):
    p = ROOT / CFG["raw_dir"] / ("collect-%s.json" % label)
    if not p.exists():
        return None
    try:
        return json.loads(p.read_text(encoding="utf-8"))
    except Exception:
        return None


def load_mock(label):
    """mock 补充采集（harness/mock_pass.js 产出）；没有就返回 None。"""
    p = ROOT / CFG["raw_dir"] / ("mock-%s.json" % label)
    if not p.exists():
        return None
    try:
        return json.loads(p.read_text(encoding="utf-8"))
    except Exception:
        return None


def sanitize(text):
    """mock 详情里可能带临时文件路径（含长数字串），会被「不得出现真实数据」校验误判为手机号，这里省略长数字串。"""
    return re.sub(r"\d{8,}", "<数字已省略>", text or "")


RESULT_MAP = CFG.get("result_map", {})


def norm_result(cell):
    """返回 (result, reason)。页面原值按 config.result_map 归一（如 pass/fail/na → 通过/问题/n/a）；
    非法值降级为 n/a 并写明原因。"""
    if not isinstance(cell, dict):
        return "n/a", REASON_CHECK
    raw = cell.get("result")
    r = RESULT_MAP.get(raw, raw)
    if r in RESULT_ENUM:
        if r == "n/a" and not (cell.get("detail") or "").strip():
            return "n/a", "页面返回 n/a 但未给出原因（按契约必须写原因）"
        return r, (cell.get("detail") or "").strip()
    return "n/a", "页面返回了非法结果值：%r（允许：%s）" % (raw, "/".join(RESULT_ENUM))


def platform_mismatch(raw):
    """当前模拟器机型与本单平台不符时返回原因（不得把 iPhone 机型写进安卓矩阵）。"""
    si = (raw or {}).get("systemInfo") or {}
    model = (si.get("model") or "").strip()
    if not model:
        return ("未采集：本次运行未取到 mp.systemInfo()（自动化通道超时或采集中断），"
                "无法确认机型与窗口尺寸，需重跑 collect.js")
    low = model.lower()
    is_ios = ("iphone" in low) or ("ipad" in low)
    if CFG["platform"] == "android" and is_ios:
        return ("未采集：当前模拟器机型为 %s（非安卓机型），"
                "需在微信开发者工具顶部机型下拉框切换到安卓机型后重跑 collect.js" % model)
    if CFG["platform"] == "ios" and not is_ios:
        return ("未采集：当前模拟器机型为 %s（非 iOS 机型），"
                "需在微信开发者工具顶部机型下拉框切换到 iOS 机型后重跑 collect.js" % model)
    return None


def device_fields(dev, raw):
    m = (raw or {}).get("systemInfo") or {}
    if CFG["platform"] == "ios":
        return {
            "机型": dev["name"],
            "档位": dev["label"],
            "设备": m.get("model") or "未采集",
            "iOS版本": m.get("system") or "未采集",
            "微信版本": m.get("version") or "未采集",
        }
    return {
        "机型": dev["name"],
        "档位": dev["label"],
        "设备": m.get("model") or "未采集",
        "vendor": dev.get("vendor", ""),
        "ROM": "未采集（开发者工具模拟器不返回 ROM 信息）" if m else "未采集",
        "安卓版本": m.get("system") or "未采集",
        "微信版本": m.get("version") or "未采集",
    }


def build():
    rows = []
    issues = []
    manifest_baseline = []
    manifest_problem = []
    seq = 0

    for dev in DEVICES["devices"]:
        label = dev["label"]
        raw = load_raw(label)
        mock = load_mock(label)
        mock_pages = (mock or {}).get("pages", {}) or {}
        mismatch = platform_mismatch(raw)
        if mismatch:
            record_note = mismatch
            raw_pages = {}
        else:
            record_note = None
            raw_pages = {e["page"]: e for e in (raw or {}).get("pages", [])}
        si = (raw or {}).get("systemInfo") or {}

        for p in PAGES:
            entry = raw_pages.get(p["name"])
            # 优先用该页自己的 systemInfo（tabBar 页与非 tabBar 页 windowHeight 不同）
            psi = (entry or {}).get("systemInfo") or si
            window = [psi.get("windowWidth"), psi.get("windowHeight")]
            screen = [psi.get("screenWidth"), psi.get("screenHeight")]
            fields = device_fields(dev, raw)
            row = dict(fields)
            row["页面"] = p["name"]
            if record_note:
                row["数据来源"] = "未采集"
                for k in ("设备", "iOS版本", "安卓版本", "微信版本"):
                    if k in row:
                        row[k] = "未采集"
            else:
                row["数据来源"] = ("automator 实测（微信开发者工具模拟器）"
                                   if (entry and entry.get("checks")) else "未采集")

            cells = {}
            notes = []
            problem_cells = []
            mock_used = False

            if record_note:
                base_reason = record_note
                for c in CHECKS:
                    cells[c["key"]] = "n/a"
                    notes.append("%s：%s" % (c["name"], base_reason))
            elif raw is None:
                base_reason = REASON_RAW.format(label=label)
                for c in CHECKS:
                    cells[c["key"]] = "n/a"
                    notes.append("%s：%s" % (c["name"], base_reason))
            elif not entry or not entry.get("checks"):
                base_reason = REASON_PAGE.format(label=label)
                for c in CHECKS:
                    cells[c["key"]] = "n/a"
                    notes.append("%s：%s" % (c["name"], base_reason))
            else:
                checks = entry.get("checks") or {}
                for c in CHECKS:
                    src_key = c.get("source_key")
                    cell = checks.get(src_key) if src_key else None
                    used_mock = False
                    if cell is None and src_key:
                        mcell = (mock_pages.get(p.get("slug")) or {}).get(src_key)
                        if mcell is not None:
                            cell = mcell
                            used_mock = True
                    if cell is None:
                        cells[c["key"]] = "n/a"
                        if src_key:
                            notes.append("%s：%s（source_key=%s）" % (c["name"], REASON_CHECK, src_key))
                        else:
                            notes.append("%s：%s" % (c["name"], c.get("not_implemented_reason") or REASON_CHECK))
                        continue
                    result, reason = norm_result(cell)
                    if result == "n/a" and not used_mock and src_key:
                        mcell = (mock_pages.get(p.get("slug")) or {}).get(src_key)
                        if mcell is not None:
                            mresult, mreason = norm_result(mcell)
                            if mresult != "n/a":
                                cell = mcell
                                result, reason = mresult, mreason
                                used_mock = True
                    cells[c["key"]] = result
                    if c.get("substitution_note"):
                        notes.append("%s：%s" % (c["name"], c["substitution_note"]))
                    if used_mock:
                        mock_used = True
                        notes.append("%s：【mock/模拟验证，非实测】%s" % (c["name"], sanitize(reason)))
                        if result == "问题":
                            problem_cells.append((c["key"], cell, "【mock/模拟验证】" + sanitize(reason)))
                    elif result == "n/a":
                        notes.append("%s：%s" % (c["name"], reason))
                    elif result == "问题":
                        problem_cells.append((c["key"], cell, reason))
                    elif reason:
                        notes.append("%s：%s" % (c["name"], reason))

            if mock_used:
                row["数据来源"] = (row.get("数据来源") or "") + "；部分检查项为 mock/模拟验证（见 notes）"
            variants = (mock_pages.get(p.get("slug")) or {}).get("subscribe_variants")
            if variants:
                notes.append("订阅消息三分支（mock）：" + "；".join("%s=%s" % (k, norm_result(v)[0]) for k, v in variants.items()))
            if psi.get("windowWidth") and not record_note:
                notes.append("实测窗口 %sx%s CSS px，pixelRatio=%s（截图即 CSS 像素，非真机物理像素）"
                             % (psi.get("windowWidth"), psi.get("windowHeight"), psi.get("pixelRatio")))

            row.update({c["name"]: cells[c["key"]] for c in CHECKS})

            shot = None
            if entry and entry.get("baseline_screenshot") and not record_note:
                f = ROOT / CFG["screenshot_dir"] / entry["baseline_screenshot"]
                if f.exists():
                    shot = entry["baseline_screenshot"]
                    bw = (entry.get("baseline_size") or {}).get("width")
                    bh = (entry.get("baseline_size") or {}).get("height")
                    scale_info = {}
                    if screen and screen[0] and screen[1] and bw and bh and (bw, bh) != (screen[0], screen[1]):
                        scale_info = {
                            "scale": round(bw / screen[0], 4),
                            "scale_note": "模拟器自动缩放：截图 %dx%d，屏幕 %dx%d（比例 %.3f），非 100%% 原尺寸"
                                           % (bw, bh, screen[0], screen[1], bw / screen[0]),
                        }
                    manifest_baseline.append({
                        "file": shot, "label": label, "page": p["name"], "slug": p["slug"],
                        "kind": "整页", "status": "collected", "reason": "",
                        "width": bw, "height": bh,
                        "window": window, "screen": screen,
                        **scale_info,
                    })
            if shot is None:
                manifest_baseline.append({
                    "file": "%s-%s-%s.png" % (label, p["slug"], CFG["baseline_shot_suffix"]),
                    "label": label, "page": p["name"], "slug": p["slug"], "kind": "整页",
                    "status": "missing",
                    "reason": (record_note or (REASON_RAW.format(label=label) if raw is None
                                              else REASON_PAGE.format(label=label))),
                    "width": None, "height": None, "window": window, "screen": screen,
                })

            ids = []
            prob_shots = {x["check"]: x for x in (entry or {}).get("problem_screenshots", [])}
            for key, cell, detail in problem_cells:
                seq += 1
                iid = "%s-%03d" % (CFG["issue_prefix"], seq)
                ids.append(iid)
                ps = prob_shots.get(key)
                shot_file = ps["file"] if ps else shot
                shot_note = ""
                if ps:
                    exists = (ROOT / CFG["screenshot_dir"] / ps["file"]).exists()
                    manifest_problem.append({
                        "file": ps["file"], "label": label, "page": p["name"], "slug": p["slug"],
                        "check": key, "check_name": CHECK_NAME[key], "kind": "问题",
                        "status": "collected" if exists else "missing",
                        "reason": "" if exists else "问题态截图未产出",
                        "width": (ps.get("size") or {}).get("width"),
                        "height": (ps.get("size") or {}).get("height"),
                        "window": window, "issue_id": iid,
                    })
                    if not exists:
                        shot_file = shot
                        shot_note = "（该检查项未产出问题态截图，引用本页整页截图）"
                else:
                    shot_note = "（该检查项未产出问题态截图，引用本页整页截图）"
                    if shot:
                        manifest_problem.append({
                            "file": shot, "label": label, "page": p["name"], "slug": p["slug"],
                            "check": key, "check_name": CHECK_NAME[key], "kind": "问题（复用整页截图）",
                            "status": "collected", "reason": "", "width": None, "height": None,
                            "window": window, "issue_id": iid,
                        })

                steps = [str(s).strip() for s in (cell.get("steps") or []) if str(s).strip()]
                steps_source = "页面 runChecks() 提供"
                if len(steps) < 3:
                    steps_source = "页面未提供完整步骤，由 harness 模板补全（待人工确认）"
                    for t in TEMPLATE_STEPS:
                        if len(steps) >= 3:
                            break
                        steps.append(t.format(page=p["name"], check=CHECK_NAME[key]))
                sev = cell.get("severity")
                sev_note = ""
                if sev not in SEVERITY_ENUM:
                    sev = SEVERITY_ENUM[-1]
                    sev_note = "（页面未提供合法严重度，暂按 %s 记，待人工确认）" % sev

                phen_raw = (cell.get("phenomenon") or "").strip()
                exp_raw = (cell.get("expected") or "").strip()
                act_raw = (cell.get("actual") or "").strip()
                derived_fields = []
                phen = phen_raw or (detail + "（页面未提供现象描述，此处照录判定依据，待人工确认）")
                if not phen_raw:
                    derived_fields.append("现象")
                exp = exp_raw or ("按检查项「%s」的定义不应出现该问题（页面未提供期望描述，待人工确认）"
                                  % CHECK_NAME[key])
                if not exp_raw:
                    derived_fields.append("期望")
                act = act_raw or (detail + "（页面未提供实际描述，此处照录判定依据，待人工确认）")
                if not act_raw:
                    derived_fields.append("实际")

                issues.append({
                    "id": iid,
                    "device_name": dev["name"],
                    "label": label,
                    "device": fields.get("设备", "未采集"),
                    "os": fields.get("iOS版本") or fields.get("安卓版本") or "未采集",
                    "wechat": fields.get("微信版本", "未采集"),
                    "rom": fields.get("ROM", ""),
                    "page": p["name"],
                    "check": CHECK_NAME[key],
                    "check_key": key,
                    "phenomenon": phen,
                    "derived_fields": derived_fields,
                    "basis": detail,
                    "basis_mock": detail.startswith("【mock/模拟验证】"),
                    "steps": steps,
                    "steps_source": steps_source,
                    "expected": exp,
                    "actual": act,
                    "severity": sev,
                    "severity_note": sev_note,
                    "screenshot": shot_file or "",
                    "screenshot_note": shot_note,
                    "detail": detail,
                    "trace": "设备 %s · %s" % (fields.get("设备", "未采集"), today()),
                })

            values = [cells[c["key"]] for c in CHECKS]
            if "问题" in values:
                verdict = "有问题"
            elif all(v == "n/a" for v in values):
                verdict = "未采集"
            elif "n/a" in values:
                verdict = "部分未判定"
            else:
                verdict = "通过"

            row["notes"] = "；".join(notes)
            row["结论"] = verdict
            row["问题编号"] = " ".join(ids)
            row["问题"] = "1" if ids else "0"
            row["截图"] = shot or ""
            rows.append(row)

    return rows, issues, manifest_baseline, manifest_problem


def columns():
    if CFG["platform"] == "ios":
        head = ["机型", "档位", "设备", "iOS版本", "微信版本", "页面", "数据来源"]
    else:
        head = ["机型", "档位", "设备", "vendor", "ROM", "安卓版本", "微信版本", "页面", "数据来源"]
    tail = ["notes", "结论", "问题编号", "问题", "截图"]
    return head + [c["name"] for c in CHECKS] + tail


def write_matrix(rows):
    cols = columns()
    csv_path = ROOT / CFG["matrix_csv"]
    csv_path.parent.mkdir(parents=True, exist_ok=True)
    with csv_path.open("w", encoding="utf-8-sig", newline="") as f:
        w = csv.DictWriter(f, fieldnames=cols)
        w.writeheader()
        for r in rows:
            w.writerow({k: r.get(k, "") for k in cols})

    md_path = ROOT / CFG["matrix_md"]
    lines = []
    lines.append("# %s 兼容性矩阵" % ("iOS" if CFG["platform"] == "ios" else "安卓"))
    lines.append("")
    lines.append("- 生成时间：%s" % now())
    lines.append("- 行数：%d（%d 机型 × %d 页面）" % (len(rows), len(DEVICES["devices"]), len(PAGES)))
    lines.append("- 结果枚举：%s；n/a 必须在 notes 写原因" % " / ".join(RESULT_ENUM))
    lines.append("- 截图说明：截图为微信开发者工具模拟器的 CSS 像素，不是真机物理像素（见 README「证据与限制」）")
    lines.append("")
    lines.append("| " + " | ".join(cols) + " |")
    lines.append("|" + "|".join(["---"] * len(cols)) + "|")
    for r in rows:
        cells = []
        for k in cols:
            v = str(r.get(k, "")).replace("|", "\\|").replace("\n", " ")
            cells.append(v)
        lines.append("| " + " | ".join(cells) + " |")
    md_path.write_text("\n".join(lines) + "\n", encoding="utf-8")


def write_issues(issues):
    path = ROOT / CFG["issues_md"]
    path.parent.mkdir(parents=True, exist_ok=True)
    out = []
    out.append("# %s 兼容性问题清单" % ("iOS" if CFG["platform"] == "ios" else "安卓"))
    out.append("")
    out.append("- 生成时间：%s" % now())
    out.append("- 问题条数：%d" % len(issues))
    out.append("- 编号规则：%s-001 起递增" % CFG["issue_prefix"])
    out.append("- 严重度枚举：%s" % " / ".join(SEVERITY_ENUM))
    out.append("- 数据来源：harness 自动采集的页面自检结果（runChecks），判定结论待人工复核")
    out.append("")
    if not issues:
        out.append("## 本次采集未发现问题")
        out.append("")
        out.append("本次自动化采集未产生 result=问题 的矩阵格，因此本清单为空。")
        out.append("这不等于「全量通过」：未采集的机型与模拟器无法验证的检查项在矩阵中均为 n/a 并附原因。")
        out.append("")
    for it in issues:
        out.append("## %s · %s · %s · %s" % (it["id"], it["device_name"], it["page"], it["check"]))
        out.append("")
        out.append("- 机型：%s（档位 %s）" % (it["device_name"], it["label"]))
        out.append("- 设备：%s" % it["device"])
        if it["rom"]:
            out.append("- ROM：%s" % it["rom"])
        out.append("- 系统版本：%s" % it["os"])
        out.append("- 微信版本：%s" % it["wechat"])
        out.append("- 页面：%s" % it["page"])
        out.append("- 检查项：%s" % it["check"])
        out.append("- 现象：%s" % it["phenomenon"])
        out.append("- 复现步骤：")
        for i, s in enumerate(it["steps"], 1):
            out.append("  %d. %s" % (i, s))
        out.append("- 复现步骤来源：%s" % it["steps_source"])
        out.append("- 期望：%s" % it["expected"])
        out.append("- 实际：%s" % it["actual"])
        out.append("- 严重度：%s%s" % (it["severity"], it["severity_note"]))
        out.append("- 判定依据：%s" % it["basis"])
        out.append("- 判定性质：%s" % ("mock/模拟验证，非实测" if it["basis_mock"] else "automator 实测（微信开发者工具模拟器）"))
        if it["derived_fields"]:
            out.append("- 字段来源：%s 由 harness 依判定依据生成，待人工确认" % "、".join(it["derived_fields"]))
        out.append("- 截图文件名：`%s`" % it["screenshot"])
        if it["screenshot_note"]:
            out.append("- 截图说明：%s" % it["screenshot_note"])
        out.append("- 设备留痕：%s" % it["trace"])
        out.append("")
    path.write_text("\n".join(out) + "\n", encoding="utf-8")


def write_manifest(baseline, problem):
    path = ROOT / CFG["manifest"]
    path.parent.mkdir(parents=True, exist_ok=True)
    data = {
        "schema": "clawhunt-compat-manifest/1",
        "generated_at": now(),
        "note": "status=collected 表示文件真实存在；status=missing 表示未产出并附原因。截图尺寸为 CSS 像素。",
        "baseline": baseline,
        "problem": problem,
    }
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def update_devices():
    for dev in DEVICES["devices"]:
        raw = load_raw(dev["label"])
        si = (raw or {}).get("systemInfo")
        mismatch = platform_mismatch(raw)
        if si and mismatch:
            dev["measured"] = None
            dev["measured_reason"] = mismatch
        elif si:
            dev["measured"] = {
                "model": si.get("model"), "brand": si.get("brand"), "platform": si.get("platform"),
                "system": si.get("system"), "wechat_version": si.get("version"),
                "SDKVersion": si.get("SDKVersion"), "pixelRatio": si.get("pixelRatio"),
                "windowWidth": si.get("windowWidth"), "windowHeight": si.get("windowHeight"),
                "screenWidth": si.get("screenWidth"), "screenHeight": si.get("screenHeight"),
                "safeArea": si.get("safeArea"),
                "collected_at": (raw or {}).get("finished_at"),
                "source": "mp.systemInfo()（微信开发者工具模拟器，非真机）",
            }
            dev["measured_reason"] = ""
        else:
            dev["measured"] = None
            dev["measured_reason"] = REASON_RAW.format(label=dev["label"])
    DEVICES_PATH.write_text(json.dumps(DEVICES, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def simulator_fluency(page_name):
    """从任意已采集机型的 raw 里取被测工程自测的 fps —— 仅作模拟器参考样本，
    绝不当作低配真机数据。"""
    key = CFG.get("fluency_source_key", "fluency")
    for dev in DEVICES["devices"]:
        raw = load_raw(dev["label"])
        if not raw or platform_mismatch(raw):
            continue
        si = raw.get("systemInfo") or {}
        for e in raw.get("pages", []):
            if e.get("page") != page_name:
                continue
            cell = (e.get("checks") or {}).get(key)
            if not isinstance(cell, dict):
                continue
            fps = cell.get("fps") or 0
            if not fps:
                continue
            return {
                "device": si.get("model") or "未知",
                "device_label": dev["label"],
                "avg_fps": fps,
                "detail": cell.get("detail", ""),
                "note": "采样自微信开发者工具模拟器（platform=%s），不代表低配真机性能，仅作参考"
                        % si.get("platform"),
            }
    return None


def write_fluency():
    fcfg = CFG.get("fluency")
    if not fcfg:
        return
    records = []
    low = [d for d in DEVICES["devices"] if d.get("low_end")]
    low_label = low[0]["label"] if low else None
    raw = load_raw(low_label) if low_label else None
    manual = {}
    if raw and isinstance(raw.get("fluency"), list):
        for r in raw["fluency"]:
            manual[r.get("page")] = r
    for page in fcfg["pages"]:
        r = manual.get(page)
        if r:
            rec = {
                "page": page,
                "avg_fps": r.get("avg_fps"),
                "dropped_frames": r.get("dropped_frames"),
                "sample_seconds": r.get("sample_seconds"),
                "device": r.get("device") or (low[0]["name"] if low else ""),
                "device_serial": r.get("device_serial", ""),
                "sampled_at": r.get("sampled_at", ""),
                "perf_screenshot": r.get("perf_screenshot", ""),
                "notes": r.get("notes", ""),
                "status": "collected",
            }
        else:
            rec = {
                "page": page,
                "avg_fps": None,
                "dropped_frames": None,
                "sample_seconds": None,
                "device": low[0]["name"] if low else "",
                "device_serial": "",
                "sampled_at": "",
                "perf_screenshot": "",
                "notes": fcfg["uncollected_reason"],
                "status": "未采集",
            }
            sim = simulator_fluency(page)
            if sim:
                rec["simulator_sample"] = sim
        records.append(rec)
    path = ROOT / fcfg["file"]
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps({
        "schema": "clawhunt-compat-fluency/1",
        "generated_at": now(),
        "low_end_device_label": low_label,
        "records": records,
    }, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def main():
    rows, issues, baseline, problem = build()
    write_matrix(rows)
    write_issues(issues)
    write_manifest(baseline, problem)
    update_devices()
    write_fluency()
    print("矩阵行数：%d；问题条数：%d；整页截图登记：%d（collected=%d）；问题截图登记：%d"
          % (len(rows), len(issues), len(baseline),
             sum(1 for x in baseline if x["status"] == "collected"), len(problem)))


if __name__ == "__main__":
    main()
