'use strict';
var checks = require('../../utils/checks.js');
var mock = require('../../utils/mock.js');

var seq = 0;
function mid() { seq += 1; return 'm' + seq; }

Page({
  data: {
    messages: [
      { id: mid(), self: false, text: '您好，我是会员管家（虚构演示）。需要对接资源或报名活动都可以问我。', time: '刚刚' }
    ],
    draft: '',
    draftFocus: false,
    toView: '',
    keyboardHeight: 0,
    __checks: null
  },

  onLoad: function () {
    checks.bindKeyboard(this);
  },

  onUnload: function () {
    checks.unbindKeyboard(this);
  },

  onDraft: function (e) { this.setData({ draft: e.detail.value }); },

  push: function (self, text) {
    var id = mid();
    var list = this.data.messages.concat([{ id: id, self: self, text: text, time: new Date().toLocaleTimeString() }]);
    this.setData({ messages: list, toView: id });
  },

  onSend: function () {
    var text = (this.data.draft || '').trim();
    if (!text) return;
    var self = this;
    this.push(true, text);
    this.setData({ draft: '' });
    setTimeout(function () {
      var reply = mock.STEWARD_REPLIES[self.data.messages.length % mock.STEWARD_REPLIES.length];
      self.push(false, reply);
    }, 300);
  },

  onQuick: function () {
    this.setData({ draft: '帮我找一家能做合同审阅的服务商' });
  },

  runChecks: function () {
    return checks.runPageChecks(this, {
      pageName: '管家对话',
      slug: 'steward',
      inputSelector: '#st-input',
      focusKey: 'draftFocus'
    });
  }
});