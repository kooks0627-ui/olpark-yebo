// 올팍 안전 365 — 기관 공개 정보 연결 (Vercel 서버 함수)
// 1) 실시간 주차대수(동2·남2·북2문)와 오늘 공연 시간: 한국체육산업개발 '주차장 예상 이용률 서비스'
// 2) 다가오는 공연 일정: 올림픽공원 홈페이지 공연/행사 안내
// 5분 동안 캐시한다.

const PARKING_URL = 'https://www.ksponco.or.kr/online/main/parking.do';
// 기관 공개 API '올림픽공원 실시간 주차현황'(동2·남2·북2문 합계, 공개 키) — 1분마다 새로 받는다
const PARKING_API = 'https://www.ksponco.or.kr/online/main/parkingorsApi.do?apiKey=PARKING21803504';
const CAPACITY = 2200; // 기관 '주차장 예상 이용률' 화면의 '2,200대 가능'(동2·남2·북2문)
const EVENTS_URL = 'https://www.ksponco.or.kr/olympicpark/eventInfo/eventInfoList?mid=a20301010100';
const VENUE_ALIAS = { '체조경기장': 'KSPO DOME', 'KSPO돔': 'KSPO DOME', '핸드볼경기장': '티켓링크 라이브 아레나', '올림픽공원 우리금융아트홀': '우리금융아트홀' };

const strip = (s) => s.replace(/<!--[\s\S]*?-->/g, '');
const text = (s) => s.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim();
const venueName = (v) => { v = v.trim(); return VENUE_ALIAS[v] || v.replace(/^올림픽공원\s*/, ''); };
const pad = (n) => String(n).padStart(2, '0');

export function parseParking(html) {
  const h = strip(html);
  const out = { live: null, shows: [], predict: [] };
  const m = h.match(/실시간 주차대수[^:]*:\s*<strong[^>]*>\s*([\d,]+)\s*대[\s\S]*?([\d,]+)\s*대\s*가능/);
  if (m) out.live = { parked: +m[1].replace(/,/g, ''), capacity: +m[2].replace(/,/g, '') };
  const dm = h.match(/<option value="(\d{4}-\d{2}-\d{2})"/);
  out.date = dm ? dm[1] : null;
  for (const tr of h.match(/<tr[\s\S]*?<\/tr>/g) || []) {
    const tds = (tr.match(/<t[dh][\s\S]*?<\/t[dh]>/g) || []).map(text);
    if (tds.length === 4 && /\d{1,2}:\d{2}\s*~\s*\d{1,2}:\d{2}/.test(tds[1])) {
      const [s, e] = tds[1].split('~').map((x) => x.trim());
      out.shows.push({ title: tds[0], start: s.padStart(5, '0'), end: e.padStart(5, '0'), venue: venueName(tds[2]), minutes: parseInt(tds[3], 10) || null });
    } else if (tds.length >= 2 && /\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}/.test(tds[0])) {
      const pct = tds.map((x) => x.match(/^(\d+)%$/)).find(Boolean);
      if (pct) out.predict.push({ time: tds[0].replace(/\s+/g, ' ').slice(11, 16), pct: +pct[1] });
    }
  }
  return out;
}

function parseTimes(t) {
  const re = /(오전|오후)\s*(\d{1,2})\s*시\s*(?:(\d{1,2})\s*분)?|(\d{1,2})(?::(\d{2}))?\s*(PM|AM)|(\d{1,2}):(\d{2})|(\d{1,2})\s*시(?!간)/gi;
  const res = []; let m;
  while ((m = re.exec(t))) {
    let h, mi = 0;
    if (m[1]) { h = +m[2] % 12 + (m[1] === '오후' ? 12 : 0); mi = +(m[3] || 0); }
    else if (m[6]) { h = +m[4] % 12 + (/PM/i.test(m[6]) ? 12 : 0); mi = +(m[5] || 0); }
    else if (m[7]) { h = +m[7]; mi = +m[8]; }
    else { h = +m[9]; }
    res.push({ at: m.index, hm: `${pad(h)}:${pad(mi)}` });
  }
  return res;
}
export function parseEvents(html) {
  const h = strip(html);
  const items = [];
  for (const blk of h.split('class="info"').slice(1)) {
    const place = (blk.match(/class="place">([^<]*)</) || [])[1];
    const title = (blk.match(/class="title">([^<]*)</) || [])[1];
    const date = (blk.match(/class="date">\s*(\d{4}-\d{2}-\d{2})\s*~\s*(\d{4}-\d{2}-\d{2})/) || []);
    const time = text((blk.match(/class="time">([\s\S]*?)<\/small>/) || [])[1] || '');
    if (!place || !title || !date[1]) continue;
    const days = [];
    for (let d = new Date(date[1] + 'T00:00:00Z'); d <= new Date(date[2] + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + 1)) days.push(d.toISOString().slice(0, 10));
    const times = parseTimes(time);
    const wd = ['일', '월', '화', '수', '목', '금', '토'];
    for (const day of days) {
      const dd = new Date(day + 'T00:00:00Z');
      let hm = null;
      const listed = /\d{1,2}일/.test(time);
      if (listed && !new RegExp(`(^|[^0-9])${dd.getUTCDate()}일`).test(time)) continue; // 날짜가 적혀 있는데 이 날은 없으면 공연 없는 날
      // 1) "27일" 처럼 날짜가 적혀 있으면 그 뒤의 첫 시각
      const di = time.search(new RegExp(`(^|[^0-9])${dd.getUTCDate()}일`));
      if (di >= 0) hm = (times.find((x) => x.at > di) || {}).hm;
      // 2) 요일이 적혀 있으면 그 뒤의 첫 시각
      if (!hm) { const wi = time.search(new RegExp(`(\\(${wd[dd.getUTCDay()]}\\)|${wd[dd.getUTCDay()]}요일|(^|[\\s/])${wd[dd.getUTCDay()]}(?=\\s*(오전|오후|\\d)))`)); if (wi >= 0) hm = (times.find((x) => x.at >= wi) || {}).hm; }
      // 3) 날짜 수와 시각 수가 같으면 순서대로, 시각이 하나면 모든 날
      if (!hm && times.length === days.length) hm = times[days.indexOf(day)].hm;
      if (!hm && times.length === 1) hm = times[0].hm;
      // 공연 기간이 길면(전시·장기 공연) 날짜가 적힌 날만 넣는다
      if (!hm && days.length > 7) continue;
      items.push({ date: day, start: hm || '18:00', approx: !hm, venue: venueName(place), title: title.trim() });
    }
  }
  return items;
}

let cache = { at: 0, data: null };
let pcache = { at: 0, sum: null };
const kst = () => new Date(Date.now() + 9 * 3600 * 1000).toISOString();
async function parkingSum(get) {
  if (pcache.sum != null && Date.now() - pcache.at < 60 * 1000) return pcache;
  const j = JSON.parse(await get(PARKING_API));
  const n = Number((Array.isArray(j) ? j[0] : j).parking_sum);
  if (!Number.isFinite(n)) throw new Error('bad');
  pcache = { at: Date.now(), sum: n };
  return pcache;
}
export default async function handler(req, res) {
  const get = async (u) => { const r = await fetch(u, { headers: { 'User-Agent': 'Mozilla/5.0 (olpark-yebo)' }, signal: AbortSignal.timeout(8000) }); if (!r.ok) throw new Error(r.status); return r.text(); };
  if (!cache.data || Date.now() - cache.at >= 5 * 60 * 1000) {
    const data = { fetchedAt: new Date().toISOString(), parking: null, events: [], errors: [] };
    const [p, e] = await Promise.allSettled([get(PARKING_URL), get(EVENTS_URL)]);
    if (p.status === 'fulfilled') data.parking = parseParking(p.value); else data.errors.push('parking');
    if (e.status === 'fulfilled') data.events = parseEvents(e.value); else data.errors.push('events');
    cache = { at: Date.now(), data };
  }
  const data = { ...cache.data, parking: cache.data.parking ? { ...cache.data.parking } : { shows: [], predict: [] } };
  try {
    const ps = await parkingSum(get);
    const cap = (data.parking.live && data.parking.live.capacity) || CAPACITY;
    data.parking.live = { parked: ps.sum, capacity: cap, source: 'api' };
    data.parking.date = kst().slice(0, 10);
    data.parkingAt = new Date(ps.at).toISOString();
  } catch { if (!data.errors.includes('parkingApi')) data.errors = [...data.errors, 'parkingApi']; }
  res.setHeader('Cache-Control', 's-maxage=60');
  res.status(200).json(data);
}
