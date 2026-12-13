'use strict';
var checks = require('../../utils/checks.js');
var mock = require('../../utils/mock.js');

var TYPES = ['全部', '专业服务', '技术服务', '设计服务', '供应链', '人力资源'];

Page({
  data: {
    types: TYPES,
    activeType: '全部',
    keyword: '',
    list: mock.RESOURCES,
    searchFocus: false,
    keyboardHeight: 0,
    __checks: null
  },

  onLoad: function () {
    checks.bindKeyboard(this);
  },

  onUnload: function () {
    checks.unbindKeyboard(this);
  },

  applyFilter: function (type, keyword) {
    var list = mock.RESOURCES.filter(function (r) {
      var typeOk = type === '全部' || r.type === type;
      var kw = (keyword || '').trim();
      var kwOk = !kw || r.name.indexOf(kw) >= 0 || r.desc.indexOf(kw) >= 0;
      return typeOk && kwOk;
    });
    this.setData({ list: list });
  },

  onType: function (e) {
    var type = e.currentTarget.dataset.type;
    this.setData({ activeType: type });
    this.applyFilter(type, this.data.keyword);
  },

  onKeyword: function (e) {
    var kw = e.detail.value;
    this.setData({ keyword: kw });
    this.applyFilter(this.data.activeType, kw);
  },

  goDetail: function (e) {
    wx.showToast({ title: '资源详情为占位', icon: 'none' });
  },

  goPublish: function () {
    wx.navigateTo({ url: '/pages/publish/index' });
  },

  goMap: function () {
    wx.navigateTo({ url: '/pages/map/index' });
  },

  runChecks: function () {
    return checks.runPageChecks(this, {
      pageName: '资源大厅',
      slug: 'resources',
      inputSelector: '#res-search',
      focusKey: 'searchFocus'
    });
  }
});