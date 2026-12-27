// 万达电影 H5 排片接口 + Server酱 推送 —— 共享模块
// 本地 server.mjs 与 GitHub Actions 的 check.mjs 共用，签名/字段变更只需改这里。

import crypto from 'node:crypto';

const CLIENT_KEY = 'B3AA12B0145E1982F282BEDD8A3305B89A9811280C0B8CC3A6A60D81022E4903';
const S_CODE = 'Wanda';
const C_CODE = '1_3';
const APP_ID = '3';
const CINEMA_HOST = 'https://cinema-api-prd-mx.wandafilm.com';

const hexMD5 = (s) => crypto.createHash('md5').update(s, 'utf8').digest('hex');

function buildSign(pathname, queryString) {
  const ts = Date.now();
  let raw = S_CODE + C_CODE + CLIENT_KEY + ts + pathname;
  if (queryString) raw += '?' + queryString;
  return { ts, check: hexMD5(raw) };
}

function buildMxApiHeader(ts, check) {
  return JSON.stringify({
    ver: '7.0.0', sCode: S_CODE, _mi_: '', width: 1280, json: true,
    cCode: C_CODE, check, ts, heigth: 720, appId: APP_ID,
  });
}

function buildQuery(params) {
  return Object.entries(params).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
}

async function wandaGet(pathname, params = {}) {
  const qs = buildQuery(params);
  const { ts, check } = buildSign(pathname, qs);
  const url = CINEMA_HOST + pathname + (qs ? '?' + qs : '');
  const res = await fetch(url, {
    headers: {
      'MX-API': buildMxApiHeader(ts, check),
      'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15',
      'Referer': 'https://m.wandacinemas.com/',
      'Origin': 'https://m.wandacinemas.com',
    },
  });
  return res.json();
}

// 抓取指定影院中指定影片的全部场次（按时间排序）
// 返回 { bizMsg, showtimes }；bizMsg 非空表示未能取到有效场次。
export async function fetchShowtimes({ storeId, movie }) {
  const r = await wandaGet('/showtime/by_cinema.api', { cinemaId: storeId, json: true });
  if (r.code !== 0) {
    return { bizMsg: r.msg || r.message || '接口异常', showtimes: [] };
  }
  const d = r.data || {};
  if (d.bizCode !== 0) {
    return { bizMsg: d.bizMsg || '无法获取场次信息', showtimes: [] };
  }
  const films = d.showtimeFilmInf || [];
  const showtimes = [];
  for (const f of films) {
    for (const di of f.showtimeFilmDateInf || []) {
      const sl = (di.showtimesInf && di.showtimesInf.showtimeList) || [];
      for (const s of sl) {
        const fl = (s.filmList && s.filmList[0]) || {};
        if (!fl.filmName || !fl.filmName.includes(movie)) continue;
        showtimes.push({
          filmName: fl.filmName,
          date: di.date,
          realTime: s.realtime,
          versionLanguage: fl.versionLanguage || `${fl.version || ''}/${fl.language || ''}`,
          version: fl.version || '',
          language: fl.language || '',
          duration: fl.duration || 0,
          hallName: s.hallName || '',
          price: s.salesPrice ? (s.salesPrice / 100).toFixed(1) : null,
          showtimeId: s.showtimeId,
        });
      }
    }
  }
  showtimes.sort((a, b) => a.realTime - b.realTime);
  return { bizMsg: '', showtimes };
}

// Server酱 端点（按 SendKey 前缀识别 Max/SC3/Turbo）
export function serverChanEndpoint(key) {
  if (key.startsWith('scx-')) {
    const uid = key.match(/^scx-([1-9][0-9]*)-/)?.[1];
    if (!uid) throw new Error('无效的 Server酱 Max SendKey');
    return `https://${uid}.max.ft07.com/${key}.send`;
  }
  if (key.startsWith('sctp')) {
    const num = key.match(/^sctp([0-9]+)t/)?.[1];
    if (!num) throw new Error('无效的 Server酱 SC3 SendKey');
    return `https://${num}.push.ft07.com/send/${key}.send`;
  }
  return `https://sctapi.ftqq.com/${key}.send`; // Turbo（SCT…）
}

export async function pushWeChat(title, desp) {
  const key = process.env.SERVERCHAN_SENDKEY || '';
  if (!key) return false;
  try {
    const url = serverChanEndpoint(key);
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ title, desp }),
    });
    const j = await res.json().catch(() => ({}));
    return j.code === 0;
  } catch (e) {
    console.error('[wechat] 推送异常', e.message);
    return false;
  }
}

const WEEK = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
export function fmtShow(s) {
  const str = String(s.date);
  const d = new Date(+str.slice(0, 4), +str.slice(4, 6) - 1, +str.slice(6, 8));
  const t = new Date(s.realTime);
  const hh = String(t.getHours()).padStart(2, '0');
  const mm = String(t.getMinutes()).padStart(2, '0');
  const price = s.price ? `¥${s.price}` : '票价未出';
  return `${str.slice(4, 6)}月${str.slice(6, 8)}日(${WEEK[d.getDay()]}) ${hh}:${mm} ${s.versionLanguage} ${price} · ${s.hallName}`;
}
