'use strict';
/*
 * mock 补充采集 —— 只跑「需要 mock 或模拟」的检查项，结果写 raw/mock-<label>.json。
 *
 * 用法：
 *   node harness/mock_pass.js --device-label <label> [--ws ws://127.0.0.1:9420] [--sim-keyboard 300]
 *
 * 这些结果验证的是「被测小程序对 API 返回的处理链路」，**不是**真实摄像头 / 真实弹窗 / 真实键盘：
 *   - 扫码签到：mock wx.scanCode 返回固定二维码内容，验证签到核验链路；
 *   - 订阅消息：mock wx.requestSubscribeMessage 分别返回 accept / reject / ban，验证三分支；
 *   - 图片上传与压缩：mock wx.chooseMedia 返回工程内图片，真实调用 wx.compressImage；
 *   - 键盘遮挡：给页面注入模拟键盘高度，跑遮挡判定（明确标注为模拟）。
 * 矩阵里这些格子必须标成 mock/模拟验证，不能写成实测通过。
 */
const fs = require('fs');
const path = require('path');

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
  console.error('缺少 --device-label');
  process.exit(2);
}
const WS = args.ws || cfg.ws;
const T = Number(args.timeout || 30000);
const SIM_KB = Number(args['sim-keyboard'] || 300);
const TMPL = 'MOCK_TMPL_0000000000000000';

const base = 'C:/minicode/clawhunt/tmp/automator/node_modules/miniprogram-automator/out/';
const Connection = require(base + 'Connection').default;
const MiniProgram = require(base + 'MiniProgram').default;

const withTimeout = (p, ms, l) =>
  Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('TIMEOUT:' + l)), ms))]);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function connect() {
  const conn = await withTimeout(Connection.create(WS), T, 'Connection.create');
  return { conn, mp: new MiniProgram(conn) };
}

async function goto(mp, route) {
  try { await withTimeout(mp.reLaunch('/' + route), 8000, 'reLaunch'); } catch (e) { /* 导航 Promise 可能不返回 */ }
  const page = await withTimeout(mp.currentPage(), T, 'currentPage');
  return page;
}

const record = {
  schema: 'clawhunt-compat-mock/1',
  order_id: cfg.order_id,
  platform: cfg.platform,
  device_label: label,
  ws: WS,
  started_at: new Date().toISOString(),
  finished_at: null,
  simulated_keyboard_height: SIM_KB,
  mocks: {
    scanCode: { result: 'CHK-DEMO-0001', scanType: 'QR_CODE', rawData: 'CHK-DEMO-0001', errMsg: 'scanCode:ok' },
    requestSubscribeMessage: {
      accept: { [TMPL]: 'accept', errMsg: 'requestSubscribeMessage:ok' },
      reject: { [TMPL]: 'reject', errMsg: 'requestSubscribeMessage:ok' },
      ban: { [TMPL]: 'ban', errMsg: 'requestSubscribeMessage:ok' }
    },
    chooseMedia: {
      tempFiles: [{ tempFilePath: '/assets/share-event.png', size: 12345 }],
      tempFilePaths: ['/assets/share-event.png'],
      type: 'image',
      count: 1,
      errMsg: 'chooseMedia:ok'
    }
  },
  pages: {}
};

function put(slug, key, value) {
  if (!record.pages[slug]) record.pages[slug] = {};
  record.pages[slug][key] = value;
}

(async () => {
  const first = await connect();
  const sys = await withTimeout(first.mp.systemInfo(), T, 'systemInfo');
  record.systemInfo = {
    model: sys.model, system: sys.system, version: sys.version, SDKVersion: sys.SDKVersion,
    screenWidth: sys.screenWidth, screenHeight: sys.screenHeight, pixelRatio: sys.pixelRatio,
    windowWidth: sys.windowWidth, windowHeight: sys.windowHeight
  };
  await first.conn.dispose();

  const bySlug = {};
  for (const p of cfg.pages) bySlug[p.slug] = p;

  // 1) 键盘遮挡（模拟键盘高度）——只对有输入框的页面
  for (const p of cfg.pages.filter((x) => x.has_input)) {
    let c = null;
    try {
      c = await connect();
      const page = await goto(c.mp, p.route);
      if (!page || page.path !== p.route) {
        put(p.slug, 'keyboard', { result: 'na', detail: '导航后页面路径不符：' + (page && page.path) });
      } else {
        await withTimeout(page.setData({ simKeyboardHeight: SIM_KB }), T, 'setData');
        const rc = await withTimeout(page.callMethod('runChecks'), T, 'runChecks');
        put(p.slug, 'keyboard', rc.checks.keyboard);
      }
    } catch (e) {
      put(p.slug, 'keyboard', { result: 'na', detail: 'mock 采集失败：' + e.message });
    } finally {
      if (c) await c.conn.dispose().catch(() => {});
    }
    console.log('[keyboard] ' + p.slug + ' -> ' + ((record.pages[p.slug] || {}).keyboard || {}).result);
  }

  // 2) 扫码签到（mock scanCode）
  if (bySlug.ticket) {
    let c = null;
    try {
      c = await connect();
      const page = await goto(c.mp, bySlug.ticket.route);
      await withTimeout(c.mp.mockWxMethod('scanCode', record.mocks.scanCode), T, 'mock scanCode');
      const rc = await withTimeout(page.callMethod('runChecks'), T, 'runChecks');
      put('ticket', 'scan_code', rc.checks.scan_code);
      await withTimeout(c.mp.restoreWxMethod('scanCode'), 5000, 'restore scanCode').catch(() => {});
    } catch (e) {
      put('ticket', 'scan_code', { result: 'na', detail: 'mock 采集失败：' + e.message });
    } finally {
      if (c) await c.conn.dispose().catch(() => {});
    }
    console.log('[scan_code] ticket -> ' + ((record.pages.ticket || {}).scan_code || {}).result);
  }

  // 3) 订阅消息授权弹窗（mock accept / reject / ban 三分支）
  if (bySlug['event-detail']) {
    const variants = {};
    for (const v of ['accept', 'reject', 'ban']) {
      let c = null;
      try {
        c = await connect();
        const page = await goto(c.mp, bySlug['event-detail'].route);
        await withTimeout(c.mp.mockWxMethod('requestSubscribeMessage', record.mocks.requestSubscribeMessage[v]), T, 'mock subscribe ' + v);
        const rc = await withTimeout(page.callMethod('runChecks'), T, 'runChecks');
        variants[v] = rc.checks.subscribe_msg;
        await withTimeout(c.mp.restoreWxMethod('requestSubscribeMessage'), 5000, 'restore subscribe').catch(() => {});
      } catch (e) {
        variants[v] = { result: 'na', detail: 'mock 采集失败：' + e.message };
      } finally {
        if (c) await c.conn.dispose().catch(() => {});
      }
      console.log('[subscribe_msg:' + v + '] -> ' + (variants[v] || {}).result);
    }
    put('event-detail', 'subscribe_msg', variants.accept);
    put('event-detail', 'subscribe_variants', variants);
  }

  // 4) 图片上传与压缩（mock chooseMedia + 真实 compressImage）
  if (bySlug.verify) {
    let c = null;
    try {
      c = await connect();
      const page = await goto(c.mp, bySlug.verify.route);
      await withTimeout(c.mp.mockWxMethod('chooseMedia', record.mocks.chooseMedia), T, 'mock chooseMedia');
      await withTimeout(page.callMethod('onUpload'), T, 'onUpload');
      await sleep(1800);
      const data = await withTimeout(page.data(), T, 'page.data');
      const rec = data && data.uploadRecord;
      if (rec && rec.ok) {
        put('verify', 'image_upload', {
          result: 'pass',
          detail: '【mock chooseMedia + 真实 wx.compressImage】选图由 mock 返回工程内图片 /assets/share-event.png，压缩成功；原大小 ' + rec.size + ' 字节，压缩产物 ' + rec.compressed,
          record: rec
        });
      } else {
        put('verify', 'image_upload', {
          result: 'na',
          detail: '【mock chooseMedia】已注入 mock 选图结果，但压缩未成功：' + JSON.stringify(rec || {}) + '；需真机或手动选图验证',
          record: rec || null
        });
      }
      await withTimeout(c.mp.restoreWxMethod('chooseMedia'), 5000, 'restore chooseMedia').catch(() => {});
    } catch (e) {
      put('verify', 'image_upload', { result: 'na', detail: 'mock 采集失败：' + e.message });
    } finally {
      if (c) await c.conn.dispose().catch(() => {});
    }
    console.log('[image_upload] verify -> ' + ((record.pages.verify || {}).image_upload || {}).result);
  }

  record.finished_at = new Date().toISOString();
  const outPath = path.resolve(repoRoot, 'raw', 'mock-' + label + '.json');
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(record, null, 2), 'utf8');
  console.log('mock 采集完成：label=' + label + ' -> raw/mock-' + label + '.json');
  process.exit(0);
})().catch((e) => { console.error('ERR', (e && e.message) || e); process.exit(1); });
