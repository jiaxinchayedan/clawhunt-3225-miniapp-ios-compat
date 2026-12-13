# iOS 机型兼容检查（订单 3225）· 自动化 harness + 矩阵/问题清单生成 + pytest 校验

本目录交付三件事：
1. **harness**（Node + miniprogram-automator）：在微信开发者工具模拟器上逐页采集被测小程序的页面自检结果与截图；
2. **生成器**（Python）：把采集结果汇总成兼容性矩阵（CSV + Markdown）、问题清单、截图清单；
3. **pytest 校验**（4 个测试文件）：机器校验矩阵完整性、截图存在与尺寸、问题清单字段、被测工程 app.json 的 12 页声明。

全部数据为虚构测试数据，交付物中不出现客户企业名称。

## 目录

```
harness/config.json        采集配置：12 页路由、5 类检查项、机型档位、结果映射
harness/collect.js         采集脚本（逐页导航 → 截图 → runChecks）
harness/generate.py        生成矩阵 / 问题清单 / 截图清单 / 机型实测信息
harness/build_stub.py      生成临时桩工程（仅用于打通 harness，不是被测对象）
harness/stub_mini_app/     桩工程（12 页）
fixtures/mini_app/         被测小程序工程（**本单自建的 12 页替身工程**；客户 S3-MINI 小程序 v1 未就绪）
raw/collect-<档位>.json    每次采集的原始结果
harness/mock_pass.js       mock 补齐采集（scanCode / requestSubscribeMessage / chooseMedia + 模拟键盘高度）
raw/mock-<档位>.json      mock 补齐采集的原始结果
matrix/ios_compat_matrix.csv / .md   兼容性矩阵（36 行 = 3 机型 × 12 页面）
matrix/contract.json       契约：12 页名、结果/严重度枚举、页面对接键
matrix/devices.json        机型：标称规格 + 实测 systemInfo
matrix/redact_list.json    屏蔽词
issues/issues.md           问题清单
screenshots/               截图 + manifest.json（逐格登记，缺失写原因）
tests/                     4 个 pytest 文件
conftest.py                pytest 夹具
```

## 运行方法

### 1. 开启自动化端口（用命令行，不要在 Node 里 spawn）

```powershell
& 'C:\Program Files (x86)\Tencent\微信web开发者工具\cli.bat' auto --project '<本目录绝对路径>/fixtures/mini_app' --auto-port 9420 --trust-project
```

成功标志：输出 `√ auto`。

### 2. 采集（一次只采当前模拟器机型）

```powershell
node harness/collect.js --device-label 13 --ws ws://127.0.0.1:9420 --focus-window true
```

- `--device-label`：机型档位（`se` / `13` / `15pm`），由操作者按当前模拟器机型标注；
- `--focus-window true`：**必加**。实测微信开发者工具窗口不在前台时 `mp.screenshot` 会一直挂起，
  该参数在每次截图前用 PowerShell 激活窗口；
- 任何调用 30 秒超时即记录并继续，整轮有总预算 watchdog，超时写盘退出，不会挂死。

### 3. 生成矩阵 / 问题清单 / 截图清单

```powershell
python harness/generate.py
```

### 4. 校验

```powershell
pytest tests/ -v
```

## 机型切换（重要）

`miniprogram-automator` **没有切换模拟器机型的 API**。因此：

- harness 每次运行只采集**当前模拟器机型**，并把 `mp.systemInfo().model` 原样写进矩阵的「设备」列；
- 要覆盖 3 个机型，需在**微信开发者工具顶部机型下拉框手动切换**后重跑第 2 步，分别用
  `--device-label se` / `13` / `15pm`；
- 未采集的机型在矩阵中整行为 `n/a`，notes 写明「未采集 + 需手动切换机型重跑」，**不补通过**；
- 本次三档的机型来源：SE 是按真实规格写入的**自定义机型**（375×667@2x），13 与 15pm 用开发者工具内置预设
  （`iPhone 12/13 (Pro)`、`iPhone 14/15 Pro Max`），都不是真机固件；
- 采集完每档后还要跑一次 `harness/mock_pass.js`（mock 补齐），再统一 `generate.py`。

## 对接点（被测小程序工程需满足的接口约定）

被测对象是 `fixtures/mini_app/`（**本单自建的 12 页替身工程**，客户 S3-MINI 小程序 v1 未就绪）。harness 依赖：

| 对接点 | 约定 |
| --- | --- |
| 路由 | `harness/config.json` 的 `pages[].route` 必须等于被测工程 `app.json` 的 12 个路由 |
| tabBar 页 | `pages[].tab=true` 的页用 `switchTab` 导航，其余用 `navigateTo` |
| 自检接口 | 每页实现 `runChecks()`，返回 `{page, slug, checks:{<key>:{result, detail, ...}}}` |
| 结果取值 | 页面用 `pass` / `fail` / `na`；harness 按 `config.result_map` 归一为 `通过` / `问题` / `n/a` |
| 检查项键 | `config.checks[].source_key` 指向页面返回的键（如 `pull_refresh` → 页面 `pull_down`） |
| 问题态（可选） | 页面实现 `prepareForCheck(checkKey)` 时，harness 才额外截「问题」图；没有则问题条目引用整页截图并写明 |
| 换工程 | 换被测工程只需改 `harness/config.json` 的路由与 `source_key`，矩阵格式不变 |

`fixtures/mini_app` 的 `runChecks()` 会返回 10 个键（两单检查项的超集），本单只取 5 个。

## 证据与限制（请先读这一节）

1. **截图是 CSS 像素，不是真机物理像素。** 实测截图宽高等于 `systemInfo` 的 `windowWidth × windowHeight`
   （例如 390×671），达不到合同承诺的真机物理像素下限（se ≥750×1334、13 ≥1170×2532、15pm ≥1290×2796）。
   `tests/test_screenshots.py` 因此**不断言物理像素达标**，改为断言「截图存在、是合法 PNG、
   宽高与 systemInfo 的 windowWidth/Height 一致」。这是与合同承诺的实质差异，需客户确认。
2. **合同承诺的「关于本机」截图未产出。** 模拟器里没有 iOS「设置 → 通用 → 关于本机」页面，
   无法截取含机型名与系统版本的设备证据图；**本目录不生成任何伪造的「关于本机」截图**。
   设备留痕改用 `mp.systemInfo()` 的 `model` / `system` / `version`（微信版本），写进矩阵与问题清单的设备留痕字段。
3. **无真机**：全部结论来自微信开发者工具模拟器（`platform=devtools`），不是三台真机。
   机型档位：SE 是按真实规格写入的**自定义机型**（375×667@2x），13 与 15pm 用开发者工具内置预设
   （`iPhone 12/13 (Pro)`、`iPhone 14/15 Pro Max`），都不是真机固件。
4. **部分检查项是 mock/模拟验证，不是实测**：`harness/mock_pass.js` 用 `mockWxMethod` 固定
   `scanCode` / `requestSubscribeMessage`（accept/reject/ban）/ `chooseMedia`（配**真实** `wx.compressImage`）的返回值，
   并用**模拟键盘高度 300** 跑键盘遮挡判定。矩阵 notes 与问题清单都标注「mock/模拟验证，非实测」。
   这只证明处理链路能跑通，不等于真机实测通过。
5. **仍为 `n/a` 的检查项**：下拉刷新、地图手势（模拟器不渲染地图瓦片、自动化通道无法触发真实手势）。
6. **判定来源是页面自检，不是人工真机判定**：问题清单中页面未提供的现象/复现步骤/期望/实际/严重度
   由 harness 依判定依据生成，并在条目中标注「待人工确认」，不冒充已核实结论。
7. **被测对象是本单自建的 12 页替身工程**（`fixtures/mini_app/`），客户 S3-MINI 小程序 v1 未就绪。
   问题清单里的 8 条键盘遮挡问题**出在替身工程自身**，不代表客户小程序有同样缺陷；
   客户交付真实包后替换目录、改 `harness/config.json` 重跑即可，矩阵格式不变。

## 本次实测（2026-12-13，微信开发者工具 2.02.2612010 + miniprogram-automator 0.13.0）

每档机型跑一次采集与一次 mock 补齐，机型在开发者工具顶部下拉框手动切换：

```powershell
node harness/collect.js --device-label <se|13|15pm> --ws ws://127.0.0.1:9420 --focus-window true
node harness/mock_pass.js --device-label <se|13|15pm> --ws ws://127.0.0.1:9420
python harness/generate.py
pytest tests/ -q
```

| 项 | 结果 |
| --- | --- |
| 矩阵行数 | 36（3 机型 × 12 页面），三档全部已采集 |
| 机型 | se = `iPhone SE (3rd gen) 自定义`；13 = `iPhone 12/13 (Pro)`；15pm = `iPhone 14/15 Pro Max` |
| 系统 / 微信版本 | iOS 10.0.1（模拟器）/ 微信 8.0.5，36 行版本唯一 |
| 安全区 | 36 通过 |
| 键盘遮挡（mock 模拟键盘高度，非实测） | 10 通过 / 8 问题 / 18 n/a（无输入框的页面） |
| 下拉刷新 | 36 n/a |
| 地图手势 | 36 n/a |
| 分享卡片 | 6 通过 / 30 n/a |
| 整页截图 | 36 张（se 375×667、13 390×844、15pm 410×888 CSS px；15pm 被模拟器自动缩放，比例 0.953） |
| 问题清单 | 8 条（IOS-001…IOS-008），全部为键盘遮挡，全部标注 mock/模拟验证 |
| 关于本机截图 | **未产出**（模拟器无该页面，不伪造） |
| pytest | `16 passed`（0 failed / 0 skipped） |

矩阵「结论」分布：8 行「有问题」、28 行「部分未判定」。
8 条问题分布：SE 4 条（活动详情与报名、会员动态、认证、管家对话），13 与 15pm 各 2 条（会员动态、管家对话）。
