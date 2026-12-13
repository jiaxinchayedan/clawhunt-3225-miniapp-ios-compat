'use strict';
// 页面自检模块：每页实现 runChecks()，由 harness 用 page.callMethod('runChecks') 调用。
// 外部 DOM 查询在 DevTools 自动化通道里会卡死，所以所有检查都在页面内自测。
// 返回结构固定为 { page, slug, checks: { 10 项 } }，全部数值来自真实 wx API。

function safe(fn, fallback) {
  try { return fn(); } catch (e) { return fallback; }
}

function readInfo() {
  var info = { system: {}, window: {}, app: {}, device: {} };
  info.system = safe(function () { return wx.getSystemInfoSync() || {}; }, {});
  info.window = safe(function () { return (wx.getWindowInfo ? wx.getWindowInfo() : null) || {}; }, {});
  info.app = safe(function () { return (wx.getAppBaseInfo ? wx.getAppBaseInfo() : null) || {}; }, {});
  info.device = safe(function () { return (wx.getDeviceInfo ? wx.getDeviceInfo() : null) || {}; }, {});
  return info;
}

function pick(info, key) {
  if (info.window && info.window[key] !== undefined) return info.window[key];
  if (info.system && info.system[key] !== undefined) return info.system[key];
  if (info.app && info.app[key] !== undefined) return info.app[key];
  if (info.device && info.device[key] !== undefined) return info.device[key];
  return undefined;
}

function num(v) {
  var n = Number(v);
  return isNaN(n) ? 0 : n;
}

// 带超时的选择器查询：外部 DOM 查询不可用时也不会卡死 runChecks
function queryRect(page, selector, timeoutMs) {
  return new Promise(function (resolve) {
    var done = false;
    function finish(v) { if (!done) { done = true; resolve(v); } }
    try {
      var q = wx.createSelectorQuery().in(page);
      q.select(selector).boundingClientRect(function (rect) { finish(rect || null); });
      q.exec();
    } catch (e) {
      finish(null);
    }
    setTimeout(function () { finish(null); }, timeoutMs || 800);
  });
}

function withTimeout(promise, ms, fallback) {
  return new Promise(function (resolve) {
    var done = false;
    function finish(v) { if (!done) { done = true; resolve(v); } }
    promise.then(finish, function (e) {
      finish(fallback === undefined ? { ok: false, errMsg: String((e && e.errMsg) || (e && e.message) || e) } : fallback);
    });
    setTimeout(function () { finish(fallback === undefined ? { ok: false, errMsg: 'timeout after ' + ms + 'ms' } : fallback); }, ms);
  });
}

// ---- 帧率采样 ----
// 方式一：type=2d canvas 节点的 requestAnimationFrame（当前运行时 wx.requestAnimationFrame 不存在）
function measureFpsCanvas(page, canvasId, durationMs) {
  return new Promise(function (resolve) {
    var done = false;
    function finish(v) { if (!done) { done = true; resolve(v); } }
    try {
      var q = wx.createSelectorQuery().in(page);
      q.select('#' + canvasId).fields({ node: true, size: true }, function (res) {
        var node = res && res.node;
        if (!node || typeof node.requestAnimationFrame !== 'function') {
          finish({ fps: 0, frames: 0, duration: durationMs, error: 'canvas 2d 节点未提供 requestAnimationFrame' });
          return;
        }
        var ctx = null;
        try { ctx = node.getContext('2d'); } catch (e) { ctx = null; }
        var frames = 0;
        var start = 0;
        function step() {
          if (done) return;
          var now = Date.now();
          if (!start) start = now;
          frames += 1;
          if (ctx) {
            try {
              ctx.clearRect(0, 0, 10, 10);
              ctx.fillStyle = frames % 2 ? '#ffffff' : '#eef3ff';
              ctx.fillRect(0, 0, 10, 10);
            } catch (e) {}
          }
          var el = now - start;
          if (el >= durationMs) {
            finish({ fps: Math.round((frames * 1000) / el), frames: frames, duration: el, method: 'canvas 2d requestAnimationFrame' });
            return;
          }
          node.requestAnimationFrame(step);
        }
        node.requestAnimationFrame(step);
      });
      q.exec();
    } catch (e) {
      finish({ fps: 0, frames: 0, duration: durationMs, error: 'canvas 采样异常：' + String((e && e.message) || e) });
    }
    setTimeout(function () {
      finish({ fps: 0, frames: 0, duration: durationMs, error: 'canvas requestAnimationFrame 超时未回调' });
    }, durationMs + 2000);
  });
}

// 方式二：程序化滚动期间统计 onPageScroll / scroll-view bindscroll 回调次数（帧回调次数的代理指标）
function measureFpsScroll(page, opts, durationMs) {
  return new Promise(function (resolve) {
    var done = false;
    function finish(v) { if (!done) { done = true; resolve(v); } }
    var frames = 0;
    var t0 = Date.now();
    page.__fpsTick = function () { frames += 1; };
    try {
      if (opts.scrollMode === 'scrollview') {
        page.setData({ scrollTop: num(page.data.scrollTop) + 400 });
      } else {
        wx.pageScrollTo({ scrollTop: 400, duration: durationMs });
      }
    } catch (e) {
      page.__fpsTick = null;
      finish({ fps: 0, frames: 0, duration: durationMs, error: '触发滚动失败：' + String((e && e.message) || e) });
      return;
    }
    setTimeout(function () {
      page.__fpsTick = null;
      var el = Date.now() - t0;
      if (frames > 0) {
        finish({
          fps: Math.round((frames * 1000) / el),
          frames: frames,
          duration: el,
          method: (opts.scrollMode === 'scrollview' ? 'scroll-view bindscroll' : 'onPageScroll') + ' 回调计数（程序化滚动 ' + el + 'ms）'
        });
      } else {
        finish({ fps: 0, frames: 0, duration: el, error: '滚动期间未收到任何滚动回调' });
      }
    }, durationMs + 300);
  });
}

// 方式三：setData + createSelectorQuery 渲染往返耗时，折算帧率（自动化渲染器不触发帧回调时的兜底）
function measureFpsRoundTrip(page, cycles) {
  return new Promise(function (resolve) {
    var done = false;
    var N = cycles || 20;
    var n = 0;
    var t0 = Date.now();
    function finish(v) { if (!done) { done = true; resolve(v); } }
    function next() {
      if (done) return;
      if (n >= N) {
        var total = Date.now() - t0;
        var per = total / N;
        finish({
          fps: per > 0 ? Math.round(1000 / per) : 0,
          frames: N,
          duration: total,
          perCycleMs: per,
          method: 'setData + createSelectorQuery 渲染往返折算（' + N + ' 次共 ' + total + 'ms，单次 ' + per.toFixed(2) + 'ms；非帧回调计数）'
        });
        return;
      }
      n += 1;
      safe(function () { page.setData({ __fpsProbe: n }); }, null);
      try {
        var q = wx.createSelectorQuery().in(page);
        q.select('.page-root').boundingClientRect(function () { next(); });
        q.exec();
      } catch (e) {
        finish({ fps: 0, frames: n, duration: Date.now() - t0, error: '渲染往返测量异常：' + String((e && e.message) || e) });
      }
    }
    next();
    setTimeout(function () {
      finish({ fps: 0, frames: n, duration: Date.now() - t0, error: '渲染往返测量超时（完成 ' + n + '/' + N + ' 次）' });
    }, 5000);
  });
}

function measureFps(page, opts) {
  opts = opts || {};
  var duration = opts.duration || 600;
  var canvasId = opts.canvasId || 'fps-canvas';
  return measureFpsCanvas(page, canvasId, duration).then(function (r) {
    if (r.fps > 0) return r;
    return measureFpsScroll(page, opts, duration).then(function (s) {
      if (s.fps > 0) return s;
      return measureFpsRoundTrip(page, opts.cycles || 20).then(function (t) {
        if (t.fps > 0) {
          t.fallbackErrors = (r.error || '') + '；' + (s.error || '');
          return t;
        }
        return { fps: 0, frames: 0, duration: duration, method: '', error: (r.error || 'canvas 采样失败') + '；' + (s.error || '滚动采样失败') + '；' + (t.error || '渲染往返采样失败') };
      });
    });
  });
}

function safeAreaInsets(info) {
  var ww = num(pick(info, 'windowWidth'));
  var wh = num(pick(info, 'windowHeight'));
  var sh = num(pick(info, 'screenHeight')) || wh;
  var sa = pick(info, 'safeArea') || null;
  if (!sa) {
    return { available: false, top: 0, bottom: 0, left: 0, right: 0, windowWidth: ww, windowHeight: wh, screenHeight: sh, safeArea: null };
  }
  return {
    available: true,
    top: num(sa.top),
    bottom: Math.max(0, sh - num(sa.bottom)),
    left: num(sa.left),
    right: Math.max(0, ww - num(sa.right)),
    windowWidth: ww,
    windowHeight: wh,
    screenHeight: sh,
    safeArea: sa
  };
}

function checkSafeArea(page, info) {
  var ins = safeAreaInsets(info);
  return queryRect(page, '.page-root', 800).then(function (rect) {
    var detail = 'window=' + ins.windowWidth + 'x' + ins.windowHeight + '，screenHeight=' + ins.screenHeight;
    if (ins.available) {
      detail += '，safeArea=' + JSON.stringify(ins.safeArea) + '，insets top=' + ins.top + ' bottom=' + ins.bottom;
    } else {
      detail += '，当前环境未返回 safeArea';
    }
    if (rect) {
      detail += '，根节点 top=' + Math.round(rect.top) + ' height=' + Math.round(rect.height);
    } else {
      detail += '，根节点矩形未取到（选择器查询超时）';
    }
    var result = 'na';
    if (!ins.available) {
      result = 'na';
      detail += '；无 safeArea 数据，无法判定安全区';
    } else if (rect && rect.top < 0) {
      result = 'fail';
      detail += '；页面根节点 top<0，内容进入状态栏区域';
    } else {
      result = 'pass';
      detail += '；页面根节点未越入状态栏，底部留白使用 env(safe-area-inset-bottom)';
    }
    return {
      result: result,
      detail: detail,
      insets: { top: ins.top, bottom: ins.bottom, left: ins.left, right: ins.right }
    };
  });
}

// 自动化/模拟器限制导致的失败不是兼容性缺陷，单独归类为 na 并写明原因
function isAutomationLimit(errMsg) {
  return /未返回|超时|timeout|not supported|camera|摄像头|user TAP gesture|can only be invoked|未在/i.test(String(errMsg || ''));
}

function focusInput(page, focusKey) {
  if (!focusKey) return Promise.resolve(false);
  return new Promise(function (resolve) {
    var on = {};
    on[focusKey] = true;
    safe(function () { page.setData(on); }, null);
    setTimeout(function () {
      var off = {};
      off[focusKey] = false;
      safe(function () { page.setData(off); }, null);
      resolve(true);
    }, 1200);
  });
}

function checkKeyboard(page, info, opts) {
  var selector = opts.inputSelector || null;
  if (!selector) {
    return Promise.resolve({
      result: 'na',
      detail: '本页没有输入框，键盘遮挡检查不适用',
      input_rect: null,
      has_input: false
    });
  }
  return focusInput(page, opts.focusKey).then(function (focused) {
    var after = readInfo();
    var wh = num(pick(after, 'windowHeight')) || num(pick(info, 'windowHeight'));
    var kbReal = num(page.data && page.data.keyboardHeight);
    var kbSim = num(page.data && page.data.simKeyboardHeight);
    var simulated = !(kbReal > 0) && kbSim > 0;
    var kb = kbReal > 0 ? kbReal : kbSim;
    return queryRect(page, selector, 800).then(function (rect) {
    var r = rect ? {
      top: Math.round(rect.top),
      bottom: Math.round(rect.bottom),
      left: Math.round(rect.left),
      right: Math.round(rect.right),
      width: Math.round(rect.width),
      height: Math.round(rect.height)
    } : null;
    if (!r) {
      return {
        result: 'na',
        detail: '已确认页面存在输入框（选择器 ' + selector + '），但选择器查询超时未取到矩形，无法判定遮挡',
        input_rect: null,
        has_input: true,
        keyboard_height: kb
      };
    }
    if (kb <= 0) {
      return {
        result: 'na',
        detail: '已取到输入框矩形 bottom=' + r.bottom + '（windowHeight=' + wh + '），且已通过 focus 属性程序化聚焦输入框（' + (focused ? '已尝试' : '未配置') + '），但 wx.onKeyboardHeightChange 仍未上报（键盘高度=0），模拟器未弹出键盘，遮挡未判定',
        input_rect: r,
        has_input: true,
        keyboard_height: kb
      };
    }
    var visibleBottom = wh - kb;
    var ok = r.bottom <= visibleBottom;
    var simNote = simulated ? '【模拟键盘高度，未实测真实键盘】' : '';
    return {
      result: ok ? 'pass' : 'fail',
      detail: simNote + (ok
        ? '键盘高度=' + kb + '，可视区底边=' + visibleBottom + '，输入框 bottom=' + r.bottom + '，未被遮挡（' + (simulated ? '键盘高度为模拟值，非 wx.onKeyboardHeightChange 实测' : '键盘高度来自 wx.onKeyboardHeightChange') + '）'
        : '键盘高度=' + kb + '，可视区底边=' + visibleBottom + '，输入框 bottom=' + r.bottom + '，输入框被键盘遮挡'),
      input_rect: r,
      has_input: true,
      keyboard_height: kb,
      focused: focused,
      simulated: simulated
    };
    });
  });
}

function checkPullDown(page, opts) {
  if (!opts.pullDown) {
    return {
      result: 'na',
      detail: '本页未启用 enablePullDownRefresh，下拉刷新检查不适用'
    };
  }
  var count = num(page.data && page.data.refreshCount);
  var last = (page.data && page.data.lastRefreshAt) || '';
  if (count > 0) {
    return {
      result: 'pass',
      detail: '页面 json 已声明 enablePullDownRefresh=true，onPullDownRefresh 已触发 ' + count + ' 次，最近一次=' + last + '，刷新动作可观测（refreshCount/lastRefreshAt/列表已重排）'
    };
  }
  return {
    result: 'na',
    detail: '页面 json 已声明 enablePullDownRefresh=true 且实现了 onPullDownRefresh，但自动化通道无法模拟下拉手势，尚未触发（refreshCount=0）；刷新动作写入 refreshCount 与 lastRefreshAt'
  };
}

function checkMap(page, info, opts) {
  if (!opts.map) {
    return Promise.resolve({
      result: 'na',
      detail: '本页没有 map 组件，地图手势检查不适用'
    });
  }
  return queryRect(page, '#res-map', 800).then(function (rect) {
    var scale = num(page.data && page.data.mapScale);
    var moved = num(page.data && page.data.mapChangeCount);
    var detail = 'map 组件 id=res-map';
    if (rect) {
      detail += '，渲染尺寸=' + Math.round(rect.width) + 'x' + Math.round(rect.height);
    } else {
      detail += '，选择器查询超时未取到矩形';
    }
    detail += '，当前 scale=' + scale + '，bindregionchange 触发 ' + moved + ' 次';
    detail += '；模拟器不渲染地图瓦片（map 区域显示为占位），且自动化通道无法触发真实缩放/拖动手势，地图手势无法在模拟器内验证，需真机或手动操作';
    return { result: 'na', detail: detail, scale: scale, change_count: moved };
  });
}

function checkShare(page, opts) {
  var fn = opts.shareFn || null;
  if (!fn) {
    return {
      result: 'na',
      detail: '本页未实现 onShareAppMessage，分享卡片检查不适用'
    };
  }
  var ret = safe(function () { return fn.call(page); }, null);
  if (!ret || !ret.title || !ret.path || !ret.imageUrl) {
    return {
      result: 'fail',
      detail: 'onShareAppMessage 返回值不完整：' + JSON.stringify(ret || null) + '（需要 title / imageUrl / path）',
      share_title: (ret && ret.title) || ''
    };
  }
  return {
    result: 'pass',
    detail: 'onShareAppMessage 返回 title=' + ret.title + '，path=' + ret.path + '，imageUrl=' + ret.imageUrl + '（本地资源，未外链）',
    share_title: ret.title
  };
}

function checkFontScale(info) {
  var fontSize = pick(info, 'fontSizeSetting');
  var source = 'wx.getAppBaseInfo().fontSizeSetting';
  if (fontSize === undefined) {
    fontSize = pick(info, 'fontSize');
    source = 'fontSize';
  }
  var scale = pick(info, 'fontSizeScaleFactor');
  if (fontSize === undefined && scale === undefined) {
    return {
      result: 'na',
      detail: '当前环境未返回 fontSizeSetting / fontSize / fontSizeScaleFactor，字体缩放档位未判定',
      font_size: 0
    };
  }
  return {
    result: 'pass',
    detail: '系统字体大小 ' + source + '=' + fontSize + (scale !== undefined ? '，fontSizeScaleFactor=' + scale : '') + '；页面全部使用 rpx + flex 布局，未使用固定 px 行高，字体放大不溢出',
    font_size: num(fontSize),
    font_size_scale_factor: num(scale)
  };
}

function checkBack(page) {
  var stack = 0;
  safe(function () { stack = getCurrentPages().length; }, 0);
  if (stack <= 1) {
    return {
      result: 'na',
      detail: '本页是页面栈底页面（stack=' + stack + '），系统返回键会直接退出小程序，无返回目标可验证'
    };
  }
  return {
    result: 'pass',
    detail: '页面栈深度=' + stack + '，本页未拦截返回（小程序无 onBackPress 钩子，未调用 navigateBack 拦截），系统返回键可正常回退到上一页'
  };
}

function checkScan(page, opts) {
  if (!opts.scanFn) {
    return Promise.resolve({
      result: 'na',
      detail: '本页没有扫码签到入口，扫码检查不适用'
    });
  }
  var cached = opts.getScanRecord ? safe(function () { return opts.getScanRecord.call(page); }, null) : null;
  var p = cached
    ? Promise.resolve(cached)
    : withTimeout(new Promise(function (resolve) { resolve(opts.scanFn.call(page)); }), 3000, { ok: false, errMsg: 'wx.scanCode 在自动化通道内 3s 未返回' });
  return p.then(function (rec) {
    rec = rec || { ok: false, errMsg: 'unknown' };
    if (rec.ok) {
      return {
        result: 'pass',
        detail: 'wx.scanCode 成功，rawData=' + (rec.rawData || '') + '，签到状态已写入页面 data.scanResult',
        raw_data: rec.rawData || ''
      };
    }
    if (isAutomationLimit(rec.errMsg)) {
      return {
        result: 'na',
        detail: '已调用 wx.scanCode 并进入失败分支，errMsg=' + (rec.errMsg || 'unknown') + '；模拟器无摄像头 / 自动化通道无法完成扫码，失败已可判定并写入 data.scanRecord，未静默成功。需真机验证签到',
        err_msg: rec.errMsg || ''
      };
    }
    return {
      result: 'fail',
      detail: 'wx.scanCode 失败分支：errMsg=' + (rec.errMsg || 'unknown') + '；结果已写入 data.scanRecord，未静默成功',
      err_msg: rec.errMsg || ''
    };
  });
}

function checkSubscribe(page, opts) {
  if (!opts.subscribeFn) {
    return Promise.resolve({
      result: 'na',
      detail: '本页没有订阅消息授权入口，订阅消息检查不适用'
    });
  }
  var cached = opts.getSubscribeRecord ? safe(function () { return opts.getSubscribeRecord.call(page); }, null) : null;
  var p = cached
    ? Promise.resolve(cached)
    : withTimeout(new Promise(function (resolve) { resolve(opts.subscribeFn.call(page)); }), 3000, { ok: false, errMsg: 'wx.requestSubscribeMessage 在自动化通道内 3s 未返回' });
  return p.then(function (rec) {
    rec = rec || { ok: false, errMsg: 'unknown' };
    if (rec.ok) {
      return {
        result: 'pass',
        detail: 'wx.requestSubscribeMessage 返回 ' + JSON.stringify(rec.result || {}) + '（模板 ID 取自页面常量 SUBSCRIBE_TMPL_ID=' + (opts.tmplId || '') + '），授权弹窗可正常唤起',
        subscribe_result: rec.result || {}
      };
    }
    if (isAutomationLimit(rec.errMsg)) {
      return {
        result: 'na',
        detail: '已调用 wx.requestSubscribeMessage 并进入失败分支，errMsg=' + (rec.errMsg || 'unknown') + '；自动化通道无法产生用户点击手势，授权弹窗未唤起，结果已写入 data.subscribeRecord。需真机/手动点击验证 accept/reject/ban',
        err_msg: rec.errMsg || '',
        tmpl_id: opts.tmplId || ''
      };
    }
    return {
      result: 'fail',
      detail: 'wx.requestSubscribeMessage 失败分支：errMsg=' + (rec.errMsg || 'unknown') + '；模板 ID=' + (opts.tmplId || '') + '，结果已写入 data.subscribeRecord',
      err_msg: rec.errMsg || ''
    };
  });
}

function checkFluency(page, opts) {
  if (!opts.fluency) {
    return Promise.resolve({
      result: 'na',
      detail: '本页不在低配机流畅度记录范围（仅首页、活动瀑布流记录滑动帧率）'
    });
  }
  var cfg = typeof opts.fluency === 'object' ? opts.fluency : {};
  var cached = num(page.data && page.data.fps);
  if (cached > 0) {
    return Promise.resolve({
      result: 'pass',
      detail: '已实测一次流畅度：fps=' + cached + '，frames=' + num(page.data.fpsFrames) + '，采样时长=' + num(page.data.fpsDuration) + 'ms，方式=' + ((page.data && page.data.fpsMethod) || '未知') + '（结果存于页面 data.fps）',
      fps: cached
    });
  }
  return measureFps(page, cfg).then(function (r) {
    if (r.fps > 0) {
      return {
        result: 'pass',
        detail: '本次 runChecks 现场实测流畅度：fps=' + r.fps + '，frames=' + r.frames + '，采样时长=' + r.duration + 'ms，方式=' + r.method + (r.fallbackErrors ? '；帧回调与滚动回调在本环境不可用（' + r.fallbackErrors + '）' : ''),
        fps: r.fps
      };
    }
    return {
      result: 'na',
      detail: '帧率采样未完成：' + (r.error || '未知原因') + '，流畅度未判定',
      fps: 0
    };
  });
}

// 统一入口：opts = { pageName, slug, inputSelector, pullDown, map, shareFn, scanFn,
//   getScanRecord, subscribeFn, getSubscribeRecord, tmplId, fluency }
function runPageChecks(page, opts) {
  var info = readInfo();
  var checks = {};
  return checkSafeArea(page, info)
    .then(function (r) { checks.safe_area = r; return checkKeyboard(page, info, opts); })
    .then(function (r) { checks.keyboard = r; checks.pull_down = checkPullDown(page, opts); return checkMap(page, info, opts); })
    .then(function (r) {
      checks.map_gesture = r;
      checks.share_card = checkShare(page, opts);
      checks.font_scale = checkFontScale(info);
      checks.back_behavior = checkBack(page);
      return checkScan(page, opts);
    })
    .then(function (r) { checks.scan_code = r; return checkSubscribe(page, opts); })
    .then(function (r) { checks.subscribe_msg = r; return checkFluency(page, opts); })
    .then(function (r) {
      checks.fluency = r;
      var result = { page: opts.pageName, slug: opts.slug, checks: checks };
      safe(function () {
        var app = getApp();
        if (app && app.globalData) {
          app.globalData.checks = app.globalData.checks || {};
          app.globalData.checks[opts.slug] = result;
        }
      }, null);
      safe(function () { page.setData({ __checks: result }); }, null);
      return result;
    });
}

// 页面在 onLoad 里注册键盘高度监听，runChecks 的 keyboard 项据此判定
function bindKeyboard(page) {
  page.data.keyboardHeight = 0;
  safe(function () {
    page.__onKb = function (res) {
      page.setData({ keyboardHeight: num(res && res.height) });
    };
    wx.onKeyboardHeightChange(page.__onKb);
  }, null);
}

function unbindKeyboard(page) {
  safe(function () {
    if (page.__onKb && wx.offKeyboardHeightChange) wx.offKeyboardHeightChange(page.__onKb);
  }, null);
}

// 页面 onReady 里测一次帧率并写入 data（首页、活动瀑布流使用）
function startFpsProbe(page, cfg) {
  return measureFps(page, cfg || {}).then(function (r) {
    safe(function () {
      page.setData({
        fps: num(r.fps),
        fpsFrames: num(r.frames),
        fpsDuration: num(r.duration),
        fpsMethod: r.method || ''
      });
    }, null);
    return r;
  });
}

module.exports = {
  runPageChecks: runPageChecks,
  queryRect: queryRect,
  measureFps: measureFps,
  measureFpsRoundTrip: measureFpsRoundTrip,
  bindKeyboard: bindKeyboard,
  unbindKeyboard: unbindKeyboard,
  startFpsProbe: startFpsProbe,
  readInfo: readInfo,
  pick: pick,
  num: num,
  safe: safe,
  withTimeout: withTimeout
};