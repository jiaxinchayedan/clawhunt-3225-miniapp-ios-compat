'use strict';
var checks = require('../../utils/checks.js');

Page({
  data: {
    nickname: '演示会员',
    company: '栖云咨询',
    verified: false,
    nickFocus: false,
    keyboardHeight: 0,
    __checks: null
  },

  onLoad: function () {
    checks.bindKeyboard(this);
  },

  onShow: function () {
    var app = getApp();
    if (app && app.globalData && app.globalData.verified !== undefined) {
      this.setData({ verified: !!app.globalData.verified });
    }
  },

  onUnload: function () {
    checks.unbindKeyboard(this);
  },

  onNickname: function (e) { this.setData({ nickname: e.detail.value }); },
  onCompany: function (e) { this.setData({ company: e.detail.value }); },

  go: function (e) {
    wx.navigateTo({ url: e.currentTarget.dataset.path });
  },

  runChecks: function () {
    return checks.runPageChecks(this, {
      pageName: '我的',
      slug: 'mine',
      inputSelector: '#mine-nick',
      focusKey: 'nickFocus'
    });
  }
});