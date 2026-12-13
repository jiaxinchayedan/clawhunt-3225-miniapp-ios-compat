'use strict';
var checks = require('../../utils/checks.js');
var mock = require('../../utils/mock.js');

// 订阅消息模板 ID：页面常量（真实环境替换为客户模板 ID）
var SUBSCRIBE_TMPL_ID = 'MOCK_TMPL_0000000000000000';

Page({
  data: {
    event: mock.EVENTS[0],
    joined: false,
    contact: '',
    contactFocus: false,
    tmplId: SUBSCRIBE_TMPL_ID,
    subscribeText: '',
    subscribeRecord: null,
    shareTitle: '',
    keyboardHeight: 0,
    __checks: null
  },

  onLoad: function (query) {
    checks.bindKeyboard(this);
    var id = query && query.id;
    var ev = mock.EVENTS.filter(function (x) { return x.id === id; })[0] || mock.EVENTS[0];
    this.setData({ event: ev });
  },

  onUnload: function () {
    checks.unbindKeyboard(this);
  },

  onContact: function (e) { this.setData({ contact: e.detail.value }); },

  onJoin: function () {
    if (this.data.joined) return;
    this.setData({ joined: true });
    wx.showToast({ title: '报名成功（mock）', icon: 'none' });
  },

  goTicket: function () {
    wx.navigateTo({ url: '/pages/ticket/index?id=' + this.data.event.id });
  },

  requestSubscribe: function () {
    var self = this;
    return new Promise(function (resolve) {
      wx.requestSubscribeMessage({
        tmplIds: [SUBSCRIBE_TMPL_ID],
        success: function (res) {
          var r = res || {};
          var status = r[SUBSCRIBE_TMPL_ID] || 'unknown';
          var rec = { ok: true, result: r, status: status };
          self.setData({
            subscribeRecord: rec,
            subscribeText: '模板 ' + SUBSCRIBE_TMPL_ID + ' -> ' + status
          });
          var app = getApp();
          if (app && app.globalData) app.globalData.records.subscribe = rec;
          resolve(rec);
        },
        fail: function (err) {
          var rec = { ok: false, errMsg: (err && err.errMsg) || 'unknown' };
          self.setData({ subscribeRecord: rec, subscribeText: '失败：' + rec.errMsg });
          var app = getApp();
          if (app && app.globalData) app.globalData.records.subscribe = rec;
          resolve(rec);
        }
      });
    });
  },

  onSubscribe: function () {
    this.requestSubscribe();
  },

  getSubscribeRecord: function () {
    return this.data.subscribeRecord;
  },

  onShareAppMessage: function () {
    var ev = this.data.event;
    var share = {
      title: '【会员活动】' + ev.title + ' 报名开启',
      path: '/pages/event-detail/index?id=' + ev.id,
      imageUrl: '/assets/share-event.png'
    };
    this.setData({ shareTitle: share.title });
    return share;
  },

  runChecks: function () {
    var self = this;
    return checks.runPageChecks(this, {
      pageName: '活动详情与报名',
      slug: 'event-detail',
      inputSelector: '#ed-contact',
      focusKey: 'contactFocus',
      shareFn: function () { return self.onShareAppMessage(); },
      subscribeFn: function () { return self.requestSubscribe(); },
      getSubscribeRecord: function () { return self.getSubscribeRecord(); },
      tmplId: SUBSCRIBE_TMPL_ID
    });
  }
});