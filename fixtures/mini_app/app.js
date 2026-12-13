'use strict';
// 被测小程序 App 入口。全部数据为虚构测试数据。
App({
  globalData: {
    // 每个页面 runChecks() 的最近一次结果，供 harness 通过 app 上下文读取
    checks: {},
    // 兼容检查用：最近一次扫码 / 订阅消息 / 上传 的原始记录
    records: { scan: null, subscribe: null, upload: null }
  },
  onLaunch: function () {
    try {
      var info = wx.getAppBaseInfo ? wx.getAppBaseInfo() : wx.getSystemInfoSync();
      this.globalData.baseInfo = info;
    } catch (e) {
      this.globalData.baseInfo = null;
    }
  }
});