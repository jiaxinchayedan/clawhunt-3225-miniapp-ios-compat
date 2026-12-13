'use strict';
var checks = require('../../utils/checks.js');
var mock = require('../../utils/mock.js');

function split(list) {
  var left = [];
  var right = [];
  var lh = 0;
  var rh = 0;
  list.forEach(function (it) {
    if (lh <= rh) { left.push(it); lh += it.height; } else { right.push(it); rh += it.height; }
  });
  return { leftCol: left, rightCol: right };
}

Page({
  data: {
    leftCol: split(mock.EVENTS).leftCol,
    rightCol: split(mock.EVENTS).rightCol,
    refreshCount: 0,
    lastRefreshAt: '',
    scrollCount: 0,
    scrollTop: 0,
    fps: 0,
    fpsFrames: 0,
    fpsDuration: 0,
    fpsMethod: '',
    keyboardHeight: 0,
    __checks: null
  },

  onReady: function () {
    checks.startFpsProbe(this, { canvasId: 'fps-canvas', scrollMode: 'scrollview' });
  },

  onScroll: function () {
    if (this.__fpsTick) this.__fpsTick();
    this.setData({ scrollCount: this.data.scrollCount + 1 });
  },

  measureNow: function () {
    checks.startFpsProbe(this, { canvasId: 'fps-canvas', scrollMode: 'scrollview' }).then(function (r) {
      wx.showToast({ title: 'fps ' + r.fps, icon: 'none' });
    });
  },

  onPullDownRefresh: function () {
    var self = this;
    var order = mock.EVENTS.slice(1).concat(mock.EVENTS.slice(0, 1));
    var cols = split(order);
    self.setData({
      leftCol: cols.leftCol,
      rightCol: cols.rightCol,
      refreshCount: self.data.refreshCount + 1,
      lastRefreshAt: new Date().toLocaleTimeString()
    });
    setTimeout(function () { wx.stopPullDownRefresh(); }, 300);
  },

  goDetail: function (e) {
    wx.navigateTo({ url: '/pages/event-detail/index?id=' + e.currentTarget.dataset.id });
  },

  runChecks: function () {
    return checks.runPageChecks(this, {
      pageName: '活动瀑布流',
      slug: 'events',
      pullDown: true,
      fluency: { canvasId: 'fps-canvas', scrollMode: 'scrollview' }
    });
  }
});