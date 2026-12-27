// GitHub Actions 一次性检测脚本：拉取华南MALL 沙丘3 排片，有新场次则推送微信，并更新状态文件。
// 状态（已知场次）持久化在 state.json，由 workflow 提交回仓库。

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fetchShowtimes, pushWeChat, fmtShow } from './lib/wanda.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const STATE_FILE = path.join(__dirname, 'state.json');

const storeId = process.env.WANDA_STORE_ID || '533';
const movie = process.env.WANDA_MOVIE || '沙丘3';
const DRY_RUN = process.env.DRY_RUN === '1'; // 本地测试用，只打印不推送

let state = { knownIds: [] };
try {
  state = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
} catch {
  state = { knownIds: [] };
}

let bizMsg = '';
let showtimes = [];
try {
  const r = await fetchShowtimes({ storeId, movie });
  bizMsg = r.bizMsg;
  showtimes = r.showtimes;
} catch (e) {
  // 网络异常 / 接口彻底不可达：同样计入失败，触发"监测异常"报警
  bizMsg = '抓取异常：' + (e && e.message ? e.message : String(e));
}

// 取数失败：不覆盖已知场次（避免误报），仅累计失败次数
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

if (added.length) {
  const title = '🆕 沙丘3 新场次（华南MALL）';
  const desp = `新增 ${added.length} 场：\n\n` + added.map((s) => '- ' + fmtShow(s)).join('\n');
  if (DRY_RUN) {
    console.log('[dry-run] 将推送 →', title);
    console.log(desp);
  } else {
    const ok = await pushWeChat(title, desp);
    console.log(ok ? '[wechat] 已推送' : '[wechat] 推送失败');
  }
} else {
  console.log('无新场次，跳过推送');
}

const next = {
  storeId,
  movie,
  updatedAt: Date.now(),
  knownIds: showtimes.map((s) => s.showtimeId),
  failCount: 0,
};
fs.writeFileSync(STATE_FILE, JSON.stringify(next, null, 2) + '\n');
console.log(`状态已更新：当前 ${showtimes.length} 场`);
