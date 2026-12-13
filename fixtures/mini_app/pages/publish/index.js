'use strict';
var checks = require('../../utils/checks.js');

var TYPES = ['找资源', '找合作', '找场地', '招人', '其他'];

Page({
  data: {
    types: TYPES,
    typeIndex: 0,
    title: '',
    desc: '',
    budget: '',
    submitted: false,
    submittedAt: '',
    descFocus: false,
    keyboardHeight: 0,
    __checks: null
  },

  onLoad: function () {
    checks.bindKeyboard(this);
  },

  onUnload: function () {
    checks.unbindKeyboard(this);
  },

  onTitle: function (e) { this.setData({ title: e.detail.value }); },
  onDesc: function (e) { this.setData({ desc: e.detail.value }); },
  onBudget: function (e) { this.setData({ budget: e.detail.value }); },
  onType: function (e) { this.setData({ typeIndex: Number(e.detail.value) }); },

  onSubmit: function () {
    if (!this.data.title) {
      wx.showToast({ title: '请先填写标题', icon: 'none' });
      return;
    }
    this.setData({ submitted: true, submittedAt: new Date().toLocaleTimeString() });
    wx.showToast({ title: '已提交（mock）', icon: 'none' });
  },

  onReset: function () {
    this.setData({ title: '', desc: '', budget: '', typeIndex: 0, submitted: false });
  },

  runChecks: function () {
    return checks.runPageChecks(this, {
      pageName: '发布供需',
      slug: 'publish',
      inputSelector: '#pub-desc',
      focusKey: 'descFocus'
    });
  }
});