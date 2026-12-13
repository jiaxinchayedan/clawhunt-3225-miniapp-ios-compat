// 桩页面自检工具：只做「页面自身几何 + 分享返回值」这类可在模拟器内真实计算的自检。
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
