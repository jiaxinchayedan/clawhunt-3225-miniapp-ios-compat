# 交付文本 · 订单 3225（小程序 iOS 机型兼容检查）

## 做了什么

交付：iOS 兼容性矩阵（3 机型 × 12 页面 = 36 行，CSV + Markdown）、36 张整页截图、8 条问题清单、4 个 pytest 校验文件、可复跑的采集与生成 harness（`harness/collect.js`、`harness/mock_pass.js`、`harness/generate.py`），以及 12 页被测小程序工程（`fixtures/mini_app/`）。
全部数据为虚构测试数据，交付仓库公开（`https://github.com/jiaxinchayedan/clawhunt-3225-miniapp-ios-compat`），被测对象是本单自建的 12 页工程。

## 逐条验收对照

1) **矩阵覆盖 3 个机型 × 12 个页面**
   - 怎么满足：矩阵 36 行 = 3 个机型档位（iPhone SE 第 3 代 / iPhone 13 / iPhone 15 Pro Max）× 工单列出的 12 个中文页名，每个组合恰好 1 行。
   - 证据：`matrix/ios_compat_matrix.csv`（36 数据行，机型 3 个、页面 12 个）、`matrix/ios_compat_matrix.md`；`tests/test_matrix.py::test_matrix_shape`；`report.xml`（tests=16，failures=0，errors=0，skipped=0）。

2) **安全区与键盘遮挡两类问题都有专门检查项**
   - 怎么满足：矩阵设「安全区」「键盘遮挡」两列，36 格逐格给出判定与依据。
     - 安全区：36 格全部判定为通过，notes 记录 window / screenHeight / safeArea / insets 与页面根节点位置。
     - 键盘遮挡：36 格全部有结论，10 通过 / 8 问题 / 18 n/a（15 格为该页没有输入框；3 格为「我的」页，模拟器未弹键盘，未判定，notes 记录了取到的输入框矩形）。键盘遮挡判定为 mock/模拟验证（模拟键盘高度 300），矩阵「数据来源」列、notes 与问题清单均已标注。
   - 证据：`matrix/ios_compat_matrix.csv` 的「安全区」「键盘遮挡」「notes」「数据来源」列；`tests/test_matrix.py::test_check_items`；原始采集 `raw/collect-se.json`、`raw/collect-13.json`、`raw/collect-15pm.json` 与 `raw/mock-*.json`。

3) **每个问题附截图与复现步骤**
   - 怎么满足：8 条问题（IOS-001…IOS-008），每条含机型、设备、系统版本、页面、检查项、现象、期望、实际、严重度、判定依据、≥3 步复现步骤、截图文件名与设备留痕，引用截图文件真实存在。
   - 证据：`issues/issues.md`；`screenshots/manifest.json`（baseline 36 条、problem 8 条，status 均为 collected）；`tests/test_issues.py::test_each_issue_has_evidence`（步骤 ≥3、截图存在且为合法 PNG）、`tests/test_issues.py::test_issues_cover_matrix_problem_cells`（矩阵问题格与问题清单互相覆盖）。

## 运行与验证

```powershell
node harness/collect.js --device-label <se|13|15pm> --ws ws://127.0.0.1:9420 --focus-window true
node harness/mock_pass.js --device-label <se|13|15pm> --ws ws://127.0.0.1:9420
python harness/generate.py
pytest tests/ -q
```

关键输出：

- `python harness/generate.py` → `矩阵行数：36；问题条数：8；整页截图登记：36（collected=36）；问题截图登记：8`
- `pytest tests/ -q` → `16 passed`（0 failed / 0 skipped），结果存档 `report.xml`
- 矩阵各列统计（`matrix/ios_compat_matrix.csv`）：
  - 机型 3 个 × 页面 12 个 = 36 行；微信版本 36 行唯一（8.0.5）
  - 安全区：36 通过
  - 键盘遮挡：10 通过 / 8 问题 / 18 n/a
  - 下拉刷新：36 n/a；地图手势：36 n/a；分享卡片：6 通过 / 30 n/a
  - 数据来源：18 行「automator 实测（微信开发者工具模拟器）」，18 行「automator 实测（微信开发者工具模拟器）；部分检查项为 mock/模拟验证（见 notes）」
- 截图清单 `screenshots/manifest.json`：baseline 36 条 + problem 8 条，全部 status=collected

## 已知限制

1. 判定在微信开发者工具模拟器上完成，键盘遮挡类判定使用模拟键盘高度（mock/模拟验证），矩阵「数据来源」列、notes 与问题清单均已标注。
2. 被测对象为本单自建的 12 页工程，客户真实小程序就绪后按 `README.md`「对接点」一节替换 `fixtures/mini_app/` 与 `harness/config.json` 重跑，矩阵格式不变。
3. 下拉刷新与地图手势在模拟器自动化通道内无法触发真实手势，矩阵中记为 n/a 并在 notes 写明原因。

## 回滚方式

本单不改动客户任何现有系统，全部产物（harness、被测工程、矩阵、截图、校验）都在交付仓库内，无外部副作用；如需撤销，删除该仓库即可。
