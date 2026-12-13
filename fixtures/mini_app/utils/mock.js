'use strict';
// 全部为虚构测试数据，不对应任何真实企业、个人、活动或金额。

var RESOURCES = [
  { id: 'r1', name: '栖云咨询 · 法务顾问', type: '专业服务', city: '杭州', price: '面议', desc: '提供合同审阅与合规体检，支持线上预约。' },
  { id: 'r2', name: '禾木科技 · 云资源代办', type: '技术服务', city: '上海', price: '3000 分/次', desc: '资源开通、备案协助与成本巡检。' },
  { id: 'r3', name: '青梧设计 · 品牌视觉', type: '设计服务', city: '深圳', price: '面议', desc: '品牌手册、展会物料与数字展厅设计。' },
  { id: 'r4', name: '朔风物流 · 同城配送', type: '供应链', city: '广州', price: '1200 分/单', desc: '同城当日达，支持批量结算。' },
  { id: 'r5', name: '澄川财税 · 代理记账', type: '专业服务', city: '成都', price: '面议', desc: '小微企业账务托管与税务申报。' },
  { id: 'r6', name: '陌上人力 · 招聘外包', type: '人力资源', city: '南京', price: '面议', desc: '岗位寻访、面试代筛与入职跟进。' }
];

var MAP_POINTS = [
  { id: 'm1', latitude: 30.2741, longitude: 120.1551, title: '栖云咨询', callout: '专业服务 · 1.2km' },
  { id: 'm2', latitude: 30.2601, longitude: 120.1701, title: '禾木科技', callout: '技术服务 · 2.8km' },
  { id: 'm3', latitude: 30.2881, longitude: 120.1321, title: '青梧设计', callout: '设计服务 · 3.5km' }
];

var EVENTS = [
  { id: 'e1', title: '春季产业对接会', date: '2026-03-18 14:00', place: 'A 座 3 层多功能厅', fee: '免费', joined: 42, cover: '#2f6bff', height: 220 },
  { id: 'e2', title: '出海合规闭门研讨', date: '2026-03-25 19:30', place: '线上直播', fee: '99 分', joined: 17, cover: '#12b886', height: 160 },
  { id: 'e3', title: '会员企业开放日', date: '2026-04-02 10:00', place: 'B 座 1 层路演区', fee: '免费', joined: 88, cover: '#f76707', height: 260 },
  { id: 'e4', title: '融资路演第 7 期', date: '2026-04-11 15:00', place: 'A 座 5 层会议厅', fee: '免费', joined: 31, cover: '#ae3ec9', height: 180 },
  { id: 'e5', title: '财税新政解读', date: '2026-04-16 20:00', place: '线上直播', fee: '免费', joined: 120, cover: '#1098ad', height: 200 },
  { id: 'e6', title: '供应链撮合专场', date: '2026-04-22 14:30', place: 'B 座 2 层洽谈区', fee: '免费', joined: 26, cover: '#e03131', height: 240 }
];

var FEED = [
  { id: 'f1', author: '栖云咨询', time: '10 分钟前', content: '整理了一份合同审阅清单，共 18 项，需要的会员企业可以在评论区留言。', likes: 12 },
  { id: 'f2', author: '禾木科技', time: '1 小时前', content: '本周完成 3 家会员企业的云资源成本巡检，平均节省 12%。', likes: 8 },
  { id: 'f3', author: '青梧设计', time: '昨天', content: '新的品牌手册模板已上传学院，欢迎取用。', likes: 21 }
];

var COURSES = [
  { id: 'c1', title: '会员企业入驻流程', duration: '12 分钟', category: '入门' },
  { id: 'c2', title: '如何发布一条有效供需', duration: '8 分钟', category: '运营' },
  { id: 'c3', title: '活动报名与签到', duration: '6 分钟', category: '入门' },
  { id: 'c4', title: '资源对接的跟进节奏', duration: '15 分钟', category: '运营' }
];

var STEWARD_REPLIES = [
  '收到，我帮您查一下资源库里匹配的企业。',
  '已为您预约本周四下午的洽谈时段，确认后会通过订阅消息通知您。',
  '这个问题我记录到工单里，稍后由顾问跟进。'
];

module.exports = {
  RESOURCES: RESOURCES,
  MAP_POINTS: MAP_POINTS,
  EVENTS: EVENTS,
  FEED: FEED,
  COURSES: COURSES,
  STEWARD_REPLIES: STEWARD_REPLIES
};