'use strict';
var checks = require('../../utils/checks.js');

Page({
  data: {
    company: '',
    creditCode: '',
    contact: '',
    note: '',
    noteFocus: false,
    submitText: '',
    uploadText: '',
    uploadRecord: null,
    keyboardHeight: 0,
    __checks: null
  },

  onLoad: function () {
    checks.bindKeyboard(this);
  },

  onUnload: function () {
    checks.unbindKeyboard(this);
  },

  onCompany: function (e) { this.setData({ company: e.detail.value }); },
  onCode: function (e) { this.setData({ creditCode: e.detail.value }); },
  onContact: function (e) { this.setData({ contact: e.detail.value }); },
  onNote: function (e) { this.setData({ note: e.detail.value }); },

  onSubmit: function () {
    if (!this.data.company) {
      wx.showToast({ title: '请填写企业名称', icon: 'none' });
      return;
    }
    var app = getApp();
    if (app && app.globalData) app.globalData.verified = true;
    this.setData({ submitText: '已提交（本地 mock）：' + new Date().toLocaleTimeString() });
  },

  // 图片上传与压缩（安卓检查项）：选图 -> wx.compressImage -> 记录结果；失败分支可判定
  onUpload: function () {
    var self = this;
    wx.chooseMedia({
      count: 1,
      mediaType: ['image'],
      sizeType: ['original'],
      success: function (res) {
        var file = res.tempFiles && res.tempFiles[0];
        if (!file) {
          self.setData({ uploadText: '失败：未取到文件' });
          return;
        }
        wx.compressImage({
          src: file.tempFilePath,
          quality: 60,
          success: function (c) {
            var rec = { ok: true, size: file.size, compressed: c.tempFilePath };
            self.setData({ uploadRecord: rec, uploadText: '已压缩：原 ' + file.size + ' 字节 -> ' + c.tempFilePath });
            var app = getApp();
            if (app && app.globalData) app.globalData.records.upload = rec;
          },
          fail: function (err) {
            var rec = { ok: false, errMsg: (err && err.errMsg) || 'unknown' };
            self.setData({ uploadRecord: rec, uploadText: '压缩失败：' + rec.errMsg });
            var app = getApp();
            if (app && app.globalData) app.globalData.records.upload = rec;
          }
        });
      },
      fail: function (err) {
        var rec = { ok: false, errMsg: (err && err.errMsg) || 'unknown' };
        self.setData({ uploadRecord: rec, uploadText: '选图失败：' + rec.errMsg });
        var app = getApp();
        if (app && app.globalData) app.globalData.records.upload = rec;
      }
    });
  },

  runChecks: function () {
    return checks.runPageChecks(this, {
      pageName: '认证',
      slug: 'verify',
      inputSelector: '#vf-note',
      focusKey: 'noteFocus'
    });
  }
});