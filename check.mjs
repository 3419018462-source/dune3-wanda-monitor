// GitHub Actions 一次性检测脚本：拉取华南MALL 沙丘3 排片。
// - 有新场次 → 推微信
// - 当天没有新场次 → 每天 23:00（北京时间）推一次当前排片速报
// 状态（已知场次/日期标记）持久化在 state.json，由 workflow 提交回仓库。

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fetchShowtimes, pushWeChat, fmtShow } from './lib/wanda.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const STATE_FILE = path.join(__dirname, 'state.json');

const storeId = process.env.WANDA_STORE_ID || '533';
const movie = process.env.WANDA_MOVIE || '沙丘3';
const DRY_RUN = process.env.DRY_RUN === '1'; // 本地测试用，只打印不推送

// 北京时间（UTC+8，中国无夏令时，固定偏移即可）
const BJ = new Date(Date.now() + 8 * 3600 * 1000);
const pad2 = (n) => String(n).padStart(2, '0');
const bjToday = `${BJ.getUTCFullYear()}-${pad2(BJ.getUTCMonth() + 1)}-${pad2(BJ.getUTCDate())}`;
const bjHour = BJ.getUTCHours();
const bjMinute = BJ.getUTCMinutes();
// 23:00–23:59 视为「每日速报窗口」（整点，兼容 GitHub 免费版定时任务常见的几分钟~几十分钟延迟；靠 lastDailyPushDate 去重）
const isDailyWindow = bjHour === 23;

let state = { knownIds: [] };
try {
  state = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
} catch {
  state = { knownIds: [] };
}

// 抓取（异常与业务错误统一处理）
let bizMsg = '';
let showtimes = [];
try {
  const r = await fetchShowtimes({ storeId, movie });
  bizMsg = r.bizMsg;
  showtimes = r.showtimes;
} catch (e) {
  bizMsg = '抓取异常：' + (e && e.message ? e.message : String(e));
}

if (bizMsg) {
  const failCount = (state.failCount || 0) + 1;
  const next = { ...state, failCount, updatedAt: Date.now() };
  fs.writeFileSync(STATE_FILE, JSON.stringify(next, null, 2) + '\n');
  if (failCount >= 3 && !DRY_RUN) {
    await pushWeChat('❌ 沙丘3 监测异常', `连续 ${failCount} 次无法获取场次信息：${bizMsg}`);
  }
  console.log(`获取失败（${bizMsg}），跳过本次，failCount=${failCount}`);
  process.exit(0);
}

const known = new Set(state.knownIds || []);
const added = showtimes.filter((s) => !known.has(s.showtimeId));

let lastNewDate = state.lastNewDate || '';
let lastDailyPushDate = state.lastDailyPushDate || '';

// 1) 新场次提醒
if (added.length) {
  const title = '🆕 沙丘3 新场次（华南MALL）';
  const desp = `新增 ${added.length} 场：\n\n` + added.map((s) => '- ' + fmtShow(s)).join('\n');
  if (DRY_RUN) {
    console.log('[dry-run] 新场次将推送 →', title);
    console.log(desp);
  } else {
    const ok = await pushWeChat(title, desp);
    console.log(ok ? '[wechat] 新场次已推送' : '[wechat] 新场次推送失败');
  }
  lastNewDate = bjToday;
} else {
  console.log('无新场次，跳过推送');
}

// 2) 每日 23:00 速报（仅当天没有新场次提醒时）
if (isDailyWindow && lastNewDate !== bjToday && lastDailyPushDate !== bjToday) {
  const md = `${Number(bjToday.slice(5, 7))}月${Number(bjToday.slice(8, 10))}日`;
  const title = '📋 沙丘3 今日排片速报（华南MALL）';
  const desp = showtimes.length
    ? `今日（${md}）暂无新增场次，当前在售 ${showtimes.length} 场：\n\n` +
      showtimes.map((s) => '- ' + fmtShow(s)).join('\n')
    : `今日（${md}）暂无新增场次，当前也暂未排片，明天继续帮你盯着。`;
  if (DRY_RUN) {
    console.log('[dry-run] 每日速报将推送 →', title);
    console.log(desp);
  } else {
    const ok = await pushWeChat(title, desp);
    console.log(ok ? '[wechat] 每日速报已推送' : '[wechat] 每日速报推送失败');
  }
  lastDailyPushDate = bjToday;
} else if (isDailyWindow) {
  console.log('今天已有提醒或已发过速报，跳过每日速报');
}

// 写状态
const next = {
  storeId,
  movie,
  updatedAt: Date.now(),
  knownIds: showtimes.map((s) => s.showtimeId),
  failCount: 0,
  lastNewDate,
  lastDailyPushDate,
};
fs.writeFileSync(STATE_FILE, JSON.stringify(next, null, 2) + '\n');
console.log(`状态已更新：当前 ${showtimes.length} 场 · 北京时间 ${bjToday} ${pad2(bjHour)}:${pad2(bjMinute)}`);
