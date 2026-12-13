#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""生成 harness/stub_mini_app —— 仅用于打通 harness 的临时桩工程（12 页）。

桩工程不是交付的被测对象：真实被测工程在 fixtures/mini_app（由 S3-MINI 工单产出）。
桩页面实现的接口约定（真实工程需同样实现，见 README「对接点」）：
  - 每页 Page() 上有 runChecks()，返回 {page, route, checks:{<key>:{result,phenomenon,steps,expected,actual,severity,detail}}}
  - 每页 onShow 调用 runChecks() 并把结果写入 getApp().globalData.__compatChecks[route]
  - 可选 prepareForCheck(checkKey)：进入该检查项的问题态，供 harness 截「问题」图
  - 每页 onShareAppMessage() 返回 {title, path, imageUrl}
"""
import json
import pathlib

ROOT = pathlib.Path(__file__).resolve().parents[1]
CFG = json.loads((ROOT / "harness" / "config.json").read_text(encoding="utf-8"))
OUT = ROOT / CFG["stub_app_root"]

APP_JSON = {
    "pages": [p["route"] for p in CFG["pages"]],
    "window": {
        "navigationBarTitleText": "兼容检查桩",
        "navigationBarBackgroundColor": "#ffffff",
        "navigationBarTextStyle": "black",
        "backgroundTextStyle": "dark",
        "enablePullDownRefresh": True,
    },
    "style": "v2",
    "sitemapLocation": "sitemap.json",
}

PROJECT_CONFIG = {
    "appid": "touristappid",
    "projectname": "compat-stub-%s" % CFG["order_id"],
    "compileType": "miniprogram",
    "libVersion": "3.18.1",
    "setting": {"urlCheck": False, "es6": True, "enhance": True, "postcss": True, "minified": False},
    "condition": {},
}

APP_JS = """App({
  globalData: {
    __compatChecks: {}
  }
});
"""

APP_WXSS = """page { background: #f5f6f8; font-family: -apple-system, sans-serif; }
"""

COMPAT_JS = r"""// 桩页面自检工具：只做「页面自身几何 + 分享返回值」这类可在模拟器内真实计算的自检。
// 模拟器无法验证的检查项一律返回 n/a 并写明原因，不猜、不填通过。
function info() {
  try {
    if (wx.getWindowInfo) return wx.getWindowInfo();
  } catch (e) {}
  return wx.getSystemInfoSync();
}

function na(reason) {
  return { result: 'n/a', detail: reason, phenomenon: '', steps: [], expected: '', actual: '', severity: '' };
}
function pass(detail) {
  return { result: '通过', detail: detail, phenomenon: '', steps: [], expected: '', actual: '', severity: '' };
}

function safeArea(meta) {
  var s = info();
  var sa = s.safeArea;
  if (!sa || !s.screenHeight) return na('模拟器未返回 safeArea，无法判定');
  var insetBottom = Math.max(0, s.screenHeight - sa.bottom);
  var pad = meta.safePaddingBottom || 0;
  if (meta.bottomBar && insetBottom > 0 && pad < insetBottom) {
    return {
      result: '问题',
      phenomenon: '底部固定栏未按安全区留白，底部 ' + insetBottom + 'px 被 Home Indicator 区域覆盖',
      steps: [
        '在模拟器顶部机型下拉框选择目标机型并重新进入本页（' + meta.page + '）',
        '滚动到页面底部，观察底部固定栏与屏幕底边的间距',
        '对比系统安全区下边距（' + insetBottom + 'px）与底部栏实际留白（' + pad + 'px）'
      ],
      expected: '底部固定栏整体上移 ' + insetBottom + 'px，完整避开 Home Indicator',
      actual: '底部固定栏 bottom:0，底部留白 ' + pad + 'px < 安全区下边距 ' + insetBottom + 'px',
      severity: 'S2严重',
      detail: 'screenHeight=' + s.screenHeight + ' safeArea.bottom=' + sa.bottom + ' safeArea.top=' + sa.top
    };
  }
  return pass('底部固定栏留白 ' + pad + 'px >= 安全区下边距 ' + insetBottom + 'px（screenHeight=' + s.screenHeight + '）');
}

function keyboard(meta) {
  if (!meta.hasInput) return na('该页无输入框，键盘遮挡不适用');
  return na('模拟器无软键盘，键盘高度与顶起行为需真机实测');
}

function pullRefresh(meta) {
  if (!meta.pullRefresh) return na('该页未开启下拉刷新（enablePullDownRefresh=false）');
  return na('下拉刷新需真机/模拟器手势触发，自动化无法从外部驱动手势');
}

function mapGesture(meta) {
  if (!meta.hasMap) return na('该页无 map 组件，地图手势不适用');
  return na('地图缩放/拖动需手势驱动，自动化无法从外部驱动手势');
}

function shareCard(meta, shareFn) {
  var s = null;
  try { s = shareFn(); } catch (e) {
    return {
      result: '问题', phenomenon: '调用 onShareAppMessage 抛错：' + e.message,
      steps: ['进入本页（' + meta.page + '）', '点击右上角胶囊「···」', '点击「转发」'],
      expected: 'onShareAppMessage 正常返回分享卡片配置',
      actual: '抛出异常：' + e.message, severity: 'S1阻断', detail: 'onShareAppMessage 抛错'
    };
  }
  if (!s || !s.title) {
    return {
      result: '问题', phenomenon: '分享卡片标题为空',
      steps: ['进入本页（' + meta.page + '）', '点击右上角胶囊「···」', '观察转发卡片标题'],
      expected: '分享卡片标题非空', actual: 'title 为空', severity: 'S2严重', detail: 'title 缺失'
    };
  }
  var p = String(s.path || '').replace(/^\//, '');
  if (p !== meta.route) {
    return {
      result: '问题', phenomenon: '分享路径与本页路由不一致',
      steps: ['进入本页（' + meta.page + '）', '点击右上角胶囊「···」', '点击「转发」并检查卡片落地页'],
      expected: 'path 等于本页路由 ' + meta.route, actual: 'path = ' + s.path, severity: 'S2严重', detail: 'path 不符'
    };
  }
  if (!s.imageUrl) {
    return {
      result: '问题', phenomenon: '分享卡片缩略图缺失',
      steps: ['进入本页（' + meta.page + '）', '点击右上角胶囊「···」', '观察转发卡片缩略图'],
      expected: 'imageUrl 非空', actual: 'imageUrl 为空', severity: 'S3一般', detail: 'imageUrl 缺失'
    };
  }
  return pass('title/path/imageUrl 齐全，path=' + s.path);
}

function run(meta, shareFn) {
  var checks = {
    safe_area: safeArea(meta),
    keyboard: keyboard(meta),
    pull_refresh: pullRefresh(meta),
    map_gesture: mapGesture(meta),
    share_card: shareCard(meta, shareFn)
  };
  return { page: meta.page, route: meta.route, slug: meta.slug, checks: checks };
}

function cache(route, result) {
  var app = getApp();
  if (!app || !app.globalData) return;
  app.globalData.__compatChecks = app.globalData.__compatChecks || {};
  app.globalData.__compatChecks[route] = result;
  app.globalData.__compatChecks.__last__ = result;
}

module.exports = { run: run, cache: cache, info: info };
"""

PAGE_WXML = """<view class="page" data-page="{{slug}}">
  <view class="hd">{{page}}</view>
  <view class="tip">兼容检查桩页面 · 全部为虚构测试数据</view>
  <block wx:if="{{hasInput}}">
    <input class="ipt" placeholder="测试输入框（虚构数据）" />
  </block>
  <block wx:if="{{hasMap}}">
    <map class="map" latitude="31.2304" longitude="121.4737" scale="14"></map>
  </block>
  <view class="list">
    <view class="item" wx:for="{{items}}" wx:key="*this">{{item}}</view>
  </view>
  <view class="bar">底部固定栏</view>
  <view class="focus" wx:if="{{focusCheck}}">问题态：{{focusCheck}}</view>
</view>
"""

PAGE_WXSS = """.page { padding: 24rpx; padding-bottom: 0; }
.hd { font-size: 40rpx; font-weight: 600; margin-bottom: 12rpx; }
.tip { font-size: 24rpx; color: #888; margin-bottom: 24rpx; }
.ipt { border: 1px solid #dcdcdc; border-radius: 8rpx; padding: 16rpx; background: #fff; margin-bottom: 24rpx; }
.map { width: 100%; height: 300rpx; margin-bottom: 24rpx; }
.item { background: #fff; padding: 24rpx; margin-bottom: 16rpx; border-radius: 8rpx; font-size: 28rpx; }
.bar { position: fixed; left: 0; right: 0; bottom: 0; height: 98rpx; line-height: 98rpx; text-align: center;
  background: #ffffff; border-top: 1px solid #e5e5e5; font-size: 26rpx; }
.focus { margin-top: 24rpx; padding: 16rpx; background: #fff1f0; color: #cf1322; font-size: 26rpx; border-radius: 8rpx; }
"""

PAGE_JS = """var compat = require('../../utils/compat.js');

Page({
  data: {
    page: '__PAGE__',
    slug: '__SLUG__',
    route: '__ROUTE__',
    hasInput: __HAS_INPUT__,
    hasMap: __HAS_MAP__,
    pullRefresh: __PULL_REFRESH__,
    bottomBar: true,
    safePaddingBottom: 0,
    focusCheck: '',
    items: ['虚构条目 A', '虚构条目 B', '虚构条目 C', '虚构条目 D', '虚构条目 E'],
    checks: null
  },
  onShow: function () {
    this.runChecks();
  },
  onPullDownRefresh: function () {
    this.runChecks();
    wx.stopPullDownRefresh();
  },
  onShareAppMessage: function () {
    return {
      title: '__PAGE__ · 会员端（虚构测试数据）',
      path: '/__ROUTE__',
      imageUrl: '/static/share-__SLUG__.png'
    };
  },
  runChecks: function () {
    var r = compat.run(this.data, this.onShareAppMessage.bind(this));
    this.setData({ checks: r.checks });
    compat.cache(this.data.route, r);
    return r;
  },
  prepareForCheck: function (key) {
    this.setData({ focusCheck: key });
    return key;
  }
});
"""


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / "utils").mkdir(exist_ok=True)
    (OUT / "app.json").write_text(json.dumps(APP_JSON, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    (OUT / "project.config.json").write_text(json.dumps(PROJECT_CONFIG, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    (OUT / "sitemap.json").write_text(json.dumps({"desc": "桩工程", "rules": [{"action": "allow", "page": "*"}]},
                                                 ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    (OUT / "app.js").write_text(APP_JS, encoding="utf-8")
    (OUT / "app.wxss").write_text(APP_WXSS, encoding="utf-8")
    (OUT / "utils" / "compat.js").write_text(COMPAT_JS, encoding="utf-8")

    for p in CFG["pages"]:
        d = OUT / p["route"].rsplit("/", 1)[0]
        d.mkdir(parents=True, exist_ok=True)
        stem = p["route"].rsplit("/", 1)[1]
        js = (PAGE_JS
              .replace("__PAGE__", p["name"])
              .replace("__SLUG__", p["slug"])
              .replace("__ROUTE__", p["route"])
              .replace("__HAS_INPUT__", "true" if p.get("has_input") else "false")
              .replace("__HAS_MAP__", "true" if p["slug"] == "map" else "false")
              .replace("__PULL_REFRESH__", "true" if p["slug"] in ("home", "events", "feed") else "false"))
        (d / (stem + ".js")).write_text(js, encoding="utf-8")
        (d / (stem + ".wxml")).write_text(PAGE_WXML, encoding="utf-8")
        (d / (stem + ".wxss")).write_text(PAGE_WXSS, encoding="utf-8")

    print("stub written: %s (%d pages)" % (OUT, len(CFG["pages"])))


if __name__ == "__main__":
    main()
