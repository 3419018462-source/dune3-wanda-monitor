// 万达影城华南MALL · 沙丘3 实时排片监测 —— 本地 Web + 后台轮询（可选微信推送）
// 说明：逆向还原万达电影 H5 的非公开排片接口签名，仅用于个人实时查看排片。
//      签名/抓取/推送逻辑在 lib/wanda.mjs，与 GitHub Actions 的 check.mjs 共用。

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fetchShowtimes, pushWeChat, fmtShow } from './lib/wanda.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, 'public');
const PORT = process.env.PORT || 4321;

// 从 .env 读取环境变量（不硬编码密钥）
function loadEnv() {
  try {
    const txt = fs.readFileSync(path.join(__dirname, '.env'), 'utf8');
    for (const line of txt.split('\n')) {
      const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
      if (m) process.env[m[1]] = m[2];
    }
  } catch { /* 无 .env 时忽略 */ }
}
loadEnv();

const CONFIG = {
  storeId: process.env.WANDA_STORE_ID || '533',
  movie: process.env.WANDA_MOVIE || '沙丘3',
  cinemaName: '万达影城华南MALL-IMAXGT激光店',
  address: '广东省东莞市万江区华南摩尔广场D区三楼',
  pollMs: Number(process.env.WANDA_POLL_MS || 60000),
};
const WECHAT_ENABLED = !!process.env.SERVERCHAN_SENDKEY;

// ---------------------------------------------------------------------------
// 监测状态与后台轮询
// ---------------------------------------------------------------------------
let snapshot = null;
let knownIds = new Set();
let baselineDone = false;
let consecutiveErrors = 0;
let errorAlerted = false;
let lastNewDate = '';
let lastDailyPushDate = '';

// 北京时间（UTC+8，中国无夏令时，固定偏移即可）
function beijingNow() {
  const bj = new Date(Date.now() + 8 * 3600 * 1000);
  const p = (n) => String(n).padStart(2, '0');
  return {
    date: `${bj.getUTCFullYear()}-${p(bj.getUTCMonth() + 1)}-${p(bj.getUTCDate())}`,
    hour: bj.getUTCHours(),
  };
}

async function refresh() {
  try {
    const { bizMsg, showtimes } = await fetchShowtimes({ storeId: CONFIG.storeId, movie: CONFIG.movie });
    consecutiveErrors = 0;
    errorAlerted = false;

    const ids = new Set(showtimes.map((s) => s.showtimeId));
    const bj = beijingNow();
    let push = null;

    if (!baselineDone) {
      // 首次静默记录基线，不推送
      baselineDone = true;
    } else {
      // 只有出现新场次时才推送微信
      const added = showtimes.filter((s) => !knownIds.has(s.showtimeId));
      if (added.length) {
        push = {
          title: '🆕 沙丘3 新场次（华南MALL）',
          desp: `新增 ${added.length} 场：\n\n` + added.map((s) => '- ' + fmtShow(s)).join('\n'),
        };
        lastNewDate = bj.date;
      }
    }

    knownIds = ids;
    snapshot = {
      storeId: CONFIG.storeId,
      cinemaName: CONFIG.cinemaName,
      address: CONFIG.address,
      movie: CONFIG.movie,
      updatedAt: Date.now(),
      totalShows: showtimes.length,
      showtimes,
      bizMsg,
      monitoring: true,
      pollMs: CONFIG.pollMs,
      wechatEnabled: WECHAT_ENABLED,
    };

    if (push && WECHAT_ENABLED) {
      const ok = await pushWeChat(push.title, push.desp);
      console.log(ok ? '[wechat] 已推送' : '[wechat] 推送失败');
    }

    // 每日 23:00 速报（仅当天没有新场次提醒时）
    if (WECHAT_ENABLED && bj.hour === 23 && lastNewDate !== bj.date && lastDailyPushDate !== bj.date) {
      const md = `${Number(bj.date.slice(5, 7))}月${Number(bj.date.slice(8, 10))}日`;
      const summary = showtimes.length
        ? `今日（${md}）暂无新增场次，当前在售 ${showtimes.length} 场：\n\n` +
          showtimes.map((s) => '- ' + fmtShow(s)).join('\n')
        : `今日（${md}）暂无新增场次，当前也暂未排片。`;
      const ok = await pushWeChat('📋 沙丘3 今日排片速报（华南MALL）', summary);
      console.log(ok ? '[wechat] 每日速报已推送' : '[wechat] 每日速报推送失败');
      lastDailyPushDate = bj.date;
    }
  } catch (e) {
    consecutiveErrors++;
    console.error('[refresh]', e.message);
    if (WECHAT_ENABLED && consecutiveErrors >= 3 && !errorAlerted) {
      errorAlerted = true;
      await pushWeChat('❌ 沙丘3 监测异常', `连续 ${consecutiveErrors} 次抓取失败：${e.message}`);
    }
  }
}

refresh();
setInterval(refresh, CONFIG.pollMs);

// ---------------------------------------------------------------------------
// HTTP 服务
// ---------------------------------------------------------------------------
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
};

function sendJson(res, code, obj) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(obj));
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  const pathname = decodeURIComponent(url.pathname);

  try {
    if (pathname === '/api/detect') {
      if (url.searchParams.get('force') === '1' || !snapshot) await refresh();
      return sendJson(res, 200, { code: 0, data: snapshot });
    }

    let filePath = path.join(PUBLIC_DIR, pathname === '/' ? 'index.html' : pathname);
    if (!filePath.startsWith(PUBLIC_DIR)) {
      return sendJson(res, 403, { code: -1, msg: 'forbidden' });
    }
    fs.readFile(filePath, (err, buf) => {
      if (err) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        return res.end('Not Found');
      }
      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
      res.end(buf);
    });
  } catch (e) {
    console.error('[error]', e);
    sendJson(res, 500, { code: -1, msg: String(e && e.message) });
  }
});

server.listen(PORT, () => {
  const wx = WECHAT_ENABLED ? '已启用' : '未配置（跳过微信推送）';
  console.log(`华南MALL · 沙丘3 排片监测已启动: http://localhost:${PORT}`);
  console.log(`微信推送：${wx} · 检测间隔 ${CONFIG.pollMs / 1000}s`);
});
