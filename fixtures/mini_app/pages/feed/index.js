'use strict';
var checks = require('../../utils/checks.js');
var mock = require('../../utils/mock.js');

Page({
  data: {
    list: mock.FEED,
    comment: '',
    commentFocus: false,
    refreshCount: 0,
    lastRefreshAt: '',
    keyboardHeight: 0,
    __checks: null
  },

  onLoad: function () {
    checks.bindKeyboard(this);
  },

  onUnload: function () {
    checks.unbindKeyboard(this);
  },

  onComment: function (e) { this.setData({ comment: e.detail.value }); },

  onSend: function () {
    var text = (this.data.comment || '').trim();
    if (!text) return;
    var item = { id: 'f' + (this.data.list.length + 1), author: '我（虚构）', time: '刚刚', content: text, likes: 0 };
    this.setData({ list: [item].concat(this.data.list), comment: '' });
  },

  onLike: function (e) {
    var id = e.currentTarget.dataset.id;
    var list = this.data.list.map(function (it) {
      return it.id === id ? Object.assign({}, it, { likes: it.likes + 1 }) : it;
    });
    this.setData({ list: list });
  },

  onPullDownRefresh: function () {
    var self = this;
    var rotated = self.data.list.slice(1).concat(self.data.list.slice(0, 1));
    self.setData({
      list: rotated,
      refreshCount: self.data.refreshCount + 1,
      lastRefreshAt: new Date().toLocaleTimeString()
    });
    setTimeout(function () { wx.stopPullDownRefresh(); }, 300);
  },

  runChecks: function () {
    return checks.runPageChecks(this, {
      pageName: '会员动态',
      slug: 'feed',
      inputSelector: '#feed-comment',
      focusKey: 'commentFocus',
      pullDown: true
    });
  }
});