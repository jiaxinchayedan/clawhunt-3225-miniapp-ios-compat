# -*- coding: utf-8 -*-
"""校验 4：被测小程序 app.json 声明 12 页，且每页 wxml/wxss/js 齐全、含 runChecks 与分享实现。"""
import json
import os
import pathlib

import pytest

ROOT = pathlib.Path(__file__).resolve().parents[1]


def _check_app(app_root, contract):
    app_root = pathlib.Path(app_root)
    app_json = app_root / "app.json"
    assert app_json.exists(), "缺 app.json：%s" % app_json
    data = json.loads(app_json.read_text(encoding="utf-8"))
    pages = data.get("pages", [])
    assert len(pages) == 12, "app.json 必须声明 12 页，实际 %d" % len(pages)
    assert set(pages) == set(contract["page_map"].values()), "app.json 路由集合必须等于 contract.page_map"
    share_pages = []
    for p in pages:
        for ext in (".wxml", ".wxss", ".js"):
            f = app_root / (p + ext)
            assert f.exists(), "缺页面文件：%s" % f
        js = (app_root / (p + ".js")).read_text(encoding="utf-8")
        assert "runChecks" in js, "页面未实现 runChecks()（harness 对接点）：%s" % p
        wxml = (app_root / (p + ".wxml")).read_text(encoding="utf-8")
        assert "data-page" in wxml, "页面 wxml 缺 data-page 标识：%s" % p
        if "onShareAppMessage" in js:
            share_pages.append(p)
    # 分享卡片是检查项之一：被测工程至少要有一页实现 onShareAppMessage；
    # 未实现的页由页面自检返回 na 并写明原因（harness 原样带入矩阵），不在此处判失败。
    assert share_pages, "被测工程没有任何页面实现 onShareAppMessage()，分享卡片检查项无法判定"
    return data


def test_stub_app_json_declares_12_pages(contract):
    """桩工程始终校验：证明 harness 的接口约定可跑通。"""
    _check_app(ROOT / contract["stub_app_root"], contract)


def test_target_app_json_declares_12_pages(contract):
    """真实被测工程（fixtures/mini_app）就绪后校验；未就绪时跳过并说明原因。"""
    app_root = os.environ.get("COMPAT_APP_ROOT") or contract["app_root"]
    path = ROOT / app_root
    if not path.exists():
        pytest.skip("被测小程序工程未就绪：%s（由 S3-MINI 工单产出；就绪后重跑，或用 COMPAT_APP_ROOT 指定）" % app_root)
    _check_app(path, contract)
