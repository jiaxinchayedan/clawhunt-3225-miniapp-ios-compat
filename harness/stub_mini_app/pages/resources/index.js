var compat = require('../../utils/compat.js');

Page({
  data: {
    page: '资源大厅',
    slug: 'resources',
    route: 'pages/resources/index',
    hasInput: true,
    hasMap: false,
    pullRefresh: false,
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
      title: '资源大厅 · 会员端（虚构测试数据）',
      path: '/pages/resources/index',
      imageUrl: '/static/share-resources.png'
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
