'use strict';
var checks = require('../../utils/checks.js');
var mock = require('../../utils/mock.js');

var ENTRIES = [
  { name: '资源大厅', slug: 'resources', path: '/pages/resources/index', tab: true, icon: '🗂' },
  { name: '资源地图', slug: 'map', path: '/pages/map/index', tab: false, icon: '🗺' },
  { name: '发布供需', slug: 'publish', path: '/pages/publish/index', tab: false, icon: '📝' },
  { name: '活动瀑布流', slug: 'events', path: '/pages/events/index', tab: false, icon: '🎪' },
  { name: '活动详情与报名', slug: 'event-detail', path: '/pages/event-detail/index', tab: false, icon: '🎟' },
  { name: '电子票', slug: 'ticket', path: '/pages/ticket/index', tab: false, icon: '🎫' },
  { name: '会员动态', slug: 'feed', path: '/pages/feed/index', tab: false, icon: '💬' },
  { name: '学院', slug: 'academy', path: '/pages/academy/index', tab: false, icon: '🎓' },
  { name: '我的', slug: 'mine', path: '/pages/mine/index', tab: true, icon: '👤' },
  { name: '认证', slug: 'verify', path: '/pages/verify/index', tab: false, icon: '✅' },
  { name: '管家对话', slug: 'steward', path: '/pages/steward/index', tab: false, icon: '🧑‍💼' }
];

Page({
  data: {
    entries: ENTRIES,
    list: mock.RESOURCES.slice(0, 4),
    refreshCount: 0,
    lastRefreshAt: '',
    fps: 0,
    fpsFrames: 0,
    fpsDuration: 0,
    fpsMethod: '',
    keyboardHeight: 0,
    __checks: null
  },

  onLoad: function () {
    checks.bindKeyboard(this);
  },

  onReady: function () {
    checks.startFpsProbe(this, { canvasId: 'fps-canvas', scrollMode: 'page' });
  },

  onPageScroll: function () {
    if (this.__fpsTick) this.__fpsTick();
  },

  onUnload: function () {
    checks.unbindKeyboard(this);
  },

  onPullDownRefresh: function () {
    var self = this;
    var rotated = self.data.list.slice(1).concat(self.data.list.slice(0, 1));
    self.setData({
      list: rotated,
      refreshCount: self.data.refreshCount + 1,
      lastRefreshAt: new Date().toLocaleTimeString()
    });
    setTimeout(function () {
      wx.stopPullDownRefresh();
    }, 300);
  },

  measureNow: function () {
    var self = this;
    checks.startFpsProbe(self, { canvasId: 'fps-canvas', scrollMode: 'page' }).then(function (r) {
      wx.showToast({ title: 'fps ' + r.fps, icon: 'none' });
    });
  },

  selfCheck: function () {
    var self = this;
    this.runChecks().then(function (r) {
      wx.showToast({ title: r.slug + ' 自检完成', icon: 'none' });
      console.log('[runChecks]', JSON.stringify(r));
      self.setData({ __checks: r });
    });
  },

  goEntry: function (e) {
    var path = e.currentTarget.dataset.path;
    var tab = e.currentTarget.dataset.tab;
    if (tab) {
      wx.switchTab({ url: path });
    } else {
      wx.navigateTo({ url: path });
    }
  },

  runChecks: function () {
    return checks.runPageChecks(this, {
      pageName: '首页',
      slug: 'home',
      pullDown: true,
      fluency: { canvasId: 'fps-canvas', scrollMode: 'page' }
    });
  }
});