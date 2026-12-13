'use strict';
var checks = require('../../utils/checks.js');
var mock = require('../../utils/mock.js');

var CATEGORIES = ['全部', '入门', '运营'];

Page({
  data: {
    categories: CATEGORIES,
    activeCategory: '全部',
    list: mock.COURSES,
    keyboardHeight: 0,
    __checks: null
  },

  onLoad: function () {
    checks.bindKeyboard(this);
  },

  onUnload: function () {
    checks.unbindKeyboard(this);
  },

  onCategory: function (e) {
    var cat = e.currentTarget.dataset.cat;
    var list = cat === '全部' ? mock.COURSES : mock.COURSES.filter(function (c) { return c.category === cat; });
    this.setData({ activeCategory: cat, list: list });
  },

  onCourse: function () {
    wx.showToast({ title: '课程播放为占位', icon: 'none' });
  },

  runChecks: function () {
    return checks.runPageChecks(this, {
      pageName: '学院',
      slug: 'academy'
    });
  }
});