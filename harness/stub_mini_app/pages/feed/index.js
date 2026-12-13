var compat = require('../../utils/compat.js');

Page({
  data: {
    page: '会员动态',
    slug: 'feed',
    route: 'pages/feed/index',
    hasInput: true,
    hasMap: false,
    pullRefresh: true,
    bottomBar: true,
    safePaddingBottom: 0,
    focusCheck: '',
    items: ['虚构条目 A', '虚构条目 B', '虚构条目 C', '虚构条目 D', '虚构条目 E'],
    checks: null
  },
  onShow: function () {
    this.runChecks();
  },
  onPullDownRefresh: function () {
    this.runChecks();
    wx.stopPullDownRefresh();
  },
  onShareAppMessage: function () {
    return {
      title: '会员动态 · 会员端（虚构测试数据）',
      path: '/pages/feed/index',
      imageUrl: '/static/share-feed.png'
    };
  },
  runChecks: function () {
    var r = compat.run(this.data, this.onShareAppMessage.bind(this));
    this.setData({ checks: r.checks });
    compat.cache(this.data.route, r);
    return r;
  },
  prepareForCheck: function (key) {
    this.setData({ focusCheck: key });
    return key;
  }
});
