'use strict';
var checks = require('../../utils/checks.js');
var mock = require('../../utils/mock.js');

// 由票码生成 12x12 的伪二维码格子（纯本地渲染，无外链图片）
function buildCodeCells(code) {
  var cells = [];
  var seed = 0;
  for (var i = 0; i < code.length; i++) seed = (seed * 31 + code.charCodeAt(i)) % 100000;
  for (var j = 0; j < 144; j++) {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    cells.push({ i: j, on: (seed >> 8) % 2 === 0 ? 1 : 0 });
  }
  return cells;
}

Page({
  data: {
    ticket: {
      id: 'e1',
      title: mock.EVENTS[0].title,
      date: mock.EVENTS[0].date,
      place: mock.EVENTS[0].place,
      code: 'TK-2026-0001'
    },
    codeCells: buildCodeCells('TK-2026-0001'),
    checkedIn: false,
    checkinText: '未签到',
    scanText: '',
    scanRecord: null,
    shareTitle: '',
    keyboardHeight: 0,
    __checks: null
  },

  onLoad: function (query) {
    checks.bindKeyboard(this);
    var id = query && query.id;
    var ev = mock.EVENTS.filter(function (x) { return x.id === id; })[0];
    if (ev) {
      this.setData({
        'ticket.title': ev.title,
        'ticket.date': ev.date,
        'ticket.place': ev.place,
        'ticket.id': ev.id
      });
    }
  },

  onUnload: function () {
    checks.unbindKeyboard(this);
  },

  // wx.scanCode 桩：成功走签到，失败（模拟器无摄像头 / 用户取消）走可判定失败分支
  doScan: function () {
    var self = this;
    return new Promise(function (resolve) {
      wx.scanCode({
        onlyFromCamera: false,
        scanType: ['qrCode'],
        success: function (res) {
          var rec = { ok: true, rawData: (res && res.rawData) || '', errMsg: '' };
          self.setData({
            scanRecord: rec,
            checkedIn: true,
            checkinText: '已签到',
            scanText: '成功，rawData=' + rec.rawData
          });
          var app = getApp();
          if (app && app.globalData) app.globalData.records.scan = rec;
          resolve(rec);
        },
        fail: function (err) {
          var rec = { ok: false, rawData: '', errMsg: (err && err.errMsg) || 'unknown' };
          self.setData({
            scanRecord: rec,
            checkedIn: false,
            checkinText: '签到失败',
            scanText: '失败：' + rec.errMsg
          });
          var app = getApp();
          if (app && app.globalData) app.globalData.records.scan = rec;
          resolve(rec);
        }
      });
    });
  },

  onScan: function () {
    this.doScan();
  },

  getScanRecord: function () {
    return this.data.scanRecord;
  },

  onShareAppMessage: function () {
    var share = {
      title: '【电子票】' + this.data.ticket.title,
      path: '/pages/ticket/index?id=' + this.data.ticket.id,
      imageUrl: '/assets/share-ticket.png'
    };
    this.setData({ shareTitle: share.title });
    return share;
  },

  runChecks: function () {
    var self = this;
    return checks.runPageChecks(this, {
      pageName: '电子票',
      slug: 'ticket',
      shareFn: function () { return self.onShareAppMessage(); },
      scanFn: function () { return self.doScan(); },
      getScanRecord: function () { return self.getScanRecord(); }
    });
  }
});