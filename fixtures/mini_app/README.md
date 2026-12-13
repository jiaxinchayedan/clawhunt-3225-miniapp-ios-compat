# 被测小程序工程（12 页兼容性夹具）

本工程是为 iOS（3225）与安卓（3223）机型兼容检查提供的**可导入微信开发者工具的被测小程序**，
同时覆盖两单检查项的超集。全部数据（人名、企业名、活动名、金额）均为虚构，不含任何客户企业名称。

## 导入

- 微信开发者工具 → 导入项目 → 目录选择本目录（`fixtures/mini_app`）
- AppID 使用测试号 `touristappid`（`project.config.json` 已写好）
- 不依赖任何付费插件，不引用任何外链资源（贴图全部为本地文件 / 纯色 / emoji）

## 12 个页面

| 中文页名（data-page） | slug（data-page-slug） | 路径 |
| --- | --- | --- |
| 首页 | home | pages/home/index |
| 资源大厅 | resources | pages/resources/index |
| 资源地图 | map | pages/map/index |
| 发布供需 | publish | pages/publish/index |
| 活动瀑布流 | events | pages/events/index |
| 活动详情与报名 | event-detail | pages/event-detail/index |
| 电子票 | ticket | pages/ticket/index |
| 会员动态 | feed | pages/feed/index |
| 学院 | academy | pages/academy/index |
| 我的 | mine | pages/mine/index |
| 认证 | verify | pages/verify/index |
| 管家对话 | steward | pages/steward/index |

tabBar 为「首页 / 资源大厅 / 我的」，其余 9 页从首页入口或「我的」进入。

## 自检接口 runChecks()

每页都实现了 `runChecks()`，返回可直接 `JSON.stringify` 的纯 JSON：

```json
{
  "page": "首页",
  "slug": "home",
  "checks": {
    "safe_area": { "result": "pass|fail|na", "detail": "...", "insets": { "top": 0, "bottom": 0 } },
    "keyboard": { "result": "...", "detail": "...", "input_rect": null, "has_input": false },
    "pull_down": { "result": "...", "detail": "..." },
    "map_gesture": { "result": "...", "detail": "..." },
    "share_card": { "result": "...", "detail": "...", "share_title": "" },
    "font_scale": { "result": "...", "detail": "...", "font_size": 0 },
    "back_behavior": { "result": "...", "detail": "..." },
    "scan_code": { "result": "...", "detail": "..." },
    "subscribe_msg": { "result": "...", "detail": "..." },
    "fluency": { "result": "...", "detail": "...", "fps": 0 }
  }
}
```

- `result` 只能是 `pass` / `fail` / `na`
- 不适用的项一律 `na`，并在 `detail` 写明原因
- 所有数值都来自真实 API（`wx.getWindowInfo` / `wx.getAppBaseInfo` / `wx.getSystemInfoSync` /
  `wx.createSelectorQuery` / `wx.requestAnimationFrame` / `wx.onKeyboardHeightChange`），没有写死假数据
- 结果同时写入 `getApp().globalData.checks[slug]` 与页面 `data.__checks`

### 各项的实现方式

| 检查项 | 实现 |
| --- | --- |
| safe_area | `wx.getWindowInfo().safeArea` 计算 insets，再用选择器取 `.page-root` 矩形判定是否越入状态栏 |
| keyboard | `wx.onKeyboardHeightChange` 记录键盘高度 + 选择器取输入框矩形比较；键盘高度为 0 时判 `na` |
| pull_down | 页面 json 声明 `enablePullDownRefresh`，`onPullDownRefresh` 累加 `refreshCount` / `lastRefreshAt` 并重排列表 |
| map_gesture | `<map>` 组件 + `bindregionchange` 记录缩放与回调次数，选择器确认渲染尺寸 |
| share_card | 直接调用本页 `onShareAppMessage()`，校验 title / path / imageUrl 完整 |
| font_scale | `wx.getAppBaseInfo().fontSize` / `fontSizeScaleFactor` / `setting` 原样上报 |
| back_behavior | `getCurrentPages()` 栈深度；栈底页判 `na` |
| scan_code | 调 `wx.scanCode`，成功写签到状态，失败（模拟器无摄像头）走失败分支并记录 `errMsg` |
| subscribe_msg | 调 `wx.requestSubscribeMessage`，模板 ID 取页面常量 `SUBSCRIBE_TMPL_ID`，记录 accept/reject/ban |
| fluency | `wx.requestAnimationFrame` 采样 600ms 统计帧率，写入 `data.fps` |

## 对接点（依赖 S3-MINI，先用 mock）

- 资源 / 活动 / 动态 / 课程数据：`utils/mock.js`
- 报名、发布、认证提交：仅本地 mock，不请求任何后端
- 订阅消息模板 ID：`pages/event-detail/index.js` 的 `SUBSCRIBE_TMPL_ID` 常量
- 分享图：`assets/share-event.png`、`assets/share-ticket.png`（本地生成的纯色占位图）

## 自动化调用方式（实测确认）

### 最终确认：使用 `page.callMethod('runChecks')`

`page.callMethod('runChecks')` 在本环境**实测可用**，12 个页面全部返回可直接 `JSON.stringify` 的合法 JSON，
未出现超时，因此**不需要**回退到 `mp.evaluate()`。

```js
const base = 'C:/minicode/clawhunt/tmp/automator/node_modules/miniprogram-automator/out/';
const Connection = require(base + 'Connection').default;
const MiniProgram = require(base + 'MiniProgram').default;
const conn = await Connection.create('ws://127.0.0.1:<auto-port>');
const mp = new MiniProgram(conn);
const page = await mp.currentPage();
const result = await page.callMethod('runChecks');   // 纯 JSON
await conn.dispose();
```

开启自动化端口：

```powershell
& 'C:\Program Files (x86)\Tencent\微信web开发者工具\cli.bat' auto --project '<mini_app 绝对路径>' --auto-port 9420 --trust-project
```

### 导航注意事项

- 自动化通道下 `wx.navigateTo` 不稳定：页面能进栈，但 success/fail 回调经常不触发，偶发超时。
  建议先 `reLaunch` 到首页再 `navigateTo` 目标页；若 3~5 秒内 `getCurrentPages()` 末页路由仍不是目标页，
  回退为 `reLaunch` 目标页。
- 通过 `reLaunch` 进入的页面是**栈底页**，`back_behavior` 会判 `na`（无返回目标）；
  用 `navigateTo` 进入的页面栈深度为 2，`back_behavior` 判 `pass`。
- tabBar 页（首页 / 资源大厅 / 我的）用 `switchTab` 进入。

### 本环境下的限制（会体现为 na，并在 detail 写明原因）

| 检查项 | 现象 | 结论 |
| --- | --- | --- |
| keyboard | `runChecks` 会用 `focus` 属性程序化聚焦输入框并读取 `wx.onKeyboardHeightChange`，但模拟器不弹键盘（高度恒为 0） | `na`，仍返回真实 `input_rect` |
| pull_down | 自动化通道无法模拟下拉手势，`onPullDownRefresh` 未被触发（`refreshCount=0`） | `na`；手动下拉后即 `pass` |
| scan_code | `wx.scanCode` 在自动化通道内 3 秒不返回（模拟器无摄像头），失败分支可判定并写入 `data.scanRecord` | `na`，detail 含原始 errMsg |
| subscribe_msg | `wx.requestSubscribeMessage` 返回 `fail can only be invoked by user TAP gesture` | `na`，detail 含原始 errMsg 与模板 ID |
| fluency | 本运行时**没有** `wx.requestAnimationFrame`（`typeof` 为 undefined）；改用 `type=2d` canvas 节点的 `requestAnimationFrame` 实测，失败再回退到滚动回调计数与 setData+选择器查询渲染往返折算 | 视实测结果 `pass` 或 `na` |
| font_scale | 字段名是 `wx.getAppBaseInfo().fontSizeSetting`（不是 `fontSize`） | `pass`，真实上报 |

### 实测返回样例（DevTools 模拟器 iPhone 12/13 (Pro) 档位，SDKVersion 3.5.8）

首页：

```json
{
  "page": "首页",
  "slug": "home",
  "checks": {
    "safe_area": { "result": "pass", "detail": "window=390x671，screenHeight=844，safeArea={top:47,left:0,right:390,bottom:810,width:390,height:763}，insets top=47 bottom=34 ...", "insets": { "top": 47, "bottom": 34, "left": 0, "right": 0 } },
    "keyboard": { "result": "na", "detail": "本页没有输入框，键盘遮挡检查不适用", "input_rect": null, "has_input": false },
    "pull_down": { "result": "na", "detail": "页面 json 已声明 enablePullDownRefresh=true ... 尚未触发（refreshCount=0）" },
    "map_gesture": { "result": "na", "detail": "本页没有 map 组件，地图手势检查不适用" },
    "share_card": { "result": "na", "detail": "本页未实现 onShareAppMessage，分享卡片检查不适用" },
    "font_scale": { "result": "pass", "detail": "系统字体大小 wx.getAppBaseInfo().fontSizeSetting=16，fontSizeScaleFactor=0.93 ...", "font_size": 16 },
    "back_behavior": { "result": "na", "detail": "本页是页面栈底页面（stack=1）..." },
    "scan_code": { "result": "na", "detail": "本页没有扫码签到入口，扫码检查不适用" },
    "subscribe_msg": { "result": "na", "detail": "本页没有订阅消息授权入口，订阅消息检查不适用" },
    "fluency": { "result": "pass", "detail": "已实测一次流畅度：fps=34，frames=21，采样时长=626ms，方式=canvas 2d requestAnimationFrame", "fps": 34 }
  }
}
```

电子票：

```json
{
  "page": "电子票",
  "slug": "ticket",
  "checks": {
    "safe_area": { "result": "pass", "detail": "window=390x671，screenHeight=844 ... insets top=47 bottom=34，根节点 top=12 height=753 ...", "insets": { "top": 47, "bottom": 34, "left": 0, "right": 0 } },
    "keyboard": { "result": "na", "detail": "本页没有输入框，键盘遮挡检查不适用", "input_rect": null, "has_input": false },
    "pull_down": { "result": "na", "detail": "本页未启用 enablePullDownRefresh，下拉刷新检查不适用" },
    "map_gesture": { "result": "na", "detail": "本页没有 map 组件，地图手势检查不适用" },
    "share_card": { "result": "pass", "detail": "onShareAppMessage 返回 title=【电子票】春季产业对接会，path=/pages/ticket/index?id=e1，imageUrl=/assets/share-ticket.png（本地资源，未外链）", "share_title": "【电子票】春季产业对接会" },
    "font_scale": { "result": "pass", "detail": "系统字体大小 wx.getAppBaseInfo().fontSizeSetting=16 ...", "font_size": 16 },
    "back_behavior": { "result": "pass", "detail": "页面栈深度=2，本页未拦截返回 ..." },
    "scan_code": { "result": "na", "detail": "已调用 wx.scanCode 并进入失败分支，errMsg=wx.scanCode 在自动化通道内 3s 未返回；模拟器无摄像头 ... 需真机验证签到", "err_msg": "wx.scanCode 在自动化通道内 3s 未返回" },
    "subscribe_msg": { "result": "na", "detail": "本页没有订阅消息授权入口，订阅消息检查不适用" },
    "fluency": { "result": "na", "detail": "本页不在低配机流畅度记录范围（仅首页、活动瀑布流记录滑动帧率）" }
  }
}
```

### 未在模拟器中验证到的交互（需真机或手动操作）

- 下拉刷新的实际手势触发（首页 / 活动瀑布流 / 会员动态）
- 键盘弹出后的遮挡判定（需真机键盘或手动点击输入框）
- 扫码签到（需真机摄像头）
- 订阅消息授权弹窗的 accept / reject / ban（需用户点击手势）
- 地图缩放拖动的真实手势（组件已渲染并回调 `bindregionchange`，手势本身需手动或真机）
- 图片上传与压缩（认证页 `wx.chooseMedia` + `wx.compressImage`），结果记录在 `getApp().globalData.records.upload`