// 올팍 안전 365 — 안전 자동 운영판 (운영팀용)
// 실시간 데이터(기관 주차 1분 · 서울 실시간 인구 5분 · 지하철 도착 1.5분 · 공연 종료 시각)로
// 운영 단계를 자동 판정하고, 할 일 시간표·퇴장 예측·인원 배치·안내 문안을 자동으로 만든다.
// 단계 이름과 조치는 행정안전부 「다중운집인파사고 안전관리 가이드라인」(2024.9)의 여유·주의·위험 3단계를 따른다.

const $ = (s) => document.querySelector(s);
const pad = (n) => String(n).padStart(2, '0');
const dstr = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const todayStr = () => dstr(new Date());
const toMin = (t) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
const hm = (m) => `${pad(Math.floor((((m % 1440) + 1440) % 1440) / 60))}:${pad(((m % 60) + 60) % 60)}`;
const nowMin = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); };
const fmt = (n) => Math.round(n).toLocaleString();
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
};
async function getJ(u) { try { const r = await fetch(u, { signal: AbortSignal.timeout(8000) }); return r.ok ? await r.json() : null; } catch { return null; } }

// 수용 인원: 올림픽공원 홈페이지 '공연장 안내'(2026-11 확인). 야외 공간은 좌석 대신 면적.
// 위치: 오픈스트리트맵 지명 좌표(티켓링크 라이브 아레나는 지도에 없어 KSPO DOME과 우리금융아트홀 사이로 추정).
const VENUES = [
  { id: 'KSPO DOME', lat: 37.51922, lng: 127.12746, seats: 15000, note: '15,000석(동시 수용 14,594명)' },
  { id: '티켓링크 라이브 아레나', alias: ['핸드볼'], lat: 37.5174, lng: 127.1262, seats: 5003, note: '5,003석(이동석 2,100·고정석 2,903)' },
  { id: '올림픽홀', lat: 37.51474, lng: 127.12758, seats: 3152, note: '고정 2,452석 + 스탠딩 700' },
  { id: '우리금융아트홀', lat: 37.51673, lng: 127.12505, seats: 1184, note: '1,184석' },
  { id: 'K-아트홀', lat: 37.51648, lng: 127.12783, seats: 500, note: '최대 500명' },
  { id: '뮤즈라이브', lat: 37.51474, lng: 127.12758, seats: 237, note: '237석(올림픽홀 건물)' },
  { id: '88잔디마당', alias: ['88잔디'], lat: 37.51895, lng: 127.1252, area: 33000, note: '잔디광장 약 33,000㎡' },
  { id: '평화의광장', alias: ['평화의 광장', '평화의문'], lat: 37.51839, lng: 127.11593, area: 28000, note: '광장 약 28,000㎡' },
  // 체육시설: 공식 홈페이지에 관람석 수가 없어 운영자가 입력(입력 전에는 수용 대비를 계산하지 않음)
  { id: '올림픽수영장', alias: ['수영경기장', '수영장'], lat: 37.5209, lng: 127.12664, sport: true, note: '관람석 — 기관 입력' },
  { id: '벨로드롬', alias: ['사이클경기장'], lat: 37.5169, lng: 127.12333, sport: true, note: '관람석 — 기관 입력' },
  { id: '올림픽테니스경기장', alias: ['테니스경기장'], lat: 37.51543, lng: 127.12886, sport: true, note: '관람석 — 기관 입력' },
  { id: '실내테니스장', alias: ['실내테니스'], lat: 37.51458, lng: 127.12905, sport: true, note: '관람석 — 기관 입력' },
];
// 운영자가 입력한 수용 인원을 덮어쓴다
(function () { try { const c = JSON.parse(localStorage.getItem('ops_cap') || '{}'); VENUES.forEach((v) => { if (c[v.id]) { v.seats = c[v.id]; v.capUser = true; } }); } catch {} })();
// cap: 역이 1분에 들여보낼 수 있는 사람 수(추정). 방문객 화면과 같은 값.
const STATIONS = [
  { id: '올림픽공원역', lines: '5·9호선', lat: 37.5166, lng: 127.1311, cap: 300 },
  { id: '한성백제역', lines: '9호선', lat: 37.5164, lng: 127.1162, cap: 150 },
  { id: '몽촌토성역', lines: '8호선', lat: 37.5176, lng: 127.1127, cap: 150 },
];
const PARK_CAP = 2200;           // 북2·동2·남2문 주차 구역 정원(기관 주차 안내)
const BIG = 10000;               // 대규모 퇴장 기준(같은 시간대 종료 관객 합계)
// 서울시 인구 혼잡도 4단계 → 인파 안전 단계: '붐빔'만 주의(공원 전체 인원이라 밀집 위험과는 다름)
const PCLS = { 여유: 1, 보통: 1, '약간 붐빔': 1, 붐빔: 2 };
const STAGE = [null, { n: 1, name: '여유', cls: 1 }, { n: 2, name: '주의', cls: 3 }, { n: 3, name: '위험', cls: 4 }];
// 공연장에서 나오는 시간 분포(5분 단위, 종료 시각부터). 안내 없이 나갈 때와 분산 안내를 따를 때.
// 기관 실측이 없어 운영 경험치를 가정으로 둔다(화면 '근거와 한계'에 표시).
const OUT_NATURAL = [0.30, 0.25, 0.18, 0.12, 0.09, 0.06];
const OUT_GUIDED = [0.17, 0.17, 0.17, 0.17, 0.16, 0.16];

function distM(a, b) {
  const R = 6371000, r = Math.PI / 180;
  const x = Math.sin(((b.lat - a.lat) * r) / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lng - a.lng) * r) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}
const walkMin = (m) => Math.max(1, Math.round((m * 1.3) / 75));

let MODEL = null, EVENTS = [], LIVE = null, PEOPLE = null, LOG = null, SEL = null; // SEL: 고른 퇴장 묶음(종료 시각)
const P = store.get('ops_param', { follow: 30, perStaff: 200 }); // 분산 안내를 따르는 비율(%), 요원 1명이 10분에 맡을 인원

// ---------- 데이터 ----------
function venueOf(name) { const n = String(name || ''); return VENUES.find((v) => n.includes(v.id) || (v.alias || []).some((a) => n.includes(a))) || null; }
function eventsOn(date) {
  const list = [...EVENTS, ...store.get('ops_plan', [])].filter((e) => e.date === date).map((e) => ({ ...e }));
  const key = (e) => `${(venueOf(e.venue) || {}).id || e.venue}|${e.start}`;
  const have = new Set(list.map(key));
  for (const e of (LIVE && LIVE.events) || []) {
    if (e.date !== date || have.has(key(e))) continue;
    const v = venueOf(e.venue);
    list.push({ ...e, audience: Math.round(((v && v.seats) || 3000) * 0.9), src: '기관(좌석 90% 가정)' });
    have.add(key(e));
  }
  const shows = LIVE && LIVE.parking && LIVE.parking.date === date ? LIVE.parking.shows || [] : [];
  return list.map((e) => {
    const s = shows.find((x) => (venueOf(x.venue) || {}).id === (venueOf(e.venue) || {}).id && x.start === e.start);
    const v = venueOf(e.venue), key = `${v ? v.id : e.venue}|${e.start}`;
    const len = e.len || (s && s.end ? toMin(s.end) - toMin(e.start) : 150);
    const shift = (store.get(`ops_shift_${date}`, {})[key]) || 0, audFix = store.get(`ops_aud_${date}`, {})[key];
    const st = toMin(e.start) + shift;
    return { ...e, v, key, st, len, end: st + len, shift, endOfficial: !!(s && s.end) || !!e.len, aud: Number(audFix != null ? audFix : e.audience || 0), audFixed: audFix != null };
  }).filter((e) => e.v).sort((a, b) => a.end - b.end);
}
// 종료 시각이 30분 안에 몰리는 공연을 한 묶음으로 본다(동시 퇴장)
function groupsOn(date) {
  const ev = eventsOn(date), out = [];
  for (const e of ev) {
    const g = out.find((x) => Math.abs(x.end - e.end) <= 30);
    if (g) { g.list.push(e); g.aud += e.aud; g.end = Math.min(g.end, e.end); } else out.push({ end: e.end, aud: e.aud, list: [e] });
  }
  return out;
}

// ---------- 퇴장 예측 ----------
// 역별 배정: 안내 없이 → 가장 가까운 역 85%, 안내 → 걷는 시간 + 대기 시간이 같아지도록 나눔
function stationSplit(v, people, guided) {
  const st = STATIONS.map((s) => ({ ...s, walk: walkMin(distM(v, s)) }));
  if (!guided) {
    const near = st.slice().sort((a, b) => a.walk - b.walk)[0];
    return st.map((s) => ({ s, walk: s.walk, people: s === near ? people * 0.85 : people * 0.075 }));
  }
  let share = st.map(() => people / st.length);
  const wait = (p, s) => p / s.cap / 2;
  for (let k = 0; k < 300; k++) {
    const t = st.map((s, i) => s.walk + wait(share[i], s));
    const hi = t.indexOf(Math.max(...t)), lo = t.indexOf(Math.min(...t));
    const mv = Math.min(share[hi], people * 0.005);
    share[hi] -= mv; share[lo] += mv;
  }
  return st.map((s, i) => ({ s, walk: s.walk, people: share[i] }));
}
// f: 분산 안내를 따르는 비율(0~1). 5분 단위로 역 도착 인원과 대기 줄을 계산한다.
function exitModel(g, f) {
  const subwayShare = (MODEL && MODEL.subwayShare) || 0.686;
  const BINS = 24; // 종료 후 2시간
  const arrive = STATIONS.map(() => new Array(BINS).fill(0));
  const venueOut = new Map();
  for (const e of g.list) {
    const off = Math.round((e.end - g.end) / 5);
    const out = new Array(BINS).fill(0);
    for (const [prof, frac] of [[OUT_NATURAL, 1 - f], [OUT_GUIDED, f]]) prof.forEach((p, i) => { if (off + i < BINS) out[off + i] += e.aud * frac * p; });
    venueOut.set(e.v.id, out);
    const sub = e.aud * subwayShare;
    for (const [guided, frac, prof] of [[false, 1 - f, OUT_NATURAL], [true, f, OUT_GUIDED]]) {
      stationSplit(e.v, sub * frac, guided).forEach((x, si) => {
        const lag = Math.round(x.walk / 5);
        prof.forEach((p, i) => { const b = off + i + lag; if (b < BINS) arrive[si][b] += x.people * p; });
      });
    }
  }
  const st = STATIONS.map((s, si) => {
    let q = 0, peakQ = 0, peakAt = 0, peakIn = 0, peakInAt = 0;
    arrive[si].forEach((a, b) => {
      q = Math.max(0, q + a - s.cap * 5);
      if (q > peakQ) { peakQ = q; peakAt = b; }
      if (a > peakIn) { peakIn = a; peakInAt = b; }
    });
    const total = arrive[si].reduce((x, y) => x + y, 0);
    return { s, total, peakQ, peakAt: g.end + peakAt * 5, wait: Math.round(peakQ / s.cap), peakIn10: peakIn * 2, peakInAt: g.end + peakInAt * 5 };
  });
  // 차량: 2025년 입출차 기록에서 구한 관객 1천 명당 차량 수, 10분당 출차 처리량
  const carsModel = (((MODEL && MODEL.carsPer1000) || 96.7) * g.aud) / 1000;
  const rate10 = (MODEL && MODEL.exitRate10) || 207;
  const isToday = $('#opsDate').value === todayStr();
  const parked = isToday && LIVE && LIVE.parking && LIVE.parking.live ? LIVE.parking.live.parked : null;
  const cars = Math.max(carsModel, parked && g.isMain && nowMin() < g.end ? parked * 0.8 : 0); // 오늘 가장 큰 공연 묶음은 실측 주차 대수의 80%가 공연 차량이라고 보고 큰 쪽을 쓴다
  const go = (MODEL && MODEL.gateOut) || { 동2문: 35.5, 북2문: 29.2, 남2문: 19.5 };
  const main = ['동2문', '북2문', '남2문'], sum = main.reduce((a, k) => a + (go[k] || 0), 0);
  const gates = main.map((k) => ({ g: k, cars: (cars * (go[k] || 0)) / sum }));
  return { st, venueOut, cars, carsModel, parked, clearMin: Math.round((cars / rate10) * 10), gates, subway: g.aud * subwayShare };
}

// ---------- 단계 자동 판정 ----------
function judge(date) {
  const ind = [];
  const isToday = date === todayStr(), n = nowMin();
  const pk = LIVE && LIVE.parking && LIVE.parking.live;
  if (isToday && pk) {
    const r = pk.parked / PARK_CAP, rate = parkRate();
    const lv = r >= 1 ? 3 : r >= 0.9 ? 2 : 1;
    ind.push({ k: '주차장', traffic: true, lv, val: `${fmt(pk.parked)}대 / 정원 ${fmt(PARK_CAP)}대 (${Math.round(r * 100)}%)${rate != null ? ` · 최근 1분에 ${rate >= 0 ? '+' : ''}${rate.toFixed(1)}대` : ''}`,
      why: lv === 3 ? '기관 집계 대수가 정원(2,200대)보다 많습니다. 정원을 넘는 이유(집계 기준)는 기관 자료로 확인되지 않았습니다.' : lv === 2 ? '90% 이상 찼습니다. 곧 만차입니다.' : '여유가 있습니다.',
      src: '한국체육산업개발 실시간 주차현황(1분)' });
  }
  if (isToday && PEOPLE && PEOPLE.level) {
    const lv = PCLS[PEOPLE.level] || 1;
    const next = (PEOPLE.forecast || []).slice(0, 4), worst = next.reduce((a, x) => Math.max(a, PCLS[x.level] || 1), 1);
    ind.push({ k: '공원 안 인파', lv, val: `${PEOPLE.level} · ${fmt(PEOPLE.min)}~${fmt(PEOPLE.max)}명 (${PEOPLE.time.slice(11)} 기준)`,
      why: worst > lv ? `앞으로 4시간 안에 '${next.find((x) => (PCLS[x.level] || 1) === worst).level}'까지 오를 것으로 예측됩니다.` : '예측상 더 붐비지 않습니다.',
      src: '서울시 실시간 도시데이터(인구, 5분)' });
  }
  const gs = groupsOn(date);
  const left = isToday ? gs.filter((x) => n <= x.end + 90) : gs;
  const big = left.slice().sort((a, b) => b.aud - a.aud)[0];
  const g = (SEL && left.find((x) => x.end === SEL)) || big;
  if (g) g.isMain = g === big;
  // 운영 단계는 남은 모든 묶음 중 가장 높은 것으로(고른 묶음과 상관없이)
  for (const x of left) {
    const t = isToday ? n - x.end : null;
    x.lv = x.aud >= BIG ? (t == null ? 3 : t >= -30 && t <= 60 ? 3 : t >= -120 ? 2 : 1) : x.aud >= 3000 ? (t == null ? 2 : t >= -30 && t <= 40 ? 2 : 1) : 1;
  }
  // 건물별 상태: 건물마다 지금 단계(입장·공연·퇴장, 관객 수, 같은 시간에 끝나는 다른 건물)를 판정하고 가장 높은 단계를 쓴다
  const BS = buildingStatus(date);
  const bTop = BS.filter((b) => b.lv === Math.max(1, ...BS.map((x) => x.lv)));
  if (BS.length) ind.push({ k: '건물별 상태', lv: Math.max(1, ...BS.map((x) => x.lv)), val: bTop.map((b) => `${b.v.id} ${b.phase}`).join(' · '), why: bTop[0].why, src: '공연 일정·관객 수·종료 시각' });
  const stage = Math.max(1, ...ind.filter((x) => !x.traffic).map((x) => x.lv));
  const traffic = ind.find((x) => x.traffic) || null;
  return { ind, stage, g, left, isToday, traffic, BS };
}
function buildingStatus(date) {
  const evs = eventsOn(date), isToday = date === todayStr(), n = nowMin(), out = [];
  for (const v of VENUES) {
    const list = evs.filter((e) => e.v.id === v.id);
    if (!list.length) continue;
    // 지금과 가장 관련 있는 공연: 진행 중·임박 → 다음 → 마지막
    const e = isToday ? (list.find((x) => n >= x.st - 60 && n < x.end + 30) || list.find((x) => x.st - 60 > n) || list[list.length - 1]) : list.slice().sort((a, b) => b.aud - a.aud)[0];
    const big = e.aud >= BIG, mid = e.aud >= 3000;
    // 같은 시간대(종료 30분 안)에 끝나는 다른 건물
    const co = evs.filter((x) => x.v.id !== v.id && Math.abs(x.end - e.end) <= 30);
    const coAud = e.aud + co.reduce((a, x) => a + x.aud, 0), coBig = coAud >= BIG;
    let phase, lv = 1, why = '';
    const exitLv = big || coBig ? 3 : mid ? 2 : 1;
    if (!isToday) { phase = `${hm(e.st)}~${hm(e.end)}`; lv = exitLv; why = `퇴장(${hm(e.end)}) 기준 예상 단계입니다.`; }
    else if (n < e.st - 60) { phase = `예정 ${hm(e.st)} 시작`; lv = 1; why = `입장은 ${hm(e.st - 60)}부터 몰립니다.`; }
    else if (n < e.st) { phase = '입장 중'; lv = big ? 2 : 1; why = big ? '관객 1만 명 이상 공연의 입장 시간입니다.' : '입장 시간입니다.'; }
    else if (n < e.end) {
      const left = e.end - n;
      phase = `공연 중 · ${hm(e.end)} 종료`;
      lv = left <= 30 ? exitLv : left <= 60 ? Math.min(exitLv, 2) : 1;
      why = left <= 60 ? `${left}분 뒤 퇴장이 시작됩니다${co.length ? ` — ${co.map((x) => x.v.id).join('·')}와 함께 끝나 약 ${fmt(coAud)}명이 동시에 나옵니다` : ''}.` : `종료 60분 전(${hm(e.end - 60)})부터 주의, 30분 전(${hm(e.end - 30)})부터 ${STAGE[exitLv].name}로 오릅니다.`;
    } else if (n < e.end + 30) { phase = '퇴장 중'; lv = exitLv; why = `${co.length ? `${co.map((x) => x.v.id).join('·')}와 함께 약 ${fmt(coAud)}명이 나오는 중입니다.` : `약 ${fmt(e.aud)}명이 나오는 중입니다.`}`; }
    else { phase = '종료'; lv = 1; why = `${hm(e.end)}에 끝났습니다.`; }
    if (!e.endOfficial && /퇴장|종료|공연 중/.test(phase)) why += ' (종료 시각은 시작 후 150분으로 추정)';
    out.push({ v, e, phase, lv, why, co, coAud, occ: v.seats ? e.aud / v.seats : null });
  }
  return out.sort((a, b) => b.lv - a.lv || b.e.aud - a.e.aud);
}
// ---------- 한눈에 보는 현황(누가 봐도 알 수 있게 문장으로) ----------
function nearSt(v) { return STATIONS.map((s) => ({ s, w: walkMin(distM(v, s)) })).sort((a, b) => a.w - b.w)[0]; }
function overviewHtml(J) {
  const date = $('#opsDate').value || todayStr(), isToday = date === todayStr(), n = nowMin();
  const evs = eventsOn(date);
  if (!evs.length) return `<div class="card ov"><h3>한눈에 보는 현황</h3><p class="muted">이 날 등록된 공연이 없습니다.</p></div>`;
  const share = (MODEL && MODEL.subwayShare) || 0.686;
  // 1) 관객이 몰려 나오는 시간: 종료 시각이 30분 안에 몰리는 묶음
  const crunch = groupsOn(date).map((g) => {
    const lv = g.aud >= BIG ? 3 : g.aud >= 3000 ? 2 : 1;
    const ns = nearSt(g.list[0].v), st = Math.round(g.aud * share * 0.85);
    const past = isToday && n > g.end + 30;
    return { g, lv, ns, st, past };
  });
  const next = crunch.filter((c) => !c.past).sort((a, b) => b.lv - a.lv || a.g.end - b.g.end)[0];
  const head = next ? `${next.lv >= 3 ? '가장 주의할 때' : '다음 퇴장'}: <b>${hm(next.g.end)}</b> ${next.g.list.map((e) => e.v.id).join(' · ')} ${next.g.list.length > 1 ? '동시 퇴장' : '퇴장'} — 약 <b>${fmt(next.g.aud)}명</b>이 한꺼번에 나옵니다${next.lv >= 3 ? ` <span class="badge b4">${hm(next.g.end - 30)}부터 위험</span>` : ''}` : '오늘 남은 시간에 관객이 몰려 나오는 공연이 없습니다.';
  const crunchRows = crunch.map((c) => `<li class="${c.past ? 'past' : ''}"><span class="tm">${hm(c.g.end)}</span><span class="badge b${STAGE[c.lv].cls}">${STAGE[c.lv].name}</span><span><b>${c.g.list.map((e) => e.v.id).join(' + ')}</b> ${c.g.list.length > 1 ? '동시 ' : ''}퇴장 약 ${fmt(c.g.aud)}명 → ${c.ns.s.id} 쪽으로 약 ${fmt(c.st)}명${c.past ? ' · 지남' : ''}</span></li>`).join('');
  // 2) 건물별 한 줄: 무엇을, 몇 명 중 몇 명, 지금 어떤지, 무엇을 관리해야 하는지
  const BS = J.BS || buildingStatus(date);
  const rows = BS.map((b) => {
    const e = b.e, v = b.v, need = [];
    const occ = b.occ;
    if (occ != null && occ >= 0.9) need.push(`<b>좌석의 ${Math.round(occ * 100)}%</b>(관객 수 예상치 기준) — 거의 매진입니다.`);
    else if (occ != null && occ >= 0.7) need.push(`좌석의 ${Math.round(occ * 100)}%(관객 수 예상치 기준)입니다.`);
    if (b.co.length) need.push(`<b>${b.co.map((x) => x.v.id).join('·')}와 같은 시간(${hm(e.end)} 무렵)에 끝납니다</b> — 두 곳 관객 약 ${fmt(b.coAud)}명이 동시에 나오므로 퇴장 시간을 나눠야 합니다.`);
    if (e.aud >= BIG) { const ns = nearSt(v); need.push(`관객 1만 명 이상 — 가장 가까운 ${ns.s.id}(걸어서 ${ns.w}분)에 약 ${fmt(e.aud * share * 0.85)}명이 몰립니다. 다른 역으로 나눠 안내합니다.`); }
    if (b.phase === '입장 중') need.push('지금 입장 시간입니다(시작 60분 전부터).');
    if (!need.length) need.push(b.phase === '종료' ? '공연이 끝났습니다.' : '특별한 관리가 필요 없습니다.');
    const pct = occ != null ? Math.min(100, Math.round(occ * 100)) : null;
    return `<tr class="l${b.lv}"><td><b>${v.id}</b><small>${v.seats ? `수용 ${fmt(v.seats)}석` : v.area ? `${fmt(v.area)}㎡` : '관람석 미입력'}</small></td>
      <td><b>${hm(e.st)}~${hm(e.end)}</b><small>${e.title}</small></td>
      <td><b>${fmt(e.aud)}명</b>${pct != null ? `<div class="occ"><i style="width:${pct}%" class="o${occ >= 0.9 ? 3 : occ >= 0.7 ? 2 : 1}"></i></div><small>수용의 ${Math.round(occ * 100)}%</small>` : ''}</td>
      <td><b>${b.phase}</b><small>${b.why}</small></td>
      <td>${need.map((x) => `<div class="need">${x}</div>`).join('')}</td>
      <td><span class="badge b${STAGE[b.lv].cls}">${STAGE[b.lv].name}</span></td></tr>`;
  }).join('');
  const none = VENUES.filter((v) => !evs.some((e) => e.v.id === v.id)).map((v) => v.id);
  return `<div class="card ov"><h3>한눈에 보는 현황 <small>${isToday ? `오늘 ${hm(n)} 기준` : date}</small></h3>
    <div class="ov-head l${next ? next.lv : 1}">${head}</div>
    <h4>오늘 관객이 몰려 나오는 시간</h4><ul class="crunch">${crunchRows}</ul>
    <h4>건물별 현황</h4>
    <table class="ops-t ovt"><thead><tr><th>건물</th><th>공연</th><th>관객</th><th>지금</th><th>관리가 필요한 점</th><th>지금 단계</th></tr></thead><tbody>${rows}</tbody></table>
    ${none.length ? `<small class="ops-note">오늘 공연·경기가 없는 곳: ${none.join(', ')}</small>` : ''}</div>`;
}
function parkRate() {
  const pts = (LOG && LOG.points) || [];
  if (pts.length < 2) return null;
  const a = pts[pts.length - 1], cut = toMin(a.t) - 15;
  const b = pts.slice().reverse().find((p) => toMin(p.t) <= cut) || pts[0];
  const dt = toMin(a.t) - toMin(b.t);
  return dt >= 5 ? (a.n - b.n) / dt : null;
}

// ---------- 화면 ----------
function renderStage(J) {
  const S = STAGE[J.stage];
  const act = {
    1: '평상시 운영. 이 화면이 1분마다 자동으로 다시 판정합니다.',
    2: '동선 관리 준비: 공연장 출구·역 방향 일방통행 동선을 정하고 요원을 배치합니다. 방문객 화면에 분산 귀가 안내가 자동으로 켜져 있습니다.',
    3: '진입 통제·분산 퇴장: 붐비는 곳의 진입을 막고, 공연장별 퇴장 시각을 나누며, 역 출입구를 들어가는 곳과 나가는 곳으로 나눠 운영합니다. 필요하면 역에 교차 정차·무정차 통과를 요청합니다.',
  }[J.stage];
  const T = J.traffic, tName = T ? (T.lv >= 3 ? '주차 정원 초과' : T.lv === 2 ? '주차 만차 임박' : '') : '';
  const hot = (J.BS || []).filter((b) => b.lv >= 2);
  const why = [hot.map((b) => `${b.v.id} ${STAGE[b.lv].name}(${b.phase})`).join(' · '), ...J.ind.filter((x) => x.k === '공원 안 인파' && x.lv >= 2).map((x) => `공원 인파 ${x.val.split(' · ')[0]}`)].filter(Boolean).join(' · ') || '모든 건물 여유';
  $('#opsStrip').innerHTML = `<button class="strip st${S.n}" data-go="now"><span class="badge b${S.cls}">인파 안전 ${S.n}단계 ${S.name}</span>${tName ? `<span class="badge b${STAGE[T.lv].cls} tb">${tName} ${T.val.match(/\((\d+%)\)/) ? T.val.match(/\((\d+%)\)/)[1] : ''}</span>` : ''}<span>${why}</span></button>
`;
  $('#opsStrip').querySelector('[data-go]').addEventListener('click', () => showPane('now'));
  $('#opsStage').innerHTML = overviewHtml(J) + `<div class="legend"><b>인파 안전 단계</b><span><i class="badge b1">1 여유</i>공연 중·예정·종료</span><span><i class="badge b3">2 주의</i>1만 명 이상 입장 중 · 종료 60분 전 · 3천 명 이상 퇴장 · 서울시 인파 '붐빔'</span><span><i class="badge b4">3 위험</i>1만 명 이상(함께 끝나는 건물 포함) 종료 30분 전~퇴장 30분</span><b class="lg2">주차·교통 경보</b><span>만차 임박 90% · 정원 초과 100% <small>(인파 단계와 별도)</small></span><small class="lgsrc">단계 이름·조치: 행정안전부 다중운집인파사고 안전관리 가이드라인 · 수치 기준: 올팍 안전 365 자체 기준(추정치 포함)</small></div>` + `<div class="card st st${S.n}"><div class="st-top"><span class="st-lbl">${J.isToday ? '지금 인파 안전 단계' : '이날 예상 최고 단계'}</span><span class="badge b${S.cls}">${S.n}단계 ${S.name}</span><button id="opsNoti" class="btn small">${'Notification' in window && Notification.permission === 'granted' ? '경보 알림 켜짐' : '단계가 오르면 알림 받기'}</button></div>
    <p class="st-act">${act}</p>
    ${J.left.length > 1 ? `<div class="grp"><span>퇴장 묶음 고르기</span>${J.left.map((x) => `<button class="btn small ${J.g === x ? 'on' : ''}" data-g="${x.end}">${hm(x.end)} 종료 · ${x.list.map((e) => e.v.id).join('+')} · ${fmt(x.aud)}명</button>`).join('')}</div>` : ''}
    <table class="ops-t"><thead><tr><th>인파 안전 지표</th><th>지금 값</th><th>판정</th></tr></thead><tbody>${J.ind.filter((x) => !x.traffic).map((x) => `<tr><td><b>${x.k}</b><small>${x.src}</small></td><td>${x.val}<small>${x.why}</small></td><td><span class="badge b${STAGE[x.lv].cls}">${STAGE[x.lv].name}</span></td></tr>`).join('') || '<tr><td colspan="3">오늘 판정할 실시간 자료가 아직 없습니다.</td></tr>'}</tbody></table>
    ${T ? `<table class="ops-t"><thead><tr><th>주차·교통 경보</th><th>지금 값</th><th>경보</th></tr></thead><tbody><tr><td><b>${T.k}</b><small>${T.src}</small></td><td>${T.val}<small>${T.why}${T.lv >= 2 ? ' 할 일: 북2·동2·남2문 진입 통제·우회 안내, 갓길 주차 단속 요청, 방문객 화면은 지하철 안내를 먼저 보여 줍니다.' : ''}</small></td><td>${T.lv >= 2 ? `<span class="badge b${STAGE[T.lv].cls}">${tName}</span>` : '<span class="badge b1">정상</span>'}</td></tr></tbody></table>` : ''}
    <small class="ops-note">인파 안전 단계는 사람이 몰리는 정도로만 정하고(지표 중 가장 높은 값), 주차는 별도 경보로 봅니다. 단계 이름과 조치: 행정안전부 「다중운집인파사고 안전관리 가이드라인」(2024.9) 3단계(여유·주의·위험). 이 가이드라인의 원래 기준은 1㎡당 인원(2명 이하·3~4명·5명 이상)이며, 밀집도를 직접 재지 못해 건물별 관객 수와 입장·공연·퇴장 시각으로 대신 판정합니다. 종료 시각이 기관 안내에 없으면 시작 후 150분으로 추정합니다.</small></div>`;
  $('#opsStage').querySelectorAll('[data-g]').forEach((b) => b.addEventListener('click', () => { SEL = +b.dataset.g; renderAll(); }));
  $('#opsNoti').addEventListener('click', async () => { if ('Notification' in window) { await Notification.requestPermission(); renderAll(); } });
}

function tasksFor(g, ex, J) {
  const E = g.end, big = g.aud >= BIG, multi = g.list.length > 1;
  const near = ex.st.slice().sort((a, b) => b.total - a.total)[0];
  const T = [
    { t: E - 120, k: 'plan', x: `운영 단계·배치표 확정, 요원 브리핑 (이 화면 인쇄)${multi ? ` — ${g.list.map((e) => e.v.id).join('·')} 동시 퇴장` : ''}` },
    { t: E - 90, k: 'park', x: '주차장 90% 이상이면 북2·동2·남2문 진입 통제·우회 안내, 갓길 주차 단속 요청', on: () => J.ind.some((i) => i.k === '주차장' && i.lv >= 2) },
    { t: E - 60, k: 'cone', x: '출차 동선 콘·안내판 설치, 출입문(동2·북2·남2문) 교통 유도 요원 배치' },
    { t: E - 30, k: 'post', x: `공연장 출구·역 출입구 요원 배치 완료. ${near.s.id}에 협조 요청(출입구 들어가기·나가기 분리, 필요 시 교차 정차)`, need: big },
    { t: E - 10, k: 'ann0', x: '공연장 안 분산 퇴장 안내 방송 준비(아래 문안)' },
    { t: E, k: 'w1', x: '공연 종료 — 1차 퇴장 방송, 역 방향 일방통행 운영 시작' },
    { t: E + 10, k: 'w2', x: '2차 퇴장 안내 방송', need: big },
    { t: E + 20, k: 'w3', x: '3차 퇴장 안내 방송', need: big },
    { t: E + 30, k: 'chk', x: '역 대기 줄·공원 인파 확인 — 위험이면 역에 무정차 통과 협의' },
    { t: E + Math.max(40, Math.min(ex.clearMin, 150)), k: 'end', x: '출차가 대부분 빠질 시각 — 주차 대수·인파가 여유로 내려가면 단계 해제·운영 기록 저장' },
  ];
  return T.filter((x) => x.need !== false);
}
function renderTodo(J, date) {
  const g = J.g;
  if (!g) { $('#opsTodo').innerHTML = '<div class="card"><h3>할 일 시간표</h3><p class="muted">이 날 등록된 공연이 없습니다.</p></div>'; return; }
  const ex = exitModel(g, P.follow / 100);
  const T = tasksFor(g, ex, J), isToday = date === todayStr(), n = nowMin();
  const done = store.get(`ops_done_${date}`, {});
  const nextIdx = isToday ? T.findIndex((x) => !done[x.k] && x.t >= n - 5) : -1;
  $('#opsTodo').innerHTML = `<div class="card"><h3>할 일 시간표 <small>${hm(g.end)} 종료 기준 자동 생성</small></h3><ol class="todo">${T.map((x, i) => {
    const st = done[x.k] ? 'done' : isToday && x.t < n - 5 ? 'late' : i === nextIdx ? 'now' : '';
    return `<li class="${st}"><label><input type="checkbox" data-k="${x.k}" ${done[x.k] ? 'checked' : ''}><span class="tt">${hm(x.t)}</span><span>${x.x}${x.on && x.on() ? ' <b class="hot">지금 해당</b>' : ''}${done[x.k] ? `<small>완료 ${done[x.k]}</small>` : st === 'late' ? '<small>시각 지남 · 확인 필요</small>' : st === 'now' ? '<small>다음 할 일</small>' : ''}</span></label></li>`;
  }).join('')}</ol></div>`;
  $('#opsTodo').querySelectorAll('input[data-k]').forEach((c) => c.addEventListener('change', () => {
    const d = store.get(`ops_done_${date}`, {});
    if (c.checked) { d[c.dataset.k] = hm(nowMin()); logAdd(date, `할 일 완료: ${T.find((x) => x.k === c.dataset.k).x.slice(0, 30)}`); } else delete d[c.dataset.k];
    store.set(`ops_done_${date}`, d); renderTodo(J, date); renderLog(date);
  }));
}

function lvOfWait(w) { return w >= 15 ? 3 : w >= 5 ? 2 : 1; }
function renderExit(J) {
  const g = J.g;
  if (!g) { $('#opsExit').innerHTML = ''; return; }
  const A = exitModel(g, 0), B = exitModel(g, P.follow / 100);
  $('#opsExit').innerHTML = `<div class="card"><h3>퇴장 예측 <small>${hm(g.end)} 종료 · ${fmt(g.aud)}명</small></h3>
    <div class="row ops-param"><label>분산 안내를 따르는 관객 <input type="number" id="pFollow" min="0" max="100" step="5" value="${P.follow}">%</label></div>
    <b>지하철역</b> <small>(지하철 이용 약 ${fmt(A.subway)}명)</small>
    <table class="ops-t"><thead><tr><th>역</th><th>안내 없이</th><th>분산 안내 ${P.follow}%</th></tr></thead><tbody>${A.st.map((a, i) => {
      const b = B.st[i];
      return `<tr><td><b>${a.s.id}</b><small>${a.s.lines} · 1분에 약 ${a.s.cap}명 들어감(추정)</small></td><td>${fmt(a.total)}명<small>최대 대기 ${a.wait}분 · ${fmt(a.peakQ)}명 줄 (${hm(a.peakAt)})</small><span class="badge b${STAGE[lvOfWait(a.wait)].cls}">${STAGE[lvOfWait(a.wait)].name}</span></td><td>${fmt(b.total)}명<small>최대 대기 ${b.wait}분 · ${fmt(b.peakQ)}명 줄</small><span class="badge b${STAGE[lvOfWait(b.wait)].cls}">${STAGE[lvOfWait(b.wait)].name}</span></td></tr>`;
    }).join('')}</tbody></table>
    <b>차량</b> <small>(출차 예상 약 ${fmt(A.cars)}대${A.parked ? ` · 지금 주차 ${fmt(A.parked)}대` : ''})</small>
    <table class="ops-t"><thead><tr><th>출입문</th><th>출차 대수</th></tr></thead><tbody>${A.gates.map((x) => `<tr><td><b>${x.g}</b></td><td>약 ${fmt(x.cars)}대</td></tr>`).join('')}</tbody></table>
    <p class="ops-note">한꺼번에 나가면 출차가 모두 끝나기까지 약 <b>${A.clearMin}분</b>(출입문 처리량 10분에 ${(MODEL && MODEL.exitRate10) || 207}대 기준). 방문객 화면은 이 시간을 2~4개 출차 시각으로 나눠 휴대폰마다 배정합니다.</p></div>`;
  $('#pFollow').addEventListener('change', (e) => { P.follow = Math.max(0, Math.min(100, Number(e.target.value) || 0)); store.set('ops_param', P); renderAll(); });
}

function renderStaff(J) {
  const g = J.g;
  if (!g) { $('#opsStaff').innerHTML = ''; return; }
  const ex = exitModel(g, P.follow / 100), rows = [];
  const need = (per10, lv) => Math.max(lv >= 3 ? 4 : lv >= 2 ? 2 : 1, Math.ceil(per10 / P.perStaff));
  for (const e of g.list) {
    const out = ex.venueOut.get(e.v.id) || [];
    let pk = 0, at = 0; for (let i = 0; i + 1 < out.length; i++) { const s = out[i] + out[i + 1]; if (s > pk) { pk = s; at = i; } }
    const lv = e.aud >= BIG ? 3 : e.aud >= 3000 ? 2 : 1;
    rows.push({ w: `${e.v.id} 출구 앞`, at: g.end + at * 5, p: pk, lv, n: need(pk, lv), x: '출구별로 나눠 내보내기, 역 방향 일방통행, 멈추지 않게 안내' });
  }
  ex.st.forEach((s) => { const lv = lvOfWait(s.wait); if (s.total < 200) return; rows.push({ w: `${s.s.id} 출입구`, at: s.peakInAt, p: s.peakIn10, lv, n: need(s.peakIn10, lv), x: lv >= 3 ? '들어가는 곳·나가는 곳 분리, 대기 줄을 역 밖 넓은 곳에 만들기, 역과 무정차 협의' : '계단·개찰구 앞 멈춤 방지, 다른 역 안내' }); });
  const glv = ex.clearMin >= 60 ? 3 : ex.clearMin >= 30 ? 2 : 1;
  ex.gates.forEach((x) => { if (x.cars < 50) return; rows.push({ w: `${x.g} 출차 출입문`, at: g.end, p: x.cars, lv: glv, n: glv >= 3 ? 3 : 2, x: `차량·보행자 분리, 횡단 지점 신호 유도 · 다 빠지는 데 약 ${ex.clearMin}분`, car: true }); });
  if (g.list.length > 1) rows.push({ w: `${g.list.map((e) => e.v.id).join('·')} 합류 동선`, at: g.end, p: g.aud * 0.3, lv: 3, n: 4, x: '두 공연장 관객이 만나는 길목에서 흐름 나누기(한쪽은 다른 역으로)' });
  rows.sort((a, b) => b.lv - a.lv || b.p - a.p);
  const total = rows.reduce((a, r) => a + r.n, 0);
  $('#opsStaff').innerHTML = `<div class="card"><h3>인원 배치 권고 <small>모두 약 ${total}명</small></h3>
    <div class="row ops-param"><label>요원 1명이 10분에 맡을 인원 <input type="number" id="pStaff" min="50" max="1000" step="50" value="${P.perStaff}">명</label></div>
    <table class="ops-t"><thead><tr><th>위치</th><th>가장 붐빌 때</th><th>단계</th><th>권장 인원</th></tr></thead><tbody>${rows.map((r) => `<tr><td><b>${r.w}</b><small>${r.x}</small></td><td>${hm(r.at)}<small>${r.car ? `출차 약 ${fmt(r.p)}대` : `10분에 약 ${fmt(r.p)}명`}</small></td><td><span class="badge b${STAGE[r.lv].cls}">${STAGE[r.lv].name}</span></td><td><b>${r.n}명</b></td></tr>`).join('')}</tbody></table>
    <small class="ops-note">인원 산정: 10분당 인원 ÷ 요원 1명이 맡을 인원(위 칸에서 기관 기준으로 바꾸세요). 위험 지점은 최소 4명, 주의 지점은 최소 2명. 행정안전부 가이드라인에는 인원 대비 요원 수 비율이 없어 이 값은 참고용 자체 기준입니다.</small></div>`;
  $('#pStaff').addEventListener('change', (e) => { P.perStaff = Math.max(50, Number(e.target.value) || 200); store.set('ops_param', P); renderAll(); });
}

function renderMsg(J) {
  const g = J.g;
  if (!g) { $('#opsMsg').innerHTML = ''; return; }
  const ex = exitModel(g, P.follow / 100);
  const st = ex.st.filter((s) => s.total >= 200).sort((a, b) => b.total - a.total);
  const pct = (s) => Math.round((s.total / ex.st.reduce((a, x) => a + x.total, 0)) * 100);
  const msgs = [
    { k: '공연 종료 직후 방송', x: `오늘 공연을 찾아 주셔서 감사합니다. 지금 많은 관객이 한꺼번에 나가고 있습니다. 안전을 위해 서두르지 마시고 안내 요원의 지시에 따라 천천히 이동해 주십시오. ${st.length > 1 ? `${st[0].s.id}이 매우 붐빕니다. ${st.slice(1).map((s) => s.s.id).join(', ')}도 이용해 주십시오.` : ''} 차량은 ${hm(g.end + 15)} 이후 출차하시면 기다리는 시간이 줄어듭니다.` },
    { k: '10분 뒤 방송', x: `지금 역과 출구가 가장 붐비는 시간입니다. 공원 안 쉼터나 식당에서 잠시 쉬었다가 ${hm(g.end + 20)} 이후 이동하시면 안전하고 빠릅니다. 계단에서는 멈추지 마시고 오른쪽으로 걸어 주십시오.` },
    { k: '전광판(짧게)', x: `지금 ${st[0] ? st[0].s.id : '역'} 혼잡 · ${hm(g.end + 20)} 이후 이동 권장 · 차량은 ${hm(g.end + 15)} 이후 출차` },
    { k: '문자·SNS 알림', x: `[올림픽공원] ${hm(g.end)} 공연 종료 후 역·출구가 매우 붐빕니다. 출발 시각과 덜 붐비는 역은 올팍 안전 365(${location.origin}/)에서 확인하세요.` },
    { k: 'English (PA)', x: `Thank you for coming. Many people are leaving at the same time. Please move slowly and follow the staff. ${st[0] ? `${st[0].s.id.replace('올림픽공원역', 'Olympic Park Station').replace('한성백제역', 'Hanseong Baekje Station').replace('몽촌토성역', 'Mongchontoseong Station')} is very crowded.` : ''} Cars: please leave after ${hm(g.end + 15)}.` },
  ];
  $('#opsMsg').innerHTML = `<div class="card"><h3>안내 문안 <small>종료 시각·역 혼잡 예측으로 자동 작성</small></h3>${st.length ? `<p class="ops-note">예상 역 이용 비율: ${st.map((s) => `${s.s.id} ${pct(s)}%`).join(' · ')}</p>` : ''}${msgs.map((m, i) => `<div class="msg"><div class="msg-h"><b>${m.k}</b><button class="btn small" data-cp="${i}">복사</button></div><p>${m.x}</p></div>`).join('')}</div>`;
  $('#opsMsg').querySelectorAll('[data-cp]').forEach((b) => b.addEventListener('click', async () => { try { await navigator.clipboard.writeText(msgs[+b.dataset.cp].x); b.textContent = '복사됨'; } catch { b.textContent = '복사 안 됨'; } }));
}

function renderTrend(date) {
  const pts = (LOG && LOG.date === date && LOG.points) || [];
  const fc = date === todayStr() && PEOPLE ? (PEOPLE.forecast || []).slice(0, 8) : [];
  let svg = '<p class="muted">이 날 기록된 주차 실측이 없습니다.</p>';
  if (pts.length >= 2) {
    const W = 640, H = 180, x0 = Math.min(...pts.map((p) => toMin(p.t))), x1 = Math.max(...pts.map((p) => toMin(p.t)), x0 + 60);
    const ymax = Math.max(PARK_CAP * 1.25, ...pts.map((p) => p.n));
    const X = (t) => 36 + ((toMin(t) - x0) / (x1 - x0)) * (W - 46), Y = (n) => H - 22 - (n / ymax) * (H - 34);
    const path = pts.map((p, i) => `${i ? 'L' : 'M'}${X(p.t).toFixed(1)},${Y(p.n).toFixed(1)}`).join('');
    const last = pts[pts.length - 1];
    svg = `<svg viewBox="0 0 ${W} ${H}" class="trend" role="img" aria-label="오늘 주차 대수 변화"><line x1="36" x2="${W - 10}" y1="${Y(PARK_CAP)}" y2="${Y(PARK_CAP)}" class="cap"/><text x="40" y="${Y(PARK_CAP) - 4}" class="lab">정원 ${fmt(PARK_CAP)}대</text><path d="${path}" class="ln"/><circle cx="${X(last.t)}" cy="${Y(last.n)}" r="4" class="pt"/><text x="${Math.min(X(last.t), W - 110)}" y="${Y(last.n) - 8}" class="lab b">${last.t} ${fmt(last.n)}대</text><text x="36" y="${H - 4}" class="lab">${pts[0].t}</text><text x="${W - 50}" y="${H - 4}" class="lab">${hm(x1)}</text></svg>`;
  }
  $('#opsTrend').innerHTML = `<div class="card"><h3>실시간 기록 <small>주차 5분 단위 자동 기록</small></h3>${svg}${fc.length ? `<b>공원 안 인파 예측</b><div class="fc">${fc.map((f) => `<div class="fc-i l${PCLS[f.level] || 1}"><b>${f.time.slice(11, 16)}</b><span>${f.level}</span><small>${fmt(f.min)}~${fmt(f.max)}명</small></div>`).join('')}</div><small class="ops-note">출처: 서울시 실시간 도시데이터(올림픽공원)</small>` : ''}</div>`;
}

// 운영 기록: 단계가 바뀌거나 할 일을 마치면 자동으로 남긴다(이 기기 안에 저장)
function logAdd(date, x) { const L = store.get(`ops_log_${date}`, []); L.push({ t: new Date().toTimeString().slice(0, 5), x }); store.set(`ops_log_${date}`, L.slice(-200)); }
function renderLog(date) {
  const L = store.get(`ops_log_${date}`, []);
  $('#opsLog').innerHTML = `<div class="card"><h3>운영 기록 <small>자동 기록 · 이 기기에 저장</small></h3>${L.length ? `<ul class="olog">${L.slice().reverse().slice(0, 30).map((l) => `<li><b>${l.t}</b> ${l.x}</li>`).join('')}</ul>` : '<p class="muted">아직 기록이 없습니다. 단계가 바뀌거나 할 일을 체크하면 시각과 함께 남습니다.</p>'}
    <div class="row"><button id="opsCsv" class="btn small">기록 내려받기(CSV)</button><button id="opsPrint" class="btn small">이 화면 인쇄</button></div></div>`;
  $('#opsCsv').addEventListener('click', () => {
    const csv = '시각,내용\n' + store.get(`ops_log_${date}`, []).map((l) => `${l.t},"${String(l.x).replace(/"/g, '""')}"`).join('\n');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv' })); a.download = `olpark365-ops-${date}.csv`; a.click();
  });
  $('#opsPrint').addEventListener('click', () => window.print());
}

function renderBasis() {
  $('#opsBasis').innerHTML = `<div class="card basis"><h3>근거와 한계</h3><ul>
    <li><b>실시간 자료</b>: 한국체육산업개발 실시간 주차현황(1분), 서울시 실시간 도시데이터 인구·12시간 예측(5분), 서울시 지하철 실시간 도착(1.5분), 기관 공연 일정·주차 안내의 종료 시각. 이 화면은 1분마다 자동으로 다시 계산합니다.</li>
    <li><b>과거 자료</b>: 기관 2025년 입출차·공연·날씨 연계 데이터로 관객 1천 명당 차량 ${(MODEL && MODEL.carsPer1000) || 96.7}대, 지하철 이용 비율 ${Math.round(((MODEL && MODEL.subwayShare) || 0.686) * 100)}%, 출차 처리량 10분에 ${(MODEL && MODEL.exitRate10) || 207}대, 출입문별 출차 비율을 구했습니다.</li>
    <li><b>단계·조치</b>: 행정안전부 「다중운집인파사고 안전관리 가이드라인」(2024.9)의 3단계(여유·주의·위험)와 단계별 조치(주의: 일방통행 등 동선 관리, 위험: 진입 통제), 분산 퇴장 유도와 지하철 교차 정차·무정차 통과·출입구 구분 운영을 따릅니다.</li>
    <li><b>가정</b>: 공연장에서 나오는 시간 분포(종료 후 10분 안에 55%), 역이 1분에 들여보내는 인원, 요원 1명이 맡을 인원은 실측이 없어 가정한 값입니다. 기관 현장 기록이 쌓이면 이 값부터 바로잡습니다.</li>
    <li>이 화면은 판단을 돕는 도구입니다. 현장 상황과 경찰·소방·역 지시가 항상 우선합니다.</li></ul></div>`;
}

// ---------- 갱신·경보 ----------
function notifyIfUp(date, J) {
  if (date !== todayStr()) return;
  const prev = store.get(`ops_stage_${date}`, 0);
  if (J.stage !== prev) {
    const S = STAGE[J.stage], why = J.ind.filter((x) => !x.traffic && x.lv === J.stage).map((x) => x.k).join('·');
    logAdd(date, `인파 안전 단계 ${prev ? `${STAGE[prev].name} → ` : ''}${S.name} (${why || '판정'})`);
    if (prev && J.stage > prev && 'Notification' in window && Notification.permission === 'granted') {
      try { new Notification(`올팍 안전 365 인파 안전 ${S.n}단계 ${S.name}`, { body: J.ind.filter((x) => !x.traffic && x.lv === J.stage).map((x) => `${x.k}: ${x.val}`).join('\n') }); } catch {}
    }
    store.set(`ops_stage_${date}`, J.stage);
  }
  document.title = `${J.stage >= 3 ? '[위험] ' : J.stage === 2 ? '[주의] ' : ''}올팍 안전 365 · 운영판`;
  const tl = J.traffic ? J.traffic.lv : 1, ptl = store.get(`ops_tstage_${date}`, 0);
  if (tl !== ptl) { if (ptl || tl > 1) logAdd(date, `주차·교통 경보: ${tl >= 3 ? '정원 초과' : tl === 2 ? '만차 임박' : '정상'} (${J.traffic.val.split(' · ')[0]})`); store.set(`ops_tstage_${date}`, tl); }
}
function renderAll() {
  const date = $('#opsDate').value || todayStr();
  const J = judge(date);
  notifyIfUp(date, J);
  renderStage(J); if (typeof renderBoard === 'function') renderBoard(date); showPane(PANE, true); renderTodo(J, date); renderExit(J); renderStaff(J); renderMsg(J); renderTrend(date); renderLog(date); renderBasis();
  const t = LIVE && (LIVE.parkingAt || LIVE.fetchedAt);
  $('#opsUpd').textContent = `${new Date().toTimeString().slice(0, 5)} 갱신${t ? ` · 주차 ${new Date(t).toTimeString().slice(0, 5)} 기준` : ''}`;
}
async function refresh() {
  const b = $('#opsRe'); b.disabled = true; b.textContent = '확인 중…';
  const date = $('#opsDate').value || todayStr();
  const [L, Pp, G] = await Promise.all([getJ('/api/live'), getJ('/api/people'), getJ(`https://raw.githubusercontent.com/kooks0627-ui/olpark-yebo/data/log/${date}.json?t=${Math.floor(Date.now() / 60000)}`)]);
  if (L) LIVE = L; if (Pp) PEOPLE = Pp; LOG = G;
  // 오늘 실측의 마지막 점을 지금 값으로 이어 붙인다
  if (LOG && date === todayStr() && LIVE && LIVE.parking && LIVE.parking.live) {
    const t = new Date(LIVE.parkingAt || LIVE.fetchedAt).toTimeString().slice(0, 5), last = LOG.points[LOG.points.length - 1];
    if (!last || toMin(t) > toMin(last.t)) LOG.points.push({ t, n: LIVE.parking.live.parked });
  }
  b.disabled = false; b.textContent = '새로고침';
  renderAll();
}
// 메뉴: 한 번에 한 화면만 보여 준다(고른 메뉴는 기억)
let PANE = store.get('ops_pane', 'now');
function showPane(p, quiet) {
  PANE = p; store.set('ops_pane', p);
  document.querySelectorAll('[data-pane]').forEach((x) => (x.hidden = x.dataset.pane !== p));
  document.querySelectorAll('#opsTabs [data-p]').forEach((b) => b.classList.toggle('on', b.dataset.p === p));
  if (p === 'map' && typeof LMAP !== 'undefined' && LMAP) setTimeout(() => LMAP.invalidateSize(), 30);
  if (!quiet) window.scrollTo({ top: 0 });
}
(async function init() {
  document.querySelectorAll('#opsTabs [data-p]').forEach((b) => b.addEventListener('click', () => showPane(b.dataset.p)));
  $('#opsDate').value = todayStr();
  const [M, E] = await Promise.all([getJ('model.json'), getJ('events.json')]);
  MODEL = M; EVENTS = Array.isArray(E) ? E : (E && E.events) || [];
  $('#opsDate').addEventListener('change', () => { SEL = null; refresh(); });
  $('#opsRe').addEventListener('click', refresh);
  await refresh();
  setInterval(() => { if (!document.hidden) refresh(); }, 60 * 1000);
})();
