'use strict';
/*
 * compat collector —— 逐页采集被测小程序的页面自检结果与截图。
 *
 * 用法：
 *   node harness/collect.js --device-label 13 [--ws ws://127.0.0.1:9420]
 *
 * 实测得到的硬约束（详见 README「证据与限制」）：
 *  1. 不能用 automator.launch / automator.connect（Node 24 禁 spawn .bat；checkVersion 报错），
 *     手动构造 out/Connection + out/MiniProgram。
 *  2. 不能从外部查 DOM（page.$ / page.size / element.* 会卡死），只取页面 runChecks() 的结构化结果。
 *  3. mp.navigateTo / switchTab / reLaunch 的 Promise 常常永不 resolve（但导航本身通常已生效），
 *     且一次挂起的请求会拖住后续请求。因此策略是：
 *       - 每页先重连（dispose + 新建 Connection），拿到干净通道；
 *       - 导航用短超时发起，然后以 mp.currentPage().path 实际值校验，不看 Promise 是否 resolve；
 *       - 任何调用超时后立即重连，再决定是否重试。
 *  4. 所有调用都有超时；整轮有总预算 watchdog，超时写盘后退出，绝不挂死。
 */
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const k = a.slice(2);
      const v = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : 'true';
      out[k] = v;
    }
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));
const repoRoot = path.resolve(__dirname, '..');
const cfg = JSON.parse(fs.readFileSync(path.join(__dirname, 'config.json'), 'utf8'));

const label = args['device-label'];
if (!label) {
  console.error('缺少 --device-label（ios: se/13/15pm；android: mi/hw/ov/sam）。机型需在模拟器顶部下拉框手动切换后重跑。');
  process.exit(2);
}
if (!cfg.devices.includes(label)) {
  console.error('--device-label 不在 config.devices 中：' + cfg.devices.join(', '));
  process.exit(2);
}

const T = Number(args.timeout || cfg.timeout_ms || 30000);
const NAV_T = Number(args['nav-timeout'] || cfg.nav_probe_timeout_ms || 6000);
const PREP_T = Number(args['prepare-timeout'] || cfg.prepare_timeout_ms || 8000);
const BUDGET = Number(args['budget-ms'] || cfg.budget_ms || 1800000);
const WS = args.ws || cfg.ws;
const settle = Number(args['settle-ms'] || cfg.settle_ms || 1200);
// 实测：微信开发者工具窗口不在前台时 mp.screenshot 会一直挂起；--focus-window 在每次截图前把窗口激活。
const FOCUS = args['focus-window'] === 'true';
const outPath = path.resolve(repoRoot, args.out || path.join(cfg.raw_dir, 'collect-' + label + '.json'));
const shotDir = path.resolve(repoRoot, args['screenshot-dir'] || cfg.screenshot_dir);
fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.mkdirSync(shotDir, { recursive: true });

const record = {
  schema: 'clawhunt-compat-raw/1',
  order_id: cfg.order_id,
  platform: cfg.platform,
  device_label: label,
  ws: WS,
  started_at: new Date().toISOString(),
  finished_at: null,
  timeout_ms: T,
  automator: { package_path: null, version: null },
  systemInfo: null,
  pages: [],
  errors: [],
  notes: []
};

function save() {
  record.finished_at = new Date().toISOString();
  fs.writeFileSync(outPath, JSON.stringify(record, null, 2) + '\n', 'utf8');
}

function withTimeout(promise, ms, what) {
  let timer;
  const guard = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error('TIMEOUT ' + ms + 'ms: ' + what)), ms);
  });
  return Promise.race([promise, guard]).finally(() => clearTimeout(timer));
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function focusWindow() {
  return new Promise((resolve) => {
    const ps = "$ws=New-Object -ComObject WScript.Shell; " +
      "$p=Get-Process | Where-Object { $_.ProcessName -eq 'wechatdevtools' -and $_.MainWindowTitle -ne '' } | Select-Object -First 1; " +
      "if ($p) { $null = $ws.AppActivate($p.Id) }";
    execFile('powershell.exe', ['-NoProfile', '-Command', ps], { timeout: 10000 }, () => resolve());
  });
}

function pngSize(file) {
  const fd = fs.openSync(file, 'r');
  const buf = Buffer.alloc(24);
  fs.readSync(fd, buf, 0, 24, 0);
  fs.closeSync(fd);
  if (buf.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') throw new Error('不是合法 PNG：' + file);
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

function normalizeChecks(raw) {
  if (!raw) return null;
  let obj = raw;
  if (typeof obj === 'string') {
    try { obj = JSON.parse(obj); } catch (e) { return null; }
  }
  if (obj && obj.checks) obj = obj.checks;
  if (!obj || typeof obj !== 'object') return null;
  return obj;
}

function pickCached(all, route, slug) {
  if (!all || typeof all !== 'object') return null;
  for (const k of [route, '/' + route, slug, '__last__']) {
    if (all[k]) return all[k];
  }
  return null;
}

let conn = null;
let mp = null;
let Connection = null;
let MiniProgram = null;

async function connect() {
  if (conn) {
    try { await withTimeout(conn.dispose(), 3000, 'conn.dispose()'); } catch (e) { /* 旧通道已坏，忽略 */ }
    conn = null;
    mp = null;
  }
  conn = await withTimeout(Connection.create(WS), T, 'Connection.create(' + WS + ')');
  mp = new MiniProgram(conn);
  // 首次 currentPage 在应用刚加载时可能很慢，这里预热一次（失败不致命）
  try { await withTimeout(mp.currentPage(), T, 'mp.currentPage() 预热'); } catch (e) { /* ignore */ }
}

async function currentPath() {
  try {
    const page = await withTimeout(mp.currentPage(), T, 'mp.currentPage()');
    if (!page) return { page: null, path: null };
    let p = null;
    try { p = page.path; } catch (e) { p = null; }
    return { page, path: typeof p === 'string' ? p.replace(/^\//, '') : null };
  } catch (e) {
    return { page: null, path: null, error: String(e && e.message ? e.message : e) };
  }
}

async function navigate(p, entry) {
  const target = p.route;
  const methods = p.tab ? ['switchTab', 'reLaunch'] : ['navigateTo', 'redirectTo', 'reLaunch'];
  for (const fn of methods) {
    if (typeof mp[fn] !== 'function') continue;
    let err = null;
    try {
      await withTimeout(mp[fn]('/' + target), NAV_T, 'mp.' + fn + '(' + target + ')');
    } catch (e) {
      err = String(e && e.message ? e.message : e);
    }
    await sleep(settle);
    let cur = await currentPath();
    if (!cur.path) {
      await connect();
      cur = await currentPath();
    }
    if (cur.path === target) {
      entry.nav = fn + (err ? '（Promise 未 resolve，以 page.path 校验为准）' : '');
      if (err) entry.errors.push('nav ' + fn + ' Promise：' + err);
      return cur.page;
    }
    entry.errors.push('nav ' + fn + ' 后当前页为 ' + (cur.path || (cur.error || '未知')) +
      '，目标 ' + target + (err ? '；' + err : ''));
    await connect();
  }
  return null;
}

async function getChecks(page, entry) {
  const errs = [];
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const r = await withTimeout(page.callMethod('runChecks'), T,
        'page.callMethod("runChecks") @' + entry.route);
      const checks = normalizeChecks(r);
      if (checks) return { source: 'page.callMethod("runChecks")', checks };
      errs.push('page.callMethod("runChecks") 返回空或不可解析');
      break;
    } catch (e) {
      errs.push(String(e && e.message ? e.message : e));
      // 通道可能被挂起请求拖住：重连后重试一次
      await connect();
      const cur = await currentPath();
      if (cur.path !== entry.route || !cur.page) break;
      page = cur.page;
    }
  }
  try {
    const r = await withTimeout(
      mp.evaluate(function () {
        var app = getApp();
        var g = (app && app.globalData) || {};
        return JSON.stringify({ checks: g.checks || {}, compat: g.__compatChecks || {} });
      }),
      T,
      'mp.evaluate(globalData checks) @' + entry.route
    );
    const parsed = typeof r === 'string' ? JSON.parse(r) : r;
    const picked = pickCached((parsed && parsed.checks) || {}, entry.route, entry.slug) ||
      pickCached((parsed && parsed.compat) || {}, entry.route, entry.slug);
    const checks = normalizeChecks(picked);
    if (checks) return { source: 'mp.evaluate(globalData 缓存)', checks };
    errs.push('mp.evaluate 未取到该页缓存的检查结果');
  } catch (e) {
    errs.push(String(e && e.message ? e.message : e));
  }
  return { source: null, checks: null, errors: errs };
}

async function shot(file, what, entry) {
  for (let attempt = 0; attempt < 2; attempt++) {
    if (FOCUS) await focusWindow();
    try {
      await withTimeout(mp.screenshot({ path: file }), T, what);
      return pngSize(file);
    } catch (e) {
      entry.errors.push(what + ' 失败：' + (e && e.message ? e.message : e));
      await connect();
    }
  }
  return null;
}

async function main() {
  const base = process.env.AUTOMATOR_OUT ||
    'C:/minicode/clawhunt/tmp/automator/node_modules/miniprogram-automator/out/';
  record.automator.package_path = base;
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(base, '..', 'package.json'), 'utf8'));
    record.automator.version = pkg.version;
  } catch (e) { /* 版本拿不到不影响采集 */ }

  try {
    Connection = require(base + 'Connection').default;
    MiniProgram = require(base + 'MiniProgram').default;
    await connect();
  } catch (e) {
    record.errors.push('连接失败：' + (e && e.message ? e.message : e));
    save();
    console.error('连接失败：' + (e && e.message ? e.message : e));
    return 3;
  }

  try {
    record.systemInfo = await withTimeout(mp.systemInfo(), T, 'mp.systemInfo()');
  } catch (e) {
    record.errors.push('systemInfo 失败：' + (e && e.message ? e.message : e));
  }

  for (const p of cfg.pages) {
    const entry = {
      page: p.name,
      slug: p.slug,
      route: p.route,
      nav: null,
      systemInfo: null,
      checks_source: null,
      checks: null,
      baseline_screenshot: null,
      baseline_size: null,
      problem_screenshots: [],
      errors: []
    };
    record.pages.push(entry);
    console.log('[' + (record.pages.length) + '/' + cfg.pages.length + '] ' + p.name + ' …');
    try { save(); } catch (e) { /* 增量写盘失败不影响采集 */ }

    try { await connect(); } catch (e) {
      entry.errors.push('重连失败：' + (e && e.message ? e.message : e));
      continue;
    }

    let page = await navigate(p, entry);
    if (!page) {
      entry.errors.push('该页导航全部失败，本页检查结果记为未采集');
      continue;
    }

    // 每页单独取一次 systemInfo：tabBar 页与非 tabBar 页的 windowHeight 不同，
    // 截图尺寸必须与「该页自己的」windowWidth/windowHeight 对齐。
    try {
      const psi = await withTimeout(mp.systemInfo(), T, 'mp.systemInfo() @' + p.route);
      if (psi) {
        entry.systemInfo = {
          model: psi.model, brand: psi.brand, platform: psi.platform, system: psi.system,
          version: psi.version, SDKVersion: psi.SDKVersion, pixelRatio: psi.pixelRatio,
          windowWidth: psi.windowWidth, windowHeight: psi.windowHeight,
          screenWidth: psi.screenWidth, screenHeight: psi.screenHeight, safeArea: psi.safeArea
        };
      }
    } catch (e) {
      entry.errors.push('本页 systemInfo 失败：' + (e && e.message ? e.message : e));
    }

    const baseName = label + '-' + p.slug + '-' + cfg.baseline_shot_suffix + '.png';
    const size = await shot(path.join(shotDir, baseName), 'mp.screenshot(baseline) @' + p.route, entry);
    if (size) {
      entry.baseline_screenshot = baseName;
      entry.baseline_size = size;
    }

    const got = await getChecks(page, entry);
    entry.checks_source = got.source;
    entry.checks = got.checks;
    if (got.errors && got.errors.length) entry.errors.push.apply(entry.errors, got.errors);

    // 问题格附加截图：只有页面能进入问题态（prepareForCheck）时才截；否则截出来的图与整页图无差别，
    // 会造成「问题截图」的假象 —— 这种情况下问题条目引用整页截图并写明。
    if (entry.checks) {
      for (const c of cfg.checks) {
        const cell = entry.checks[c.source_key || c.key];
        const mapped = cell ? (cfg.result_map[cell.result] || cell.result) : null;
        if (mapped !== '问题') continue;
        let prepared = false;
        try {
          await withTimeout(page.callMethod('prepareForCheck', c.key), PREP_T,
            'page.callMethod("prepareForCheck","' + c.key + '") @' + p.route);
          prepared = true;
        } catch (e) {
          entry.errors.push('prepareForCheck(' + c.key + ') 不可用，未产出问题态截图：' +
            (e && e.message ? e.message : e));
          await connect();
        }
        if (!prepared) continue;
        await sleep(settle);
        const name = label + '-' + p.slug + '-' + c.key + '-' + cfg.problem_shot_suffix + '.png';
        const psize = await shot(path.join(shotDir, name), 'mp.screenshot(problem ' + c.key + ') @' + p.route, entry);
        if (psize) {
          entry.problem_screenshots.push({
            check: c.key, check_name: c.name, file: name, size: psize, prepared: true
          });
        }
      }
    }
  }

  try { await withTimeout(conn.dispose(), 5000, 'conn.dispose()'); } catch (e) { /* ignore */ }
  save();
  const bad = record.pages.filter((x) => !x.checks).length;
  console.log('采集完成：label=' + label + ' 页数=' + record.pages.length + ' 无检查结果页数=' + bad +
    ' 错误=' + record.errors.length + ' -> ' + path.relative(repoRoot, outPath));
  return 0;
}

const watchdog = setTimeout(() => {
  record.errors.push('总预算超时（' + BUDGET + 'ms），提前写盘退出');
  record.notes.push('watchdog 触发：本次采集不完整');
  try { save(); } catch (e) { /* ignore */ }
  console.error('watchdog：总预算超时，已写盘退出');
  process.exit(4);
}, BUDGET);
watchdog.unref && watchdog.unref();

main()
  .then((code) => { clearTimeout(watchdog); process.exit(code); })
  .catch((e) => {
    record.errors.push('未捕获异常：' + (e && e.message ? e.message : e));
    try { save(); } catch (e2) { /* ignore */ }
    console.error(e);
    process.exit(1);
  });
