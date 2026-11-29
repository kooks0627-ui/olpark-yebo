// 올팍 안전 365 — 화면 동작
// 예측 계수(model.json)는 2025년 입출차·공연·날씨 데이터로 미리 계산해 둔 값이다.

const PLACES = {
  // 위치는 지도 서비스 좌표 기준(출입문 일부는 대략 위치)
  gates: [
    { id: '북2문', lat: 37.5226, lng: 127.1269, parking: true },
    { id: '동2문', lat: 37.5195, lng: 127.1300, parking: true },
    { id: '남2문', lat: 37.5140, lng: 127.1215, parking: true },
    { id: '남3문', lat: 37.5150, lng: 127.1185, parking: true },
    { id: '남4문', lat: 37.5160, lng: 127.1165, parking: true },
    { id: '서1문', lat: 37.5180, lng: 127.1135, parking: true },
    { id: '서2문', lat: 37.5200, lng: 127.1150, parking: true },
  ],
  stations: [
    { id: '올림픽공원역', lines: '5·9호선', lat: 37.5166, lng: 127.1311, cap: 300 },
    { id: '한성백제역', lines: '9호선', lat: 37.5164, lng: 127.1162, cap: 150 },
    { id: '몽촌토성역', lines: '8호선', lat: 37.5176, lng: 127.1127, cap: 150 },
  ],
  venues: [
    { id: 'KSPO DOME', lat: 37.5192, lng: 127.1274, seats: 15000 },
    { id: '티켓링크 라이브 아레나', lat: 37.5174, lng: 127.1262, seats: 5003 },
    { id: '올림픽홀', lat: 37.5147, lng: 127.1275, seats: 3152 },
    { id: '우리금융아트홀', lat: 37.5167, lng: 127.1250, seats: 1184 },
    { id: 'K-아트홀', lat: 37.5134, lng: 127.1268, seats: 500 },
  ],
};

const $ = (s) => document.querySelector(s);
const pad = (n) => String(n).padStart(2, '0');
const todayStr = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const LEVELS = [
  { max: 0.5, name: '원활', cls: 1 },
  { max: 0.75, name: '보통', cls: 2 },
  { max: 0.9, name: '혼잡', cls: 3 },
  { max: 9, name: '만차 위험', cls: 4 },
];
const levelOf = (r) => LEVELS.find((l) => r < l.max);

let MODEL = null;
let EVENTS = [];
let PL = null;   // places.json (기관 공식 주차·시설 안내)
async function getJ(u) { try { const r = await fetch(u, { signal: AbortSignal.timeout(6000) }); return r.ok ? await r.json() : null; } catch { return null; } }
let LIVE = null; // /api/live (실시간 주차대수·오늘 공연)
let PEOPLE = null; // /api/people (서울 실시간 도시데이터: 올림픽공원 인구·12시간 예측)

// ---------- 거리 ----------
function distM(a, b) {
  const R = 6371000, toR = Math.PI / 180;
  const dLat = (b.lat - a.lat) * toR, dLng = (b.lng - a.lng) * toR;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * toR) * Math.cos(b.lat * toR) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}
const walkMin = (m) => Math.max(1, Math.round((m * 1.3) / 75)); // 실제 길은 직선보다 약 1.3배, 분당 75m

// ---------- 예측 ----------
function allEvents() {
  let local = []; try { local = JSON.parse(localStorage.getItem('olpark_events') || '[]'); } catch {}
  const list = [...EVENTS, ...local];
  const key = (e) => `${e.date}|${(placeOf(e.venue) || {}).id || e.venue}`;
  const have = new Set(list.map(key));
  for (const e of (LIVE && LIVE.events) || []) {
    if (have.has(key(e))) continue;
    const p = placeOf(e.venue) || {};
    list.push({ ...e, audience: Math.round((p.seats || 3000) * 0.9), src: '기관' });
    have.add(key(e));
  }
  return list;
}
function eventsOn(date) { return allEvents().filter((e) => e.date === date); }
function dayType(date) {
  const d = new Date(date + 'T00:00:00').getDay();
  return d === 0 || d === 6 || (MODEL.holidays || []).includes(date) ? 'we' : 'wd';
}
let WX = {}; // 날짜별 시간대 날씨 예보 {date: {temp:[24], rain:[24], hum:[24], wdir:[24]}}
async function loadForecast() {
  try {
    const u = 'https://api.open-meteo.com/v1/forecast?latitude=37.5207&longitude=127.1214&hourly=temperature_2m,precipitation,relative_humidity_2m,wind_direction_10m&timezone=Asia%2FSeoul&forecast_days=16';
    const j = await (await fetch(u)).json();
    j.hourly.time.forEach((t, i) => {
      const d = t.slice(0, 10), h = +t.slice(11, 13);
      WX[d] = WX[d] || { temp: [], rain: [], hum: [], wdir: [] };
      WX[d].temp[h] = j.hourly.temperature_2m[i]; WX[d].rain[h] = j.hourly.precipitation[i];
      WX[d].hum[h] = j.hourly.relative_humidity_2m[i]; WX[d].wdir[h] = j.hourly.wind_direction_10m[i];
    });
  } catch { WX = {}; }
}
function tbinOf(t) { const b = MODEL.tbins; for (let i = 0; i < b.length - 1; i++) if (t > b[i] && t <= b[i + 1]) return i; return 2; }
function wxFactor(date, h) {
  const w = WX[date];
  let f = MODEL.monf[String(+date.slice(5, 7))] || 1;
  if (w && w.temp[h] != null) {
    if (w.rain[h] >= 1) f *= MODEL.wetf;
    f *= MODEL.tf[String(tbinOf(w.temp[h]))] || 1;
  }
  return f;
}
function predictDay(date, pure) {
  const dt = dayType(date);
  const evs = eventsOn(date);
  const occ = MODEL.base[dt].map((b, h) => (h >= 9 && h <= 21 ? b * wxFactor(date, h) : b));
  for (const e of evs) {
    const sh = parseInt(e.start, 10);
    MODEL.eff.forEach((v, i) => {
      const h = sh + (i - MODEL.effOffset);
      if (h >= 0 && h < 24) occ[h] += (v * e.audience) / 1000;
    });
  }
  if (!pure && LIVE && LIVE.parking && LIVE.parking.live && LIVE.parking.date === date && date === todayStr()) {
    const nowH = new Date().getHours();
    const k = LIVE.parking.live.parked / Math.max(occ[nowH], 1);
    for (let h = nowH; h < 24; h++) occ[h] *= 1 + (k - 1) * Math.exp(-(h - nowH) / 3);
  }
  return { occ, ratio: occ.map((o) => o / MODEL.cap), evs };
}
const DIRS = ['북', '북동', '동', '남동', '남', '남서', '서', '북서'];
function wxText(date, h) {
  const w = WX[date]; if (!w || w.temp[h] == null) return '';
  const rain = w.rain[h] >= 0.1 ? `비 ${w.rain[h]}mm` : '비 없음';
  return `${h}시 날씨: ${Math.round(w.temp[h])}도 · ${rain} · 습도 ${w.hum[h]}% · ${DIRS[Math.round(w.wdir[h] / 45) % 8]}풍`;
}
function wxAdvice(date, h0, h1) {
  const w = WX[date]; if (!w) return '';
  const rainy = w.rain.slice(h0, h1 + 1).some((r) => r >= 1);
  const cold = w.temp.slice(h0, h1 + 1).some((t) => t <= 0);
  const tips = [];
  if (rainy) tips.push(`비 예보가 있습니다. 통계상 비 오는 시간에는 주차 차량이 평소보다 약 ${Math.round((1 - MODEL.wetf) * 100)}% 적었고, 비 오는 공연 날에는 공연 전 추가로 들어온 차량이 맑은 날보다 적었습니다.`);
  if (cold) tips.push('영하의 날씨가 예보되어 있습니다. 야외 대기 시간을 줄이도록 입장 시각에 맞춰 도착하세요.');
  return tips.map((t) => `<div class="safe">${t}</div>`).join('');
}
// 시작 시각이 60분 이내로 겹치는 공연은 함께 끝나 함께 나간다고 보고 묶는다
function exitGroups(evs) {
  const list = evs.filter((e) => !e.place).slice().sort((a, b) => toMin(a.start) - toMin(b.start));
  const groups = [];
  for (const e of list) {
    const g = groups.find((g) => Math.abs(toMin(g[0].start) - toMin(e.start)) <= 60);
    if (g) g.push(e); else groups.push([e]);
  }
  return groups.map((g) => ({ evs: g, aud: g.reduce((s, x) => s + Number(x.audience || 0), 0) }));
}
function exitWait(audience) {
  // 공연 뒤 한꺼번에 빠져나가는 차량 수 / 출구 처리량
  const cars = (MODEL.carsPer1000 * audience) / 1000;
  const clearMin = (cars / MODEL.exitRate10) * 10;
  return { cars: Math.round(cars), clearMin: Math.round(clearMin), avgWait: Math.round(clearMin / 2) };
}

// ---------- 1. 예보 ----------
// 이날 공원 공연 현황(방문객용): 어느 건물에서 무엇을, 몇 명이 보는지, 언제 한꺼번에 나오는지
function parkNowHtml(date, evs) {
  if (!evs.length) return '<h3>이날 공원 공연 현황</h3><p class="muted">등록된 대형 공연이 없습니다.</p>';
  const isToday = date === todayStr(), n = nowMin();
  const L = evs.map((e) => { const v = PLACES.venues.find((x) => x.id === ((placeOf(e.venue) || {}).id || e.venue)) || {}; const st = toMin(e.start), en = endOf(e).min; return { e, id: (placeOf(e.venue) || {}).id || e.venue, seats: v.seats, st, en, aud: Number(e.audience || 0) }; }).sort((a, b) => a.st - b.st);
  const rows = L.map((x) => {
    const occ = x.seats ? x.aud / x.seats : null;
    const now = isToday ? (n < x.st - 60 ? '' : n < x.st ? '입장 중' : n < x.en ? '공연 중' : n < x.en + 30 ? '퇴장 중' : '끝남') : '';
    return `<div class="pn-row"><div class="pn-t">${hm(x.st)}~${hm(x.en)}${now ? `<span class="pn-now">${now}</span>` : ''}</div><div class="pn-m"><b>${x.id}</b> ${x.e.title}<div class="pn-a">관객 약 ${x.aud.toLocaleString()}명${occ != null ? ` · 좌석의 ${Math.round(occ * 100)}%` : ''}${occ != null ? `<span class="pn-bar"><i style="width:${Math.min(100, Math.round(occ * 100))}%" class="${occ >= 0.9 ? 'o3' : occ >= 0.7 ? 'o2' : 'o1'}"></i></span>` : ''}</div></div></div>`;
  }).join('');
  // 종료가 30분 안에 몰리는 공연 묶음 → 방문객에게 피할 시간·다른 역 안내
  const groups = [];
  for (const x of L.slice().sort((a, b) => a.en - b.en)) { const g = groups.find((y) => Math.abs(y.en - x.en) <= 30); if (g) { g.list.push(x); g.aud += x.aud; } else groups.push({ en: x.en, aud: x.aud, list: [x] }); }
  const tips = groups.filter((g) => g.aud >= 3000 && !(isToday && n > g.en + 30)).map((g) => {
    const big = g.aud >= 10000;
    return `<div class="${big ? 'warn' : 'note-y'}"><b>${hm(g.en)} 무렵 ${g.list.map((x) => x.id).join('·')} ${g.list.length > 1 ? '동시에 ' : ''}끝남 — 약 ${g.aud.toLocaleString()}명이 한꺼번에 나옵니다.</b><br>${big ? `가장 가까운 역은 올림픽공원역입니다. ${hm(g.en)}~${hm(g.en + 30)}에 이동한다면 몽촌토성역·한성백제역을 이용하거나 30분 뒤에 움직이면 같은 시간대 이동을 피할 수 있습니다.` : '같은 시간에 나오는 관객이 많습니다. 시간을 두고 움직이세요.'}</div>`;
  }).join('');
  return `<h3>이날 공원 공연 현황</h3>${tips}<div class="pn">${rows}</div><small class="muted">관객 수는 예상치입니다. 종료 시각은 기관 안내가 없으면 시작 후 150분으로 계산합니다.</small>`;
}
function renderForecast() {
  if (!$('#fdate').value) $('#fdate').value = todayStr();
  const date = $('#fdate').value;
  const pd = predictDay(date), occ = pd.occ, evs = pd.evs, ratio = pd.ratio.slice();
  // 오늘이면 기관 '주차장 예상 이용률'(공식 예상)을 함께 반영해 그래프·가장 붐비는 시간이 만차 예상과 어긋나지 않게 한다
  const LP = LIVE && LIVE.parking;
  if (date === todayStr() && LP && LP.date === date) (LP.predict || []).forEach((x) => { const h = +x.time.slice(0, 2); if (h >= 0 && h < 24) ratio[h] = Math.max(ratio[h], x.pct / 100); });
  $('#fEvents').innerHTML = parkNowHtml(date, evs);
  const isToday = date === todayStr();
  const nowH = new Date().getHours();
  const peakH = ratio.indexOf(Math.max(...ratio));
  const lv = levelOf(ratio[peakH]);
  const fa = fullAt(date);
  let html = '';
  if (isToday) {
    const ln = levelOf(ratio[nowH]);
    html += `<div class="muted">지금(${nowH}시) 주차장 예상</div><div class="big"><span class="badge b${ln.cls}">${ln.name}</span> 약 ${Math.round(Math.min(ratio[nowH], 1) * 100)}%</div>`;
    const nextUp = ratio.findIndex((r, h) => h > nowH && h <= 22 && levelOf(r).cls > ln.cls);
    if (nextUp > 0) html += `<p><b>${nextUp}시부터 '${levelOf(ratio[nextUp]).name}' 단계로 올라갈 것으로 예상됩니다.</b></p>`;
    html += '<hr class="sep">';
  }
  html += `<div class="muted">가장 붐비는 시간</div><div class="big">${peakH}시 · <span class="badge b${lv.cls}">${lv.name}</span></div>`;
  if (fa) html += `<p><b>${arriveText(date, fa)}</b></p>`;
  else if (isToday && peakH < nowH) html += '<p>오늘 가장 붐비는 시간은 지났습니다.</p>';
  else if (lv.cls >= 3) html += '<p>주차장이 붐빕니다. 가능하면 지하철을 이용하세요.</p>';
  else html += '<p>예보상 이날 주차장이 다 차는 시간대는 없습니다.</p>';
  for (const g of exitGroups(evs)) {
    const w = exitWait(g.aud);
    const names = g.evs.map((x) => (placeOf(x.venue) || {}).id || x.venue).join('·');
    if (w.clearMin >= 15) html += `<p>${names} 공연이 끝난 뒤 차량 약 ${w.cars.toLocaleString()}대가 한꺼번에 나가 <b>출차에 평균 ${w.avgWait}분, 길게는 ${w.clearMin}분</b> 걸리는 것으로 계산됩니다(2025년 출차 기록 기준).</p>`;
  }
  const wxs = wxText(date, isToday ? nowH : peakH); if (wxs) html += `<p class="muted">${wxs}</p>`; html += wxAdvice(date, 9, 21);
  const vd = typeof verifyDay === 'function' && VLOG[date] ? verifyDay(date) : null;
  if (vd) html += `<p class="muted">이날 실측 ${vd.n}회와 비교한 예보 평균 오차 이용률 ±${(vd.mae / vd.cap * 100).toFixed(1)}%p · 자세한 비교는 [기관용 → 예보 검증]</p>`;
  if (date < todayStr()) html = '<p class="muted">지난 날짜입니다. 아래는 그날 공연·날씨로 계산한 예보 값이며 실제 기록이 아닙니다.</p>' + html;
  $('#fSummary').innerHTML = html;
  const evHours = new Set(evs.map((e) => parseInt(e.start, 10)));
  $('#fChart').innerHTML = `<div class="fl" style="bottom:calc((100% - 10px) * 0.855)"><em>만차 기준 90%</em></div>` + ratio.map((r, h) => {
    const l = levelOf(r);
    const nowCls = isToday && h === nowH ? ' now' : '';
    return `<div class="bar ${evHours.has(h) ? 'ev' : ''}${nowCls}" title="${h}시 ${Math.round(Math.min(r, 1.2) * 100)}%"><i style="height:${Math.min(r, 1.05) * 95}%;background:var(--l${l.cls})"></i>${nowCls ? '<span class="nowl">지금</span>' : h % 3 === 0 ? `<span>${h}</span>` : ''}</div>`;
  }).join('');
}

// ---------- 귀가 계산 ----------
function homePlan(v, aud) {
  const subwayPeople = aud * MODEL.subwayShare;
  const st = PLACES.stations.map((s) => ({ ...s, walk: walkMin(distM(v, s)) }));
  const waitOf = (people, s) => Math.round(people / s.cap / 2);
  let share = st.map(() => subwayPeople / st.length);
  for (let k = 0; k < 200; k++) {
    const t = st.map((s, i) => s.walk + waitOf(share[i], s));
    const hi = t.indexOf(Math.max(...t)), lo = t.indexOf(Math.min(...t));
    const move = Math.min(share[hi], subwayPeople * 0.01);
    share[hi] -= move; share[lo] += move;
  }
  const near = st.slice().sort((a, b) => a.walk - b.walk)[0];
  const naiveWait = waitOf(subwayPeople * 0.85, near);
  const opts = st.map((s, i) => ({ s, wait: waitOf(share[i], s), people: share[i], total: s.walk + waitOf(share[i], s) })).sort((a, b) => a.total - b.total);
  return { subwayPeople, near, naiveWait, opts };
}
// ---------- 4. 물어보기 ----------
function contextText() {
  const t = todayStr();
  const upcoming = allEvents().filter((e) => e.date >= t).sort((x, y) => (x.date + x.start).localeCompare(y.date + y.start)).slice(0, 12);
  const lines = upcoming.map((e) => {
    const { ratio } = predictDay(e.date);
    const peakH = ratio.indexOf(Math.max(...ratio));
    const fa = fullAt(e.date);
    const w = exitWait(e.audience);
    return `${e.date} ${e.start} ${e.venue} ${e.title} 관람객약${e.audience}명 | 주차 최대혼잡 ${peakH}시(${levelOf(ratio[peakH]).name})${fa ? `, ${hhmm(fa.m)} 무렵 만차 예상` : ''} | 출차 평균${w.avgWait}분 최대${w.clearMin}분`;
  });
  const I = PL ? PL.info : {};
  const live = LIVE && LIVE.parking && LIVE.parking.live ? `실시간 주차(동2·남2·북2문): ${LIVE.parking.live.parked}/${LIVE.parking.live.capacity}대\n` : '';
  const venues = PL ? PL.places.map((p) => `${p.id}: 가까운 주차장 ${p.lot}${p.lotCars ? ` ${p.lotCars}대` : ''}, 출입문 ${p.gates.join('/')}`).join('\n') : '';
  return `${live}공식 안내: 요금 ${I.fee}\n휠체어: ${I.wheelchair}\n이용시간: ${I.hours}\n지하철: ${I.subway}\n분실물: ${I.lost}\n화장실: ${I.toilet}\n시설별 주차장:\n${venues}\n오늘: ${t}\n다가오는 공연과 예보:\n${lines.join('\n') || '등록된 공연 없음'}\n지하철: 올림픽공원역(5·9호선), 한성백제역(9호선), 몽촌토성역(8호선)\n주차요금: 소형 10분당 600원(일 최대 20,000원), 10분 이내 출차 무료\n공원 출입: 도보 05:00~22:00, 차량 06:00~22:00`;
}
// 위급한 질문은 AI를 거치지 않고 곧바로 전화 버튼과 행동요령을 보여 준다(답을 기다리는 시간이 없게).
const EMERG = /다쳤|다친|쓰러|숨(이|을)?\s*(안|못)|호흡|압사|깔렸|깔려|밀려|밀린다|넘어졌|피가|피 나|불이|불났|화재|연기|싸움|폭행|흉기|칼|미아|아이(를|가)?\s*(잃|없어|안 보)|애(를|가)?\s*(잃|없어)|응급|구급|살려|위험해|help|emergency|sos/i;
function emergencyAnswer(q) {
  const crowd = /압사|깔|밀려|밀린다|넘어졌|숨/.test(q);
  const child = /미아|아이|애/.test(q);
  return `<b>지금 위급하면 바로 전화하세요.</b><div class="links call em"><a href="tel:119">119<small>다쳤을 때·응급·화재</small></a><a href="tel:112">112<small>위험·범죄·미아</small></a></div>` +
    (child ? '아이를 잃어버렸다면 112에 신고하고 가까운 안내센터에도 알리세요: 만남의광장 <a href="tel:0221803566">02-2180-3566</a>, 평화의광장 <a href="tel:0221803564">02-2180-3564</a>.<br>' : '') +
    (crowd ? '사람에게 밀릴 때는 버티지 말고 밀리는 방향으로 몸을 맡기고, 두 손을 가슴 앞에 모아 숨 쉴 공간을 만드세요. 넘어지면 두 팔로 머리를 감싸고 몸을 웅크리세요.<br>' : '') +
    '<small>행정안전부 「다중운집 인파사고 대비 국민행동요령」</small>';
}
// AI 상담원은 올림픽공원 안(공원 중심에서 2km 이내)에 있을 때만 쓴다 — 남용·비용 방지. 휴대폰 1대당 하루 20건.
const PARK_C = { lat: 37.5207, lng: 127.1215 };
function aiAllowed() {
  if (!G.pos || distM(G.pos, PARK_C) > 2000) return false;
  const k = 'olpark_ai_' + todayStr(); let n = 0; try { n = +localStorage.getItem(k) || 0; } catch {}
  return n < 20;
}
function aiCount() { const k = 'olpark_ai_' + todayStr(); try { localStorage.setItem(k, (+localStorage.getItem(k) || 0) + 1); } catch {} }
async function ask(q) {
  const log = $('#chatLog');
  log.insertAdjacentHTML('beforeend', `<div class="msg me"></div>`);
  log.lastElementChild.textContent = q;
  log.insertAdjacentHTML('beforeend', `<div class="msg bot">답을 찾고 있습니다…</div>`);
  const out = log.lastElementChild;
  log.scrollTop = log.scrollHeight;
  if (EMERG.test(q)) { out.innerHTML = emergencyAnswer(q); log.scrollTop = log.scrollHeight; return; }
  if (!aiAllowed()) { out.textContent = localAnswer(q); log.scrollTop = log.scrollHeight; return; }
  try {
    aiCount();
    const r = await fetch('/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ q, context: contextText(), pos: G.pos }) });
    if (!r.ok) throw new Error();
    const j = await r.json();
    out.textContent = j.answer;
  } catch {
    out.textContent = localAnswer(q);
  }
  log.scrollTop = log.scrollHeight;
}
// AI 상담원을 쓸 수 없을 때의 답변: 질문 종류를 가려 실제 데이터(실시간 주차·만차 예상·공식 안내)로 답한다.
function qDates(q) {
  const d0 = new Date(); const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const add = (n) => { const d = new Date(d0); d.setDate(d.getDate() + n); return ymd(d); };
  const out = [];
  if (/오늘|지금|현재/.test(q)) out.push(add(0));
  if (/내일/.test(q)) out.push(add(1));
  if (/모레/.test(q)) out.push(add(2));
  if (/주말|토요일|일요일/.test(q)) { const w = d0.getDay(); const toSat = (6 - w + 7) % 7; if (w === 0) out.push(add(0)); else out.push(add(toSat), add(toSat + 1)); }
  const m = q.match(/(\d{1,2})\s*월\s*(\d{1,2})\s*일/) || q.match(/(\d{1,2})[./](\d{1,2})/);
  if (m) { let y = d0.getFullYear(); const mo = +m[1], da = +m[2]; if (mo < d0.getMonth() + 1 - 1) y++; out.push(`${y}-${pad(mo)}-${pad(da)}`); }
  else { const d = q.match(/(\d{1,2})\s*일/); if (d) { const x = new Date(d0); if (+d[1] < x.getDate()) x.setMonth(x.getMonth() + 1); x.setDate(+d[1]); out.push(ymd(x)); } }
  return [...new Set(out)];
}
function localAnswer(q) {
  const t = todayStr(), I = (PL && PL.info) || {};
  const name = (e) => (placeOf(e.venue) || {}).id || e.venue;
  const evLine = (e) => `· ${e.date === t ? '오늘' : e.date.slice(5).replace('-', '/')} ${e.start} ${name(e)} ${e.title}`;
  const ds = qDates(q);
  if (/휠체어|유모차|장애|교통약자/.test(q)) return `${I.wheelchair || ''}\n[길안내]에서 '휠체어·유모차 안내'를 켜면 공연장별 동선이 함께 나옵니다.`;
  if (/요금|얼마|주차비|할인|무료/.test(q)) return `주차요금: ${I.fee || ''}\n대형 행사 날에도 선불·사전정산 주차권은 없습니다.`;
  if (/분실|잃어/.test(q)) return I.lost || '';
  if (/화장실|수유/.test(q)) return `${I.toilet || ''} 위치는 [길안내] 아래 '올림픽공원 공식 안내 → 편의시설'에서 볼 수 있습니다.`;
  if (/역|지하철|귀가|집에|끝나고|버스|택시/.test(q) && !/주차|차를|차 |자가용/.test(q)) {
    return '공연이 끝나면 올림픽공원역(5·9호선)이 가장 붐빕니다. 한성백제역(9호선, 걸어서 약 18분)이나 몽촌토성역(8호선, 걸어서 약 23분)은 대기가 거의 없어 전체 시간은 비슷하거나 더 짧습니다.\n[길안내 → 공연 끝, 집에 가요 → 대중교통]을 누르면 실시간 열차 도착과 이 휴대폰에 배정된 역을 알려 드립니다.';
  }
  if (/주차|차를|차 |자가용|만차|자리/.test(q)) {
    const d = ds[0] || t;
    const evs = eventsOn(d);
    const lines = [];
    const p = LIVE && LIVE.parking;
    if (d === t && p && p.live && p.date === t) {
      const left = p.live.capacity - p.live.parked;
      lines.push(`지금(${new Date(LIVE.parkingAt || LIVE.fetchedAt).toTimeString().slice(0, 5)}) 동2·남2·북2문 주차장은 ${p.live.parked.toLocaleString()} / ${p.live.capacity.toLocaleString()}대로, 남은 자리는 약 ${Math.max(left, 0).toLocaleString()}자리입니다.`);
    }
    const fa = fullAt(d);
    if (fa) lines.push(`${fa.now ? '' : (d === t ? '오늘 ' : d.slice(5).replace('-', '/') + ' ')}${arriveText(d, fa)}`);
    else lines.push(`${d === t ? '오늘' : d.slice(5).replace('-', '/')}은 만차 예상이 없습니다.`);
    if (evs.length) lines.push('이날 공연:\n' + evs.map(evLine).join('\n'));
    lines.push('[길안내]에서 공연을 고르고 [자가용]을 누르면 가까운 주차장과 출입문까지 안내합니다.');
    return lines.join('\n');
  }
  if (/공연|일정|행사|콘서트|뭐 해|뭐해|있어|있나/.test(q) || ds.length) {
    if (ds.length) {
      const evs = ds.flatMap((d) => eventsOn(d));
      return evs.length ? `${ds.map((d) => (d === t ? '오늘' : d.slice(5).replace('-', '/'))).join('·')} 공연입니다.\n${evs.map(evLine).join('\n')}` : `${ds.map((d) => d.slice(5).replace('-', '/')).join('·')}에는 등록된 대형 공연이 없습니다.`;
    }
    const up = allEvents().filter((e) => e.date >= t).sort((x, y) => (x.date + x.start).localeCompare(y.date + y.start));
    return up.length ? '다가오는 공연입니다.\n' + up.slice(0, 6).map(evLine).join('\n') : '등록된 공연이 없습니다.';
  }
  return '주차·공연 일정·귀가 길·주차요금·휠체어 이용·분실물에 대해 물어보세요. 날짜별 혼잡은 [날짜별 예보]에서 볼 수 있습니다.';
}

// ---------- 5. 기관용 ----------
function alertMsg(m) { const el = $('#addMsg'); if (el) { el.textContent = m; setTimeout(() => { el.textContent = ''; }, 3000); } }
function renderLocalEvents() {
  const box = $('#localEvents'); if (!box) return;
  const local = JSON.parse(localStorage.getItem('olpark_events') || '[]');
  box.innerHTML = local.length ? '<table><thead><tr><th>날짜</th><th>시작</th><th>장소</th><th>공연명</th><th>관람객</th><th></th></tr></thead><tbody>' +
    local.map((e, i) => `<tr><td>${e.date}</td><td>${e.start}</td><td>${e.venue}</td><td>${e.title}</td><td>${Number(e.audience).toLocaleString()}</td><td><button class="btn small" data-del="${i}">삭제</button></td></tr>`).join('') + '</tbody></table>' : '';
  box.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', () => {
    const l = JSON.parse(localStorage.getItem('olpark_events') || '[]'); l.splice(+b.dataset.del, 1);
    localStorage.setItem('olpark_events', JSON.stringify(l)); renderLocalEvents(); renderAdmin(); renderForecast(); renderGuide();
  }));
}
function renderAdmin() {
  const from = $('#aFrom').value, to = $('#aTo').value;
  renderLocalEvents();
  if (!from || !to || from > to) { $('#adminOut').innerHTML = '<div class="card"><p class="warn">기간을 확인하세요. 시작 날짜가 끝 날짜보다 늦거나 비어 있습니다.</p></div>'; return; }
  const all = allEvents().filter((e) => e.date >= from && e.date <= to).sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start));
  const days = [...new Set(all.map((e) => e.date))];
  const rows = days.map((d) => {
    const { ratio, evs } = predictDay(d);
    const peak = Math.max(...ratio), peakH = ratio.indexOf(peak);
    const aud = Math.max(0, ...exitGroups(evs).map((g) => g.aud)); // 한꺼번에 나가는 가장 큰 묶음
    const w = exitWait(aud);
    const lv = levelOf(peak);
    const acts = [];
    if (lv.cls >= 4) acts.push('임시 주차 안내·만차 사전 공지', `${Math.max(peakH - 3, 0)}시부터 주차 안내 인력 배치`);
    else if (lv.cls >= 3) acts.push(`${Math.max(peakH - 2, 0)}시부터 주차 안내 인력 배치`);
    if (w.clearMin >= 30) acts.push('공연 종료 후 출구 개방 확대·분산 출차 안내');
    if (aud >= 10000) acts.push('귀가 분산 안내(한성백제역·몽촌토성역) 문자·현장 안내');
    const wx = WX[d]; const rainy = wx && wx.rain.slice(peakH - 3, peakH + 3).some((r) => r >= 1);
    if (rainy) acts.push('비 예보: 야외 주차 안내 축소, 실내 대기 공간·실내 행사 안내 강화');
    return { d, evs, peak, peakH, lv, w, acts };
  });
  const risky = rows.filter((r) => r.lv.cls >= 3).length;
  $('#adminOut').innerHTML = `<div class="card rep"><h3>운영 보고서 ${from} ~ ${to}</h3>
    <p>공연 있는 날 <b>${days.length}일</b>, 이 중 혼잡 이상 예상 <b>${risky}일</b></p>
    <table><thead><tr><th>날짜</th><th>공연</th><th>최대 혼잡</th><th>출차 대기</th><th>권장 조치</th></tr></thead><tbody>
    ${rows.map((r) => `<tr><td>${r.d}</td><td>${r.evs.map((e) => `${e.start} ${e.venue}<br><span class="muted">${e.title}</span>`).join('<br>')}</td><td>${r.peakH}시 <span class="badge b${r.lv.cls}">${r.lv.name}</span></td><td>평균 ${r.w.avgWait}분<br><span class="muted">최대 ${r.w.clearMin}분</span></td><td>${r.acts.map((a) => '· ' + a).join('<br>') || '-'}</td></tr>`).join('')}
    </tbody></table></div>`;
}
function renderTopDays() {
  $('#topDays').innerHTML = '<table><thead><tr><th>날짜</th><th>최대 주차 차량</th><th>공연 관람객</th></tr></thead><tbody>' +
    MODEL.topDays.map((d) => `<tr><td>${d.d}</td><td>${d.maxOcc.toLocaleString()}대 (${Math.round((d.maxOcc / MODEL.cap) * 100)}%)</td><td>${d.aud ? d.aud.toLocaleString() + '명' : '-'}</td></tr>`).join('') + '</tbody></table>' +
    `<p class="muted">기준 수용 대수 ${MODEL.cap.toLocaleString()}대는 2025년 실제로 동시에 주차된 차량 수의 상위 값입니다.</p>`;
}


// ---------- 공연 길안내 (첫 화면) ----------
const G = { ev: null, sit: null, mode: null, pos: null };
const store = { get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} } };
const hm = (mins) => `${pad(Math.floor(((mins % 1440) + 1440) % 1440 / 60))}:${pad(((mins % 60) + 60) % 60)}`;
const toMin = (t) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
const SHOW_LEN = 150; // 공연 길이(분) 기본값
const placeOf = (name) => (PL ? PL.places : []).find((p) => p.id === name || (p.alias || []).includes(name)) || PLACES.venues.find((v) => v.id === name);
const venueOf = (e) => placeOf(e.venue) || PLACES.venues[0];
function endOf(e) {
  // 기관 '주차장 예상 이용률' 화면의 공연 종료 시각이 있으면 그 값을 쓴다
  const s = LIVE && LIVE.parking && LIVE.parking.date === e.date ? LIVE.parking.shows.find((x) => placeOf(x.venue) === venueOf(e) && x.start === e.start) : null;
  if (s && s.end) return { min: toMin(s.end), official: true };
  return { min: toMin(e.start) + SHOW_LEN, official: false };
}
const evKey = (e) => `${e.date}|${e.start}|${e.venue}`;

function guideEvents(date) {
  return eventsOn(date).sort((a, b) => a.start.localeCompare(b.start));
}
const LOT_GATE = (lot) => { const L = PL ? PL.lotsByGate : {}; return Object.keys(L).find((g) => L[g].some((x) => String(lot).includes(x))); };
const PCLS = { 여유: 1, 보통: 2, '약간 붐빔': 3, 붐빔: 4 };
function peopleText() {
  const P = PEOPLE; if (!P || !P.level || P.time.slice(0, 10) !== todayStr()) return '';
  const f = P.forecast || [];
  const busy = f.filter((x) => PCLS[x.level] >= 3);
  let fc = '';
  if (busy.length) {
    const top = busy.reduce((m, x) => (x.max > m.max ? x : m), busy[0]);
    const h = (x) => Number(x.time.slice(11, 13));
    fc = `${h(busy[0])}~${h(busy[busy.length - 1])}시 <span class="pl p${PCLS[top.level]}">${top.level}</span> 예상 (최대 ${top.max.toLocaleString()}명)`;
  } else if (f.length) fc = '앞으로 12시간 크게 붐비지 않을 것으로 예상';
  return `<div class="ppl"><div class="lv-top"><b>공원 안 사람</b><span class="pl p${PCLS[P.level] || 1}">${P.level}</span><small>${P.time.slice(11, 16)} 기준</small></div>
  <div class="ppl-n">약 <b>${P.min.toLocaleString()}~${P.max.toLocaleString()}</b>명</div>${fc ? `<div class="ppl-f">${fc}</div>` : ''}<small class="lv-src">서울 실시간 도시데이터(통신 기반 추정)</small></div>`;
}
// ---------- 빈자리 안내 (기관 실시간 주차현황 API, 동2·남2·북2문 합계) ----------
function pkSample() {
  const p = LIVE && LIVE.parking;
  if (!p || !p.live || p.date !== todayStr()) return;
  const t = Date.parse(LIVE.parkingAt || LIVE.fetchedAt);
  let a = []; try { a = JSON.parse(localStorage.getItem('olpark_pk') || '[]'); } catch {}
  a = a.filter((x) => Date.now() - x.t < 3 * 3600 * 1000 && x.t !== t);
  a.push({ t, n: p.live.parked }); a.sort((x, y) => x.t - y.t);
  try { localStorage.setItem('olpark_pk', JSON.stringify(a.slice(-60))); } catch {}
  return a;
}
// 만차(이용률 90% 이상, 기관 기준) 예상 시각 — 길안내·실시간 카드·날짜별 예보가 모두 이 값 하나를 쓴다.
// 오늘이면 ① 지금 실측이 이미 90% 이상 ② 최근 실측 속도 ③ 기관 '주차장 예상 이용률' ④ 예보 모델 중 가장 이른 시각(안전한 쪽).
const nowMin = () => new Date().getHours() * 60 + new Date().getMinutes();
function fullAt(date) {
  const isToday = date === todayStr(), nowM = isToday ? nowMin() : 0;
  const { ratio } = predictDay(date);
  const c = [];
  const mh = ratio.findIndex((r, h) => r >= 0.9 && h >= 6 && h <= 22 && (!isToday || h * 60 + 59 >= nowM));
  if (mh >= 0) c.push({ m: Math.max(mh * 60, nowM), src: '예보' });
  const p = LIVE && LIVE.parking;
  if (isToday && p && p.live && p.date === date) {
    const th = p.live.capacity * 0.9;
    if (p.live.parked >= th) c.push({ m: nowM, src: '실시간', now: true });
    else {
      const r = pkRate();
      if (r && r.src === 'live' && r.rate >= 0.3) c.push({ m: nowM + Math.round((th - p.live.parked) / r.rate), src: `최근 ${r.span}분 실측` });
    }
    const fp = (p.predict || []).find((x) => x.pct >= 90 && toMin(x.time) > nowM);
    if (fp) c.push({ m: toMin(fp.time), src: '기관 예상 이용률' });
  }
  if (!c.length) return null;
  // 실측이 아직 90% 아래면 '지금 만차'라고 하지 않는다(예보보다 실측 우선) — 곧 찰 수 있다는 뜻으로 15분 뒤로 둔다
  const liveBelow = isToday && p && p.live && p.date === date && p.live.parked < p.live.capacity * 0.9;
  if (liveBelow) c.forEach((x) => { if (x.m <= nowM) x.m = nowM + 15; });
  const min = Math.min(...c.map((x) => x.m));
  const best = c.filter((x) => x.m === min);
  return { m: min, now: best.some((x) => x.now) || (isToday && min <= nowM), src: [...new Set(best.map((x) => x.src))].join('·') };
}
// 차를 가져올 때 권장 도착 시각 — 만차 예상 30분 전. 오늘이고 이미 지났으면 null(= 지금 바로)
function arriveBy(date, fa) { if (!fa) return null; const m = fa.m - 30; return date === todayStr() && m <= nowMin() ? null : Math.max(m, 0); }
function arriveText(date, fa) {
  if (!fa) return '';
  const st = date === todayStr() ? eventsOn(date).map((x) => toMin(x.start)) : [];
  if (fa.now && st.length && nowMin() > Math.max(...st)) return '지금은 공연 관람 차량으로 주차장이 가득합니다. 공연이 끝나면 출차가 몰리니 나가는 시각은 [길안내 → 공연 끝, 집에 가요 → 자가용]에서 확인하세요.';
  if (fa.now) return '지금 만차 수준입니다. 지하철(5·8·9호선)을 이용하거나 P1 주차장(562대)을 먼저 보세요.';
  const a = arriveBy(date, fa);
  return a == null ? `${hhmm(fa.m)} 무렵 만차가 예상됩니다(${fa.src}). 차를 가져오신다면 지금 바로 오세요. 늦으면 지하철이 낫습니다.`
    : `${hhmm(fa.m)} 무렵 만차가 예상됩니다(${fa.src}). 차를 가져오신다면 ${hhmm(a)} 전에 도착하세요.`;
}
const hhmm = (m) => `${pad(Math.floor(m / 60) % 24)}:${pad(m % 60)}`;
// 차는 속도(대/분): 최근 실측 2개 이상(5분 이상 간격)이면 실측, 아니면 예보 모델의 이번 시간 증가량
function pkRate() {
  let a = []; try { a = JSON.parse(localStorage.getItem('olpark_pk') || '[]'); } catch {}
  a = a.filter((x) => Date.now() - x.t < 40 * 60 * 1000);
  if (a.length >= 2 && a[a.length - 1].t - a[0].t >= 5 * 60 * 1000) {
    const f = a[0], l = a[a.length - 1];
    return { rate: (l.n - f.n) / ((l.t - f.t) / 60000), src: 'live', span: Math.round((l.t - f.t) / 60000) };
  }
  if (!MODEL) return null;
  const h = new Date().getHours(); if (h >= 23) return null;
  const { occ } = predictDay(todayStr());
  return { rate: (occ[h + 1] - occ[h]) / 60, src: 'model' };
}
// 2025년 주차장별 만차 기록(기관 '주차장 혼잡도 정보')으로 출입문 쪽별 만차 빈도 — 추정
function gateFull() {
  if (!PL || !PL.lotHist || !PL.lotsByGate) return [];
  const H = PL.lotHist;
  return Object.entries(PL.lotsByGate).map(([g, lots]) => {
    const v = lots.map((l) => H[l]).filter(Boolean);
    return { g, lots: lots.filter((l) => H[l]), full: v.length ? Math.round(v.reduce((s, x) => s + x.full, 0) / v.length) : null };
  }).filter((x) => x.full != null).sort((a, b) => a.full - b.full);
}
function spotText(p) {
  const left = p.live.capacity - p.live.parked;
  const rows = [];
  const fa = fullAt(todayStr());
  const r = pkRate();
  const starts = eventsOn(todayStr()).map((x) => toMin(x.start));
  const after = starts.length && nowMin() > Math.max(...starts); // 오늘 공연이 모두 시작됨 → 이제는 나가는 차가 중요
  if (left <= 0) rows.push('<div class="sp-t"><b>빈자리가 없습니다.</b> 주차장을 돌며 기다리지 말고 지하철(5·8·9호선)을 이용하세요.</div>');
  else if (after && p.live.parked >= p.live.capacity * 0.7) rows.push('<div class="sp-t"><b>공연 관람 차량이 주차장에 가득합니다.</b> 공연이 끝나면 한꺼번에 나가므로, 나가는 시각은 [길안내 → 공연 끝, 집에 가요 → 자가용]에서 확인하세요.</div>');
  else if (fa && fa.now) rows.push(`<div class="sp-t"><b>거의 다 찼습니다.</b> 남은 약 ${left.toLocaleString()}자리가 여러 주차장에 흩어져 있어 찾기 어렵습니다. 지하철을 권하고, 차를 가져왔다면 가장 큰 <b>P1 주차장(562대)</b>부터 확인하세요.</div>`);
  else if (fa) { const ab = arriveBy(todayStr(), fa); rows.push(`<div class="sp-t"><b>${hhmm(fa.m)} 무렵 다 찰 것으로 예상됩니다</b> <small>(${fa.src})</small>. ${ab == null ? '차를 가져오신다면 <b>지금 바로</b> 오셔야 합니다. 늦으면 지하철이 낫습니다.' : `차를 가져오신다면 ${hhmm(ab)} 전에 도착하세요.`}</div>`); }
  else rows.push('<div class="sp-t">오늘은 다 찰 것으로 예상되지 않습니다.</div>');
  if (r && r.src === 'live' && left > 0) {
    if (r.rate >= 0.3) { const m = Math.round(left / r.rate); rows.push(`<div class="sp-t"><small>최근 ${r.span}분 동안 1분에 약 ${r.rate.toFixed(1)}대씩 들어오고 있어, 이대로면 약 ${m}분 뒤 빈자리가 없어집니다.</small></div>`); }
    else if (r.rate <= -0.3) rows.push(`<div class="sp-t"><small>최근 ${r.span}분 동안 1분에 약 ${Math.abs(r.rate).toFixed(1)}대씩 빠져나가고 있습니다.</small></div>`);
  }
  const gf = gateFull();
  const hasVenue = G.ev && G.ev.date === todayStr() && venueOf(G.ev) && venueOf(G.ev).lot;
  if (!hasVenue && !after && left > 0 && gf.length >= 2 && p.live.parked / p.live.capacity >= 0.6) {
    const lo = gf[0], hi = gf[gf.length - 1];
    rows.push(`<div class="sp-g"><b>어느 주차장부터 볼까요?</b> 지난 기록상 <b>${lo.lots.join('·')}(${lo.g} 쪽)</b>가 가장 늦게 차고, ${hi.lots.join('·')}(${hi.g} 쪽)가 가장 먼저 찹니다. <small>주차장별 실시간 빈자리는 아직 공개되지 않아, 기관의 2025~2026년 만차 기록으로 안내합니다.</small></div>`);
  }
  // 내가 고른 공연장 기준으로 "어디에 대야 하는지"를 순서대로 — 주차장별 실시간 빈자리는 없으므로 약속하지 않는다
  const ev = G.ev && G.ev.date === todayStr() ? G.ev : null, v = ev && venueOf(ev);
  if (v && v.lot && left > 0 && !after) {
    const pct = p.live.parked / p.live.capacity;
    const alt = lotAdviceTop(v);
    rows.push(`<div class="sp-g"><b>${v.id} 가신다면 이 순서로 가 보세요</b><ol class="sp-ol"><li><b>${v.lot}</b> — 가장 가까운 주차장${v.gates ? ` (${v.gates[0]})` : ''}</li>${alt.map((a) => `<li><b>${a}</b></li>`).join('')}<li>모두 찼으면 <b>P1 주차장(562대, 가장 큼)</b></li></ol>` +
      `<small>${pct >= 0.8 ? '<b>남은 자리 숫자는 여러 주차장을 합친 것이라, 도착했을 때 원하는 주차장에 자리가 있다고 보장할 수 없습니다.</b> ' : ''}입구에 만차 안내가 있으면 기다리지 말고 바로 다음 주차장으로 가세요.</small></div>`);
  }
  return `<div class="spot">${rows.join('')}</div>`;
}
// 공식 이용 구역 안에서 건물에서 가까운 순 대체 주차장 이름 2곳(P1은 마지막 줄에서 따로 안내)
function lotAdviceTop(v) {
  const Z = (PL && PL.zoneServes) || {}, ZL = (PL && PL.zoneLots) || {}, MP = (PL && PL.mapPos) || { lots: {}, venues: {} }, vp = MP.venues[v.id];
  const H = (PL && PL.lotHist) || {};
  const alts = [];
  Object.keys(Z).filter((g) => Z[g].includes(v.id)).forEach((g) => (ZL[g] || []).forEach((l) => { if (!v.lot.includes(l) && !/^P1[AB]?$/.test(l) && !(v.id === '올림픽테니스경기장' && l === '테니스장') && !alts.some((a) => a.l === l)) alts.push({ l, g }); }));
  const dist = (l) => { const q = MP.lots[l]; return vp && q ? Math.hypot(vp[0] - q[0], vp[1] - q[1]) : 1e9; };
  alts.sort((a, b) => dist(a.l) - dist(b.l) || ((H[a.l] || {}).full ?? 101) - ((H[b.l] || {}).full ?? 101));
  return alts.slice(0, 2).map((a) => `${/^P/.test(a.l) ? a.l : a.l + ' 주차장'} (${a.g})`);
}
// 다시 그려도 펼쳐 둔 상태는 그대로 유지
function setLive() { const el = $('#gLive'); if (!el) return; el.innerHTML = liveText(); const b = $('#lvRe'); if (b) b.addEventListener('click', refreshLive); }
let liveBusy = false;
async function refreshLive(ev) {
  const manual = ev && ev.type === 'click';
  if (liveBusy) return; liveBusy = true;
  const b = $('#lvRe'); if (b) { b.disabled = true; b.textContent = '확인 중…'; }
  const L = await getJ('/api/live');
  liveBusy = false;
  if (L) { LIVE = L; pkSample(); setLive(); if (manual && G.ev) renderGuide(); if (window.renderIntl) window.renderIntl(); }
  else if (b) { b.disabled = false; b.textContent = '다시 시도'; }
}
function liveText() {
  // 실시간 주차 카드는 '날짜별 예보' 탭 맨 위에 둔다(길안내 첫 화면은 '어디에 가세요?'부터).
  // 공원 안 인파(서울 실시간 도시데이터)는 화면에 보이지 않고, 대규모 인파일 때 안전 안내를 켜는 판단에만 쓴다.
  const p = LIVE && LIVE.parking;
  if (!p || !p.live || p.date !== todayStr()) return '';
  const r = p.live.parked / p.live.capacity, lv = levelOf(r);
  const pct = Math.min(100, Math.round(r * 100));
  const left = Math.max(p.live.capacity - p.live.parked, 0);
  return `<div class="live"><div class="lv-top"><span class="dot"></span><b>공연장 주변 주차장 지금</b><span class="badge b${lv.cls}">${lv.name}</span><small>${new Date(LIVE.parkingAt || LIVE.fetchedAt).toTimeString().slice(0, 5)} 기준</small><button class="lv-re" id="lvRe" type="button" aria-label="실시간 주차 새로고침">새로고침</button></div>
  <div class="lv-where">북2문·동2문·남2문으로 들어가는 주차장(P1·P2·P4·P5·P6·P7 등)을 모두 합친 숫자입니다.</div>
  <div class="lv-num">${left > 0 ? `남은 자리 <b>약 ${left.toLocaleString()}</b>자리` : '<b>빈자리 없음</b>'} <span>${pct}% 사용</span></div>
  <div class="meter"><i class="b${lv.cls}" style="width:${pct}%"></i></div>
  <div class="lv-sub">${p.live.parked.toLocaleString()}대 주차 중 / 전체 ${p.live.capacity.toLocaleString()}대</div>
  ${spotText(p)}
  <small class="lv-src">출처: 한국체육산업개발 올림픽공원 실시간 주차현황 · 1분마다 갱신</small></div>`;
}
function searchItems(q) {
  q = q.trim().toLowerCase();
  const t = todayStr();
  const evs = allEvents().filter((e) => e.date >= t).sort((x, y) => (x.date + x.start).localeCompare(y.date + y.start));
  const places = PL ? PL.places : [];
  const m = (s) => String(s || '').toLowerCase().includes(q);
  return {
    evs: (q ? evs.filter((e) => m(e.title) || m(e.venue) || (placeOf(e.venue) && (placeOf(e.venue).alias || []).some(m))) : evs).slice(0, 8),
    places: (q ? places.filter((p) => m(p.id) || (p.alias || []).some(m) || m(p.type)) : places.filter((p) => p.type !== '공연장')).slice(0, 8),
  };
}
function renderGuidePicks() {
  const q = $('#gSearch') ? $('#gSearch').value : '';
  const { evs, places } = searchItems(q);
  const today = guideEvents(todayStr());
  // 날짜 → 시작 시각 순
  const byTime = (x, y) => (x.date + x.start).localeCompare(y.date + y.start);
  const later = evs.filter((e) => e.date !== todayStr()).sort(byTime);
  // 기본은 오늘 공연만. 오늘 공연이 없으면 가장 가까운 날 공연을 보여 주고, 검색하면 다른 날도 찾는다
  const list = q ? evs.slice().sort(byTime) : (today.length ? today.slice().sort(byTime) : later.filter((e) => later.length && e.date === later[0].date));
  const WD = '일월화수목금토';
  const dLabel = (d) => { const t = new Date(d + 'T00:00:00'); return `${d === todayStr() ? '오늘 · ' : ''}${t.getMonth() + 1}월 ${t.getDate()}일 (${WD[t.getDay()]})`; };
  $('#gEvents').innerHTML =
    (list.length ? list.map((e, i) => `${i === 0 || list[i - 1].date !== e.date ? `<div class="sub">${dLabel(e.date)}</div>` : ''}<button class="pbtn row2 ${G.ev && evKey(G.ev) === evKey(e) ? 'on' : ''}" data-ev="${i}"><small class="pk-t">${e.start} 시작</small><b>${e.title}</b><small>${(placeOf(e.venue) || {}).id || e.venue}</small></button>`).join('') : '') +
    (places.length ? '<div class="sub">공연 없이 시설 이용</div>' + places.map((p, i) => `<button class="pbtn row2 ${G.ev && G.ev.place && G.ev.venue === p.id ? 'on' : ''}" data-pl="${i}"><b>${p.id}</b><small>${p.type} · 가까운 출입문 ${p.gates[0]}</small></button>`).join('') : '') +
    (!list.length && !places.length ? '<p class="muted">찾는 공연이나 건물이 없습니다.</p>' : '');
  $('#gEvents').querySelectorAll('[data-ev]').forEach((b) => b.addEventListener('click', () => { G.ev = list[+b.dataset.ev]; G.sit = G.sit || 'go'; $('#gPicker').hidden = true; saveGuide(); renderGuide(); }));
  $('#gEvents').querySelectorAll('[data-pl]').forEach((b) => b.addEventListener('click', () => {
    const p = places[+b.dataset.pl], now = new Date();
    G.ev = { date: todayStr(), start: `${pad(now.getHours())}:00`, venue: p.id, title: `${p.type} 이용`, audience: 0, place: true };
    G.sit = 'go'; $('#gPicker').hidden = true; saveGuide(); renderGuide();
  }));
  document.querySelectorAll('[data-sit]').forEach((b) => b.classList.toggle('on', b.dataset.sit === G.sit));
  document.querySelectorAll('[data-mode]').forEach((b) => b.classList.toggle('on', b.dataset.mode === G.mode));
  $('#gEasy').classList.toggle('on', !!G.easy);
  $('#gLoc').classList.toggle('on', !!G.pos);
  const sitName = G.ev && G.ev.place ? { go: '가는 길', home: '집에 가는 길' }[G.sit] : { go: '공연 보러 가는 중', home: '공연 끝, 집에 가는 길' }[G.sit] || '';
  $('#gCtx').innerHTML = G.ev
    ? (G.ev.place
      ? `<div class="muted">${G.ev.date === todayStr() ? '오늘' : G.ev.date} · ${sitName}</div><div class="t1">${(placeOf(G.ev.venue) || {}).id || G.ev.venue}</div>`
      : `<div class="t1"><span class="tm">${G.ev.date === todayStr() ? '' : G.ev.date.slice(5).replace('-', '/') + ' '}${G.ev.start} 시작</span>${G.ev.title}</div><div class="muted">${(placeOf(G.ev.venue) || {}).id || G.ev.venue} · ${G.ev.date === todayStr() ? '오늘' : G.ev.date.slice(5).replace('-', '/')} · ${sitName}</div>`)
    : '<div class="t1">어디에 가세요?</div><div class="muted">[바꾸기]를 눌러 공연이나 건물을 고르세요</div>';
  $('#gSitRow').querySelectorAll('[data-sit]').forEach((b) => { b.querySelector('b').textContent = b.dataset.sit === 'go' ? (G.ev && G.ev.place ? '가는 길' : '공연 보러 가는 중') : (G.ev && G.ev.place ? '집에 가는 길' : '공연 끝, 집에 가요'); });
  if (!G.ev) $('#gPicker').hidden = false;
}
function saveGuide() { store.set('olpark_guide', { ev: G.ev && !G.ev.place && evKey(G.ev), sit: G.sit, mode: G.mode, easy: G.easy }); }
function stepsHtml(items) { return items.map((t, i) => `<div class="step"><span class="num">${i + 1}</span><div>${t}</div></div>`).join(''); }

// 지도 앱 길찾기: 좌표 대신 지도 앱의 장소 검색으로 연결(지도 앱이 가진 정확한 위치 사용)
// 카카오맵에서 실제로 검색되는 주차장 이름(2026-11 확인)
const NAVQ = { P1: '올림픽문화센터 P1주차장', P2: '올림픽공원 주차장P2', P4: '올림픽공원 P4주차장', P5: '올림픽공원 P5주차장', P6: '올림픽공원 SK올림픽핸드볼경기장 주차장', P7: '올림픽공원 주차장P7', 남2문: '올림픽공원 남2문주차장', 동2문: '올림픽공원 동2문주차장', 남3문: '올림픽공원 남3문 주차장', 서2문: '올림픽공원 서2문 주차장' };
function lotQuery(lot, gate) {
  const first = String(lot || '').split('·')[0].trim();
  const key = first.replace(/[AB]$/, '').split(' ')[0];
  return NAVQ[key] || NAVQ[gate] || NAVQ['동2문'];
}
function navBtns(q, label) {
  const k = encodeURIComponent(q);
  return `<div class="nav"><span class="nav-l">${label}</span><a class="navb" href="https://map.kakao.com/link/search/${k}" target="_blank" rel="noopener">카카오맵으로 열기</a><a class="navb" href="https://map.naver.com/p/search/${k}" target="_blank" rel="noopener">네이버 지도로 열기</a></div>`;
}
function lotAdvice(v, ratioAt) {
  // 1) 공식 안내의 가장 가까운 주차장  2) 공식 「주차장별 이용 구역」에서 이 공연장을 쓸 수 있는 다른 주차장을
  //    2025~2026 만차 기록이 적은 순으로 보여 준다(실시간 주차장별 빈자리는 공공데이터에 없어 기록으로 안내)
  const H = PL ? PL.lotHist : {}, Z = (PL && PL.zoneServes) || {}, ZL = (PL && PL.zoneLots) || {}, CARS = (PL && PL.lotCars) || {};
  const main = v.lot || '';
  const mainKey = Object.keys(H).find((k) => main.includes(k.replace(/[AB]$/, '')) || main.includes(k));
  const busyMain = mainKey && H[mainKey].full >= 35;
  const out = [];
  out.push(`가장 가까운 주차장은 <b>${main}</b>${v.lotCars ? `(${v.lotCars}대)` : ''}입니다. ${v.gates ? `<b>${v.gates[0]}</b>으로 들어오세요.` : ''}${v.lotWalk ? ` 주차 후 걸어서 ${v.lotWalk}입니다.` : ''}${navBtns(lotQuery(main, v.gates && v.gates[0]), `${main.split('·')[0]} 주차장 길찾기`)}`);
  const zones = Object.keys(Z).filter((g) => Z[g].includes(v.id));
  const alts = [];
  zones.forEach((g) => (ZL[g] || []).forEach((l) => { if (!main.includes(l) && !alts.some((a) => a.l === l)) alts.push({ l, g, h: H[l], cars: CARS[l] || CARS[l.replace(/[AB]$/, '')] }); }));
  // 건물에서 가까운 순(공식 안내도 위치). 위치를 모르는 주차장은 뒤로, 그 안에서는 만차 기록이 적은 순
  const MP = (PL && PL.mapPos) || { lots: {}, venues: {} }, vp = MP.venues[v.id];
  const dist = (l) => { const q = MP.lots[l]; return vp && q ? Math.hypot(vp[0] - q[0], vp[1] - q[1]) : 1e9; };
  const sameAsMain = (l) => (v.id === '올림픽테니스경기장' && l === '테니스장'); // 공식 가까운 주차장(P11)과 같은 곳일 수 있어 빼 둔다
  for (let k = alts.length - 1; k >= 0; k--) if (sameAsMain(alts[k].l)) alts.splice(k, 1);
  alts.sort((a, b) => dist(a.l) - dist(b.l) || (a.h ? a.h.full : 101) - (b.h ? b.h.full : 101));
  if (alts.length) {
    out.push(`<b>가까운 주차장이 찼을 때 갈 곳</b> <small>(건물에서 가까운 순)</small><ul class="lotlist">` +
      (() => { const top = alts.slice(0, 4); const p1 = alts.find((x) => /^P1[AB]$/.test(x.l)); if (p1 && !top.includes(p1)) top.push(p1); return top; })().map((a) => `<li><div class="ll-n"><b>${/^P/.test(a.l) ? a.l : a.l + ' 주차장'}</b><small>${a.g}${a.cars ? ` · ${/^P1[AB]$/.test(a.l) ? 'P1 합계 ' : ''}${a.cars}대` : ''}${a.h ? ` · 만차 기록 ${a.h.full}%` : ''}</small></div><a class="navb sm" href="https://map.kakao.com/link/search/${encodeURIComponent(lotQuery(a.l, a.g))}" target="_blank" rel="noopener">길찾기</a></li>`).join('') +
      `</ul><span class="stat">만차 기록: 기관 '주차장 혼잡도 정보'(2025년 2월~2026년 8월)에서 '만차'였던 비율입니다. 낮을수록 자리가 남아 있던 날이 많았습니다. 주차장별 실시간 빈자리는 공개되지 않습니다.</span>`);
  }
  if (busyMain && ratioAt >= 0.7 && !main.startsWith('P1')) out.push(`${main} 주차장은 기록상 만차가 잦은 곳입니다(${H[mainKey].full}%). 만차 안내가 보이면 기다리지 말고 위 목록의 다른 주차장이나 <b>P1 주차장(562대)</b>으로 가세요.`);
  return out;
}
// 주차요금(공식): 소형 10분당 600원, 하루 최대 20,000원, 10분 안에 나가면 무료 — 할인 전 금액
function parkFee(min) { if (min <= 10) return 0; return Math.min(Math.ceil(min / 10) * 600, 20000); }

// 오늘 공연인데 권장 도착 시각이 지났으면 지난 시각 대신 지금 할 일을 알려 준다
function arriveTip(e, start, normal) {
  if (e.date !== todayStr()) return normal;
  const n = nowMin();
  if (n < start - 60) return normal;
  if (n < start) return '<b>공연 시작이 가까워 지금 역과 입구가 가장 붐빕니다.</b> 서두르지 말고 오른쪽으로 걸으며, 안내 요원의 지시를 따르세요.';
  return '공연이 이미 시작했습니다. 늦게 입장할 때는 공연장 안내 요원의 안내를 따르세요.';
}
function guideGo(e, v) {
  const I = PL ? PL.info : {};
  const start = toMin(e.start);
  const { ratio } = predictDay(e.date);
  const sh = Math.floor(start / 60);
  const st = PLACES.stations.map((s) => ({ ...s, w: walkMin(distM(s, v)) })).sort((a, b) => a.w - b.w);
  const notes = [];
  let head = '', items = [];
  const f = MODEL.flow;
  if (G.mode === 'car') {
    const fa = fullAt(e.date);
    const fullM = fa && fa.m <= start ? fa.m : null; // 공연 시작 전에 차는 경우만
    const fullH = fullM != null ? Math.floor(fullM / 60) : -1;
    const isToday = e.date === todayStr(), nowM = nowMin();
    const arrive = e.place ? null : (fullM != null ? Math.max(fullM - 30, 0) : start + f.in50Min); // 만차 30분 전(다른 화면과 같은 기준)
    const rNow = ratio[Math.max(sh - 1, 0)], lvAt = fullM != null && fullM <= start - 60 ? levelOf(0.95) : levelOf(rNow);
    const late = !e.place && isToday && arrive != null && nowM >= arrive;
    const arriveBy = arrive;
    if (e.place) head = `지금 주차장 예상 <span class="badge b${levelOf(ratio[sh]).cls}">${levelOf(ratio[sh]).name}</span>`;
    else if (late && fa && fa.now) head = '<b>지금은 주차장이 거의 찼습니다</b>';
    else if (late) head = '<b>지금 바로 출발하세요</b>';
    else head = `<b>${hm(arriveBy)}</b> 전에 주차하세요`;
    if (late) notes.push(`<div class="warn">${fa && fa.now ? '지금 동2·남2·북2문 주차장이 만차 수준입니다. <b>가까운 역에 차를 두고 지하철로 오거나, P1 주차장(562대)으로 바로 가세요.</b>' : `권장 도착 시각(${hm(arriveBy)})이 지났습니다.${fullM != null ? ` ${hm(fullM)} 무렵 만차가 예상되니 지금 바로 오세요.` : ''} 공연장 앞 주차장(${(v.lot || '').split('·')[0]})이 차 있으면 기다리지 말고 P1 주차장(562대)으로 가세요.`}</div>`);
    const LPk = LIVE && LIVE.parking;
    const liveNow = e.date === todayStr() && LPk && LPk.live && LPk.date === e.date ? `<b>공연장 주변 주차장 지금: ${LPk.live.parked >= LPk.live.capacity ? '빈자리 없음' : `남은 자리 약 ${(LPk.live.capacity - LPk.live.parked).toLocaleString()}자리`} (${Math.min(100, Math.round(LPk.live.parked / LPk.live.capacity * 100))}% 사용)</b><br><small>북2·동2·남2문 주차장을 모두 합친 실시간 숫자입니다. 주차장별 빈자리는 아래 목록의 기록을 참고하세요.</small>` : '';
    items = [
      ...(liveNow ? [liveNow] : []),
      ...(e.place ? [] : [`공연 1시간 전 주차장: <span class="badge b${lvAt.cls}">${lvAt.name}</span>${fullM != null ? (fa.now ? ' · <b>지금 이미 거의 찼습니다</b> <small>(실시간)</small>' : ` · <b>${hm(fullM)} 무렵 만차 예상</b>${fa.src !== '예보' ? ` <small>(${fa.src})</small>` : ''}`) : ''}<br><span class="stat">통계상 차의 절반은 공연 ${fmtOff(f.in50Min)}까지 들어옵니다.</span>`]),
      ...lotAdvice(v, rNow),
      `주차요금: ${I.fee || '소형 10분당 600원'}${e.place || arriveBy == null ? '' : (() => { const out = endOf(e).min + 30, inM = Math.min(arriveBy, start - 30); return `<br><b>이번 공연 예상 요금: 약 ${parkFee(out - inM).toLocaleString()}원</b> <small>(${hm(inM)} 주차 ~ ${hm(out)} 출차 기준, 소형·할인 전)</small>`; })()}`,
      ...(e.place ? [] : [parkBox(e, v)]),
    ];
    if (G.easy) items.unshift(`<b>휠체어·유모차</b>: ${I.wheelchair}`);
    if (!e.place) items.push('기관 안내: 공연 시간이 가까워지면 공원 주변 도로가 많이 붐비므로 1시간가량 여유를 두세요. 행사에 따라 일부 주차장이 통제될 수 있고, <b>도로변·갓길 주차는 차 사이로 나오는 보행자와 사고 위험이 크니 하지 마세요.</b>');
    if (!late && !e.place && fullH >= 0 && fullH * 60 <= start - 60) notes.push('<div class="warn">이날은 공연 시작 전에 주차장이 찰 위험이 큽니다. 기관도 대형 행사 날에는 대중교통 이용을 권합니다.</div>');
  } else if (G.mode === 'transit') {
    const s0 = st[0];
    head = `<b>${s0.id}</b>(${s0.lines})에서 내리세요`;
    const gate = (v.gates || [])[0];
    const bus = I.busByGate && gate ? I.busByGate[gate] : null;
    items = [
      `${s0.id} <b>${({ '올림픽공원역': '3번', '한성백제역': '2번', '몽촌토성역': '1번' })[s0.id]} 출구</b>로 나와 ${v.id}까지 걸어서 약 ${s0.w}분입니다.`,
      ...(e.place ? [] : [arriveTip(e, start, `공연 시작 직전에는 역과 입구가 가장 붐빕니다. <b>${hm(start - 60)} 전</b>에 도착하면 여유 있게 입장할 수 있습니다.`)]),
      ...(bus ? [`버스는 ${gate} 정류장: ${bus}`] : []),
      `다른 역: ${st.slice(1).map((s) => `${s.id}(${s.lines}) 걸어서 ${s.w}분`).join(', ')}`,
    ];
    if (G.easy) items.push('<b>휠체어·유모차</b>: 올림픽공원역 쪽에서는 그래피티의 벽 주차장 안 경사로로 만남의광장까지 갈 수 있습니다(기관 안내). 공연 날에는 차량·관람객 동선 때문에 일부 경사로가 통제될 수 있으니, 계단을 피해야 하면 현장 안전요원이나 만남의광장 안내센터(<a href="tel:0221803566">02-2180-3566</a>)에 다른 경사로를 물어보세요.');
  } else {
    if (G.pos) {
      const g = PLACES.gates.map((x) => ({ ...x, t: distM(G.pos, x) + distM(x, v) })).sort((a, b) => a.t - b.t)[0];
      const total = walkMin(distM(G.pos, g) + distM(g, v));
      head = `<b>${g.id}</b>으로 들어가면 ${v.id}까지 약 <b>${total}분</b>`;
      items = [`지금 위치에서 ${g.id}까지 약 ${walkMin(distM(G.pos, g))}분, ${g.id}에서 ${v.id}까지 약 ${walkMin(distM(g, v))}분입니다.`];
      if (distM(G.pos, v) > 3000) {
        head = `걸어서 약 ${total}분 · <b>대중교통을 권합니다</b>`;
        notes.push('<div class="warn">지금 위치가 3km 넘게 떨어져 있습니다. 위 3번에서 [대중교통]을 누르면 가까운 역과 출구를 안내합니다.</div>');
      }
    } else {
      const g = PLACES.gates.map((x) => ({ ...x, d: distM(x, v) })).sort((a, b) => a.d - b.d)[0];
      head = `<b>${g.id}</b>으로 들어오세요`;
      items = [`${g.id}에서 ${v.id}까지 걸어서 약 ${walkMin(g.d)}분입니다. 아래 [내 위치 사용하기]를 누르면 지금 위치에서 가장 빠른 출입문을 알려 드립니다.`];
    }
    items[0] += navBtns(`올림픽공원 ${v.id}`, `${v.id} 걸어서 길찾기`);
    if (!e.place) items.push(arriveTip(e, start, `공연 시작 30분 전부터 공연장 앞이 붐빕니다. ${hm(start - 60)} 전에 도착하면 여유 있습니다.`));
    if (G.easy) items.push(`<b>휠체어·유모차</b>: ${I.wheelchair} 공연 날에는 일부 경사로가 통제될 수 있으니 계단을 피해야 하면 현장 안전요원이나 만남의광장 안내센터(<a href="tel:0221803566">02-2180-3566</a>)에 다른 경사로를 물어보세요.`);
  }
  const after = []; // 가는 길: 먼저 알아야 할 것(주차·도착)을 위에, 안전 수칙은 바로 아래에 이어서
  if (!e.place) {
    const audGo = eventsOn(e.date).filter((x) => Math.abs(toMin(x.start) - start) <= 60).reduce((a, x) => a + Number(x.audience || 0), 0);
    if (audGo >= BIG_CROWD || (e.date === todayStr() && crowdNow() >= 3)) after.push(safetyBox('go'));
  }
  return { head, items, notes, after };
}


// ---------- 분산 안내 · 내 차 위치 ----------
// 이 휴대폰마다 고정된 번호(0~1). 같은 안내를 받는 사람들을 역·출발 시각별로 나눠 배정할 때 쓴다.
function myLuck() {
  let u = store.get('olpark_uid');
  if (typeof u !== 'number') { u = Math.random(); store.set('olpark_uid', u); }
  return u;
}
// 여러 선택지 중 비율(weights)대로 이 휴대폰을 하나에 배정
function pickByShare(list, weights) {
  const sum = weights.reduce((a, b) => a + b, 0) || 1;
  let acc = 0; const r = myLuck() * sum;
  for (let i = 0; i < list.length; i++) { acc += weights[i]; if (r < acc) return i; }
  return list.length - 1;
}
function myCar(date) { const c = store.get('olpark_car'); return c && c.date === date ? c : null; }
function parkBox(e, v) {
  const main = (v.lot || '').split('·')[0].trim();
  const c = myCar(e.date);
  const lots = [...new Set([main, 'P1'].filter(Boolean))];
  return `<div class="park"><div class="park-t">주차했으면 눌러 두세요 <small>공연 끝나고 차 있는 곳으로 안내합니다</small></div>
  <div class="park-b">${lots.map((l) => `<button class="pk ${c && c.lot === l ? 'on' : ''}" data-park="${l}">${l} 주차장</button>`).join('')}<button class="pk ${c && c.lot === '기타' ? 'on' : ''}" data-park="기타">다른 곳</button></div>
  ${c ? `<div class="park-s">저장됨: <b>${c.lot === '기타' ? '다른 곳' : c.lot + ' 주차장'}</b> · ${c.time}${c.lat ? ' · 위치 포함' : ''}${c.far ? '<br>공원 밖에서 눌러 위치는 저장하지 않았습니다. 주차한 뒤 다시 누르면 위치까지 저장됩니다.' : ''}</div>` : ''}</div>`;
}
function saveCar(lot, e) {
  const now = new Date();
  const c = { lot, date: e.date, time: `${pad(now.getHours())}:${pad(now.getMinutes())}` };
  store.set('olpark_car', c); renderGuide();
  // 공원 안(공연장에서 1.5km 이내)에서 눌렀을 때만 GPS 위치를 함께 저장한다.
  // 집이나 오는 길에 미리 누르면 엉뚱한 곳으로 길찾기가 안내되므로 주차장 이름만 저장한다.
  const v = venueOf(e);
  if (navigator.geolocation) navigator.geolocation.getCurrentPosition((p) => {
    const pos = { lat: p.coords.latitude, lng: p.coords.longitude };
    if (v && v.lat && distM(v, pos) > 1500) { c.far = true; store.set('olpark_car', c); renderGuide(); return; }
    Object.assign(c, pos); delete c.far; store.set('olpark_car', c); renderGuide();
  }, () => {}, { enableHighAccuracy: true, timeout: 8000 });
}

// ---------- 안전 최우선 안내 (설계 기준: docs/SAFETY_DESIGN.md) ----------
// 근거: 행정안전부 「다중운집 인파사고 대비 국민행동요령」. 대규모 퇴장(같은 시간대 1만 명 이상)이거나
// 공원 안 실시간 인파가 '붐빔' 단계면, 안내의 맨 위에 안전 수칙을 먼저 보여 주고 출발 시각까지 나눠 배정한다.
const BIG_CROWD = 10000;
function crowdNow() { const P = PEOPLE; return P && P.level && P.time && P.time.slice(0, 10) === todayStr() ? (PCLS[P.level] || 0) : 0; }
function safetyBox(kind) {
  const walk = '<li>오른쪽으로 걷고, 갑자기 멈추거나 방향을 바꾸지 마세요.</li><li>좁은 길·계단·비탈길은 특히 조심하세요.</li><li>걸음이 느려지거나 다른 사람과 몸이 닿으면 바로 그 자리를 벗어나세요.</li><li>위험하다고 느끼면 바로 <a href="tel:112">112</a>·<a href="tel:119">119</a>에 신고하세요.</li>';
  const before = '<li>입장 전에 출입구와 빠져나갈 길(대피로)을 미리 확인하세요.</li>';
  return `<div class="safety"><b>안전이 먼저입니다</b><ul>${kind === 'go' ? before : ''}${walk}</ul>
  <details><summary>사람에게 밀려 움직일 수 없을 때</summary><ul><li>버티지 말고 밀리는 방향으로 몸을 맡기세요.</li><li>두 손을 가슴 앞에 모아 숨 쉴 공간을 만드세요.</li><li>아이는 안거나 목마를 태우세요.</li><li>떨어진 물건은 줍지 마세요.</li><li>넘어지면 두 팔로 머리를 감싸고 몸을 공처럼 웅크리세요.</li></ul></details>
  <small>행정안전부 「다중운집 인파사고 대비 국민행동요령」</small></div>`;
}
// 걸어서 나가는 사람도 출발 시각을 나눈다(차량 분산과 다른 번호를 써서 역 배정과 겹치지 않게)
function walkWave(end, n) {
  const u = (myLuck() * 7.31) % 1, k = Math.min(n - 1, Math.floor(u * n));
  const nowM = nowMin();
  return { k, n, at: end + k * 10, past: false, nowM };
}
function guideHome(e, v) {
  const I = PL ? PL.info : {};
  const E = endOf(e), end = E.min;
  const notes = [];
  const same = e.place ? [] : eventsOn(e.date).filter((x) => Math.abs(toMin(x.start) - toMin(e.start)) <= 60);
  const aud = same.reduce((s, x) => s + Number(x.audience || 0), 0);
  const big = !e.place && (aud >= BIG_CROWD || (e.date === todayStr() && crowdNow() >= 3));
  if (same.length > 1) notes.push(`<div class="warn">같은 시간대에 ${same.filter((x) => evKey(x) !== evKey(e)).map((x) => (placeOf(x.venue) || {}).id || x.venue).join(', ')} 공연도 끝나 약 ${aud.toLocaleString()}명이 함께 나옵니다.</div>`);
  let head = '', items = [];
  if (G.mode === 'car') {
    const w = exitWait(aud);
    const c = myCar(e.date);
    // 1) 내 차 있는 곳
    if (c && c.lot !== '기타') {
      const gate = LOT_GATE(c.lot);
      const walk = c.lat ? `걸어서 약 ${walkMin(distM(v, c))}분` : '';
      const link = c.lat ? `https://map.kakao.com/link/to/${encodeURIComponent('내 차')},${c.lat},${c.lng}` : `https://map.kakao.com/link/search/${encodeURIComponent(lotQuery(c.lot, gate))}`;
      items.push(`<b>내 차: ${c.lot} 주차장</b>${gate ? `(${gate} 쪽)` : ''} ${walk}<br><span class="stat">${c.time}에 ${c.lat ? '저장한 위치입니다' : '주차장 이름만 저장했습니다'}. 올 때 들어온 ${gate || '출입문'} 방향으로 되돌아가면 됩니다.</span><div class="nav"><a class="navb" href="${link}" target="_blank" rel="noopener">내 차까지 길찾기 (카카오맵)</a></div>`);
    } else if (c && c.lat) {
      items.push(`<b>내 차</b>: ${c.time}에 저장한 위치<div class="nav"><a class="navb" href="https://map.kakao.com/link/to/${encodeURIComponent('내 차')},${c.lat},${c.lng}" target="_blank" rel="noopener">내 차까지 길찾기 (카카오맵)</a></div>`);
    } else if (!e.place) {
      items.push('<b>내 차 위치</b>: 저장된 곳이 없습니다. 다음에는 [공연 보러 가는 중 → 자가용]에서 주차한 곳을 눌러 두면 끝나고 바로 안내합니다.');
    }
    // 주차요금 예상(저장한 주차 시각부터 내 출차 시각까지)
    const feeItem = (exitM) => (c && c.time ? `<b>예상 주차요금: 약 ${parkFee(exitM - toMin(c.time)).toLocaleString()}원</b> <small>(${c.time} 주차 ~ ${hm(exitM)} 출차, 소형·할인 전. 10분 안에 나가면 무료, 하루 최대 20,000원)</small>` : '');
    // 2) 출발 시각 분산: 모두 바로 나가면 출구에서 오래 막힌다.
    //    차량을 몇 묶음으로 나눠 내보내면 묶음마다 대기가 짧아진다. 이 휴대폰은 그중 한 묶음에 배정.
    const isToday = e.date === todayStr(), nowM = nowMin();
    const gone = isToday && nowM > end + w.clearMin; // 출차가 다 빠졌을 시각이 지남
    if (!e.place && w.clearMin >= 20 && gone) {
      head = '지금은 바로 출차해도 됩니다';
      if (feeItem(nowM)) items.push(feeItem(nowM));
      notes.push(`<div class="safe">공연이 끝난 지 ${nowM - end}분이 지나 출차 행렬은 대부분 빠졌을 시각입니다.</div>`);
    } else if (!e.place && w.clearMin >= 20) {
      const n = Math.min(4, Math.max(2, Math.ceil(w.clearMin / 20)));
      const waveWait = Math.max(2, Math.round(w.clearMin / n / 2));
      const gap = Math.max(15, Math.round(w.clearMin / n / 5) * 5);
      const all = Array.from({ length: n }, (_, k) => ({ d: k * gap }));
      // 오늘 이미 지난 출차 시각은 빼고, 남은 시각에만 나눠 배정한다
      const waves = isToday ? all.filter((x) => end + x.d + 5 >= nowM) : all;
      if (!waves.length) waves.push({ d: Math.max(nowM - end, 0) });
      const mine = waves[pickByShare(waves, waves.map(() => 1))];
      head = mine.d ? `<b>${hm(end + mine.d)}</b>에 출차하세요` : `<b>${hm(end)}</b> 끝나면 바로 출차하세요`;
      if (feeItem(end + mine.d)) items.push(feeItem(end + mine.d));
      notes.push(`<div class="safe">공연이 끝나면 차량 약 ${w.cars.toLocaleString()}대가 한꺼번에 나갑니다. 모두 바로 나가면 출구 대기가 평균 ${w.avgWait}분, 길게는 ${w.clearMin}분입니다. 이 안내를 받는 분들을 ${n}개 시간대로 나눠 내보내면 시간대마다 대기가 약 ${waveWait}분으로 줄어듭니다.</div>`);
      items.push(`<b>나눠 나가기</b><table class="slots">${waves.map((x) => `<tr class="${x === mine ? 'me' : ''}"><td>${hm(end + x.d)}${x.d ? '' : ' (바로)'}</td><td>대기 약 ${waveWait}분</td><td>${x === mine ? '내 출발 시각' : ''}</td></tr>`).join('')}</table><span class="stat">차 안에서 막혀 있는 대신 공원에서 쉬거나 식사를 하고 나가세요.</span><div class="nav"><a class="navb" href="https://www.ksponco.or.kr/olympicpark/menu.es?mid=a20106010000" target="_blank" rel="noopener">식당·카페 보기</a><a class="navb" href="https://www.ksponco.or.kr/olympicpark/menu.es?mid=a20106020000" target="_blank" rel="noopener">화장실·편의시설</a></div>`);
    } else {
      head = '바로 출차해도 괜찮습니다';
      if (feeItem(e.date === todayStr() ? Math.max(nowMin(), end) : end)) items.push(feeItem(e.date === todayStr() ? Math.max(nowMin(), end) : end));
    }
    // 3) 나가는 출입문
    const go = MODEL.gateOut || {};
    const q = Object.entries(go).filter(([k]) => ['북2문', '동2문', '남2문'].includes(k)).sort((a, b) => a[1] - b[1]);
    if (q.length && !e.place) items.push(`통계상 공연 날 출차의 ${go['동2문']}%가 동2문으로 몰립니다. 주차한 곳에서 갈 수 있다면 <b>${q[0][0]}</b>(${q[0][1]}%)이 덜 붐빕니다.`);
    items.push('주차장 안은 사람과 차가 섞입니다. 출차 중에는 보행자를 먼저 살피세요.');
  } else if (G.mode === 'transit') {
    const plan = homePlan(v, Math.max(aud, 500));
    const wt = (m) => (m <= 1 ? '대기 거의 없음' : `대기 약 ${m}분`);
    // 관람객을 계산된 비율대로 세 역에 나눠 배정(G.pos가 있으면 집 방향은 고려하지 않고 비율만)
    const crowd = !e.place && aud >= 3000;
    const idx = crowd ? pickByShare(plan.opts, plan.opts.map((o) => Math.max(o.people, 0))) : 0;
    const best = plan.opts[idx];
    head = `<b>${best.s.id}</b>으로 가세요 · 총 약 <b>${best.total}분</b>`;
    if (big) {
      const w = walkWave(end, 3);
      const isToday = e.date === todayStr(), at = isToday ? Math.max(w.at, nowMin()) : w.at;
      head = `<b>${hm(at)}</b>에 출발해 <b>${best.s.id}</b>으로 가세요`;
      notes.push(`<div class="safe">공연이 끝나면 지하철 이용객 약 ${Math.round(plan.subwayPeople).toLocaleString()}명이 움직입니다. 한꺼번에 나가면 역 계단과 출입구가 위험할 만큼 붐빕니다. 이 안내를 받는 분들을 <b>출발 시각(종료 직후·10분 뒤·20분 뒤)</b>과 <b>역</b>으로 나눠 안내합니다. 당신의 출발 시각은 <b>${hm(at)}</b>입니다. 그때까지 자리나 넓은 곳에서 기다려 주세요.</div>`);
    }
    if (crowd && !big) notes.push(`<div class="safe">공연이 끝나면 지하철 이용객 약 ${Math.round(plan.subwayPeople).toLocaleString()}명이 한꺼번에 움직입니다. 이 안내를 받는 분들을 세 역으로 나눠 안내하고 있습니다. 안내받은 역으로 가면 모두 덜 기다립니다.</div>`);
    items = [
      `${best.s.id}(${best.s.lines})까지 걸어서 ${best.s.walk}분, ${wt(best.wait)}이 예상됩니다.${e.date === todayStr() ? `<div id="gTrain" class="train" data-st="${best.s.id}" data-walk="${best.s.walk}"></div>` : ''}${navBtns(best.s.id, `${best.s.id} 걸어서 길찾기`)}`,
      ...(crowd && plan.naiveWait - best.wait >= 5 ? [`모두 ${plan.near.id}으로 몰리면 대기만 약 ${plan.naiveWait}분입니다.`] : []),
      ...plan.opts.filter((o) => o !== best).map((o) => `다른 길: ${o.s.id}(${o.s.lines}) 걸어서 ${o.s.walk}분 + ${wt(o.wait)} = 약 ${o.total}분`),
      '사람이 많은 계단·에스컬레이터 앞에서는 멈추지 말고 안내 요원의 지시를 따르세요.',
      ...(e.place ? [] : ['<b>택시를 타려면</b>: 공연 직후 올림픽공원역 앞은 택시 대기 줄이 길고 차가 들어오기 어렵습니다. 공연장에서 떨어진 출입문 쪽 큰길로 걸어가서 타세요. 앱으로 부를 때는 출입문 이름(예: 남2문)을 만날 곳으로 정하면 찾기 쉽습니다.']),
    ];
  } else {
    let g;
    if (G.pos) g = PLACES.gates.map((x) => ({ ...x, t: distM(v, x) + distM(x, G.pos) })).sort((a, b) => a.t - b.t)[0];
    else g = PLACES.gates.map((x) => ({ ...x, t: distM(v, x) })).sort((a, b) => a.t - b.t)[0];
    head = `<b>${g.id}</b>으로 나가세요`;
    if (big) {
      const w = walkWave(end, 3);
      const at = e.date === todayStr() ? Math.max(w.at, nowMin()) : w.at;
      head = `<b>${hm(at)}</b>에 <b>${g.id}</b>으로 나가세요`;
      notes.push(`<div class="safe">공연 직후 출입문 앞이 가장 붐빕니다. 출발 시각을 나눠 안내하고 있으니 <b>${hm(at)}</b>까지 넓은 곳에서 기다렸다가 이동하세요.</div>`);
    }
    items = [
      `${v.id}에서 ${g.id}까지 걸어서 약 ${walkMin(distM(v, g))}분입니다.${G.pos ? ' 지금 위치 기준으로 가장 빠른 출입문입니다.' : ' [내 위치 사용하기]를 누르면 집 방향에 맞는 출입문을 알려 드립니다.'}`,
      ...(e.place || big ? [] : ['공연 직후 15분은 출입문 앞이 가장 붐빕니다. 인파가 줄어든 뒤 이동하면 더 안전합니다.']),
    ];
  }
  if (big) notes.unshift(safetyBox('home'));
  if (G.easy) items.push(`<b>휠체어·유모차</b>: ${I.wheelchair} 공연 날에는 일부 경사로가 통제될 수 있으니 계단을 피해야 하면 현장 안전요원이나 만남의광장 안내센터(<a href="tel:0221803566">02-2180-3566</a>)에 다른 경사로를 물어보세요.`);
  if (end >= 21 * 60) items.push(I.hours || '');
  items.push(I.lost ? `${I.lost}${I.lostUrl ? `<div class="nav"><a class="navb" href="${I.lostUrl}" target="_blank" rel="noopener">유실물센터 공지 보기</a></div>` : ''}` : '');
  return { head, items: items.filter(Boolean), notes, end, official: E.official };
}

// 지하철 실시간 도착(서울시 열린데이터광장) — 오늘 귀가 안내에서만
async function loadTrains() {
  const box = $('#gTrain'); if (!box) return;
  const st = box.dataset.st, walk = Number(box.dataset.walk) || 0;
  box.innerHTML = '<span class="stat">실시간 열차 도착 정보를 불러오는 중…</span>';
  try {
    const r = await fetch(`/api/subway?st=${encodeURIComponent(st)}`);
    if (!r.ok) throw new Error();
    const d = await r.json();
    if (!d.list || !d.list.length) throw new Error();
    const now = Date.now();
    const eta = (t) => (t.sec > 0 ? t.sec - Math.max(0, (now - Date.parse(t.at.replace(' ', 'T') + '+09:00')) / 1000) : null);
    const groups = {};
    for (const t of d.list) { const k = `${t.line} ${((t.dir.split(' - ')[1] || t.dir).replace(/\s*\(급행\)/, '').replace(/방면$/, ' 방면'))}`; (groups[k] = groups[k] || []).push(t); }
    const fmt = (t) => { const s = eta(t); return s !== null ? (s < 60 ? '곧 도착' : `${Math.round(s / 60)}분 후`) : t.msg.replace(/\s*\(.*\)$/, ''); };
    let html = `<div class="train-t">${st} 실시간 열차 <small>${d.list[0].at.slice(11, 16)} 기준</small></div>`;
    for (const [k, ts] of Object.entries(groups)) {
      ts.sort((x, y) => (eta(x) ?? 9e9) - (eta(y) ?? 9e9));
      const can = ts.find((t) => eta(t) !== null && eta(t) > walk * 60);
      html += `<div class="tr"><b>${k}</b><span>${ts.slice(0, 2).map((t) => fmt(t) + (t.express ? '(급행)' : '') + (t.last ? ' <em>막차</em>' : '')).join(' · ')}</span>${can ? `<small>지금 걸어가면(${walk}분) ${Math.round(eta(can) / 60)}분 후 열차를 탈 수 있습니다</small>` : ''}</div>`;
    }
    if (d.list.some((t) => t.last)) html += '<div class="warn">막차가 곧 도착합니다. 서둘러 이동하거나 다른 교통편을 준비하세요.</div>';
    box.innerHTML = html;
  } catch {
    box.innerHTML = '';
  }
}

function shareGuide(e, v, r, sub) {
  const strip = (h) => { const d = document.createElement('div'); d.innerHTML = h; return d.textContent.replace(/\s+/g, ' ').trim(); };
  const lines = [`[${(document.title || '').split('·')[0].trim()}] ${v.id}${e.place ? '' : ' · ' + e.title}`, sub, strip(r.head)];
  const c = myCar(e.date);
  if (G.mode === 'car' && c && c.lot !== '기타') lines.push(`내 차: ${c.lot} 주차장${c.lat ? ` https://map.kakao.com/link/map/${encodeURIComponent('내 차')},${c.lat},${c.lng}` : ''}`);
  lines.push('헤어지면 만날 곳: 만남의광장 안내센터', location.origin);
  const text = lines.filter(Boolean).join('\n');
  const done = () => { const b = $('#gShare'); if (b) { b.textContent = '복사했습니다. 카톡에 붙여 넣으세요'; setTimeout(() => { b.textContent = '같이 온 사람에게 보내기'; }, 2500); } };
  if (navigator.share) navigator.share({ text }).catch(() => {});
  else if (navigator.clipboard) navigator.clipboard.writeText(text).then(done, () => prompt('아래 글을 복사하세요', text));
  else prompt('아래 글을 복사하세요', text);
}

function renderGuide() {
  renderGuidePicks();
  setLive();
  const out = $('#gOut');
  if (!G.ev || !G.sit) { out.innerHTML = ''; return; }
  if (!G.mode) { out.innerHTML = '<p class="muted" style="text-align:center">어떻게 이동하시나요? 위에서 하나만 누르세요.</p>'; return; }
  const e = G.ev, v = venueOf(e);
  const r = G.sit === 'go' ? guideGo(e, v) : guideHome(e, v);
  const modeName = { car: '자가용으로', transit: '대중교통으로', walk: '걸어서' }[G.mode];
  const sub = G.sit === 'go' ? `${e.place ? '' : e.start + ' 시작 · '}${modeName} 가는 길` : `${e.place ? '' : `${hm(r.end)} 종료${r.official ? '' : ' 예상'} · `}${modeName} 집에 가는 길`;
  const hh = G.sit === 'go' ? Math.max(parseInt(e.start, 10) - (e.place ? 0 : 1), 0) : Math.min(Math.floor((r.end ?? 0) / 60), 23);
  const wx = wxText(e.date, hh);
  const adv = wxAdvice(e.date, Math.max(hh - 2, 0), Math.min(hh + 2, 23));
  out.innerHTML = `<div class="card answer"><div class="ans-head"><div class="ans-sub">${sub}</div><div class="big">${r.head}</div>${wx ? `<div class="ans-wx">${wx}</div>` : ''}</div><div class="ans-body">${r.notes.join('')}${adv}${stepsHtml(r.items)}${(r.after || []).join('')}<button id="gShare" class="share">같이 온 사람에게 보내기</button></div></div>
  <p class="note">공공데이터 통계와 기관 실시간 정보로 계산한 안내입니다. 현장 안내가 있으면 현장 안내를 따르세요.</p>`;
  const sb = $('#gShare'); if (sb) sb.addEventListener('click', () => shareGuide(e, v, r, sub));
  loadTrains();
  out.querySelectorAll('[data-park]').forEach((b) => b.addEventListener('click', () => saveCar(b.dataset.park, e)));
}

function tickClock() {
  const d = new Date(), wd = '일월화수목금토'[d.getDay()];
  const el = $('#clock'); if (el) el.innerHTML = `<span class="cd">${d.getMonth() + 1}월 ${d.getDate()}일 (${wd}) </span><b>${pad(d.getHours())}:${pad(d.getMinutes())}</b>`;
}
tickClock(); setInterval(tickClock, 15000);

function initGuide() {
  const t = todayStr();
  const saved = store.get('olpark_guide') || {};
  const evs = guideEvents(t);
  G.ev = allEvents().find((e) => evKey(e) === saved.ev && e.date >= t) || evs.slice().sort((x, y) => y.audience - x.audience)[0] || null;
  G.mode = saved.mode || null; G.easy = !!saved.easy;
  const now = new Date().getHours() * 60 + new Date().getMinutes();
  if (G.ev) G.sit = G.ev.date === t && now >= endOf(G.ev).min - 30 ? 'home' : 'go';
  $('#gChange').addEventListener('click', () => { const pk = $('#gPicker'); pk.hidden = !pk.hidden; if (!pk.hidden) { pk.scrollIntoView({ behavior: 'smooth', block: 'start' }); if (matchMedia('(pointer:fine)').matches) $('#gSearch').focus({ preventScroll: true }); } });
  $('#gSearch').addEventListener('input', renderGuidePicks);
  $('#gSearch').addEventListener('focus', () => { if (!matchMedia('(pointer:fine)').matches) setTimeout(() => $('#gPicker').scrollIntoView({ block: 'start' }), 350); }); // 자판이 올라와도 입력칸·목록이 보이게
  $('#gEasy').addEventListener('click', () => { G.easy = !G.easy; saveGuide(); renderGuide(); });
  // 고르면 답이 바로 보이도록 답 위치로 내려 준다(답이 이미 화면에 보이면 그대로)
  const toAnswer = () => { const o = $('#gOut'); if (o.firstElementChild && o.getBoundingClientRect().top > window.innerHeight * 0.55) o.scrollIntoView({ behavior: 'smooth', block: 'start' }); };
  document.querySelectorAll('[data-sit]').forEach((b) => b.addEventListener('click', () => { G.sit = b.dataset.sit; saveGuide(); renderGuide(); toAnswer(); }));
  document.querySelectorAll('[data-mode]').forEach((b) => b.addEventListener('click', () => { G.mode = b.dataset.mode; saveGuide(); renderGuide(); toAnswer(); }));
  $('#gLoc').addEventListener('click', () => {
    if (!navigator.geolocation) { $('#gLocMsg').textContent = '이 브라우저에서는 위치 기능을 쓸 수 없습니다.'; return; }
    $('#gLocMsg').textContent = '위치를 확인하고 있습니다…';
    navigator.geolocation.getCurrentPosition(
      (p) => { G.pos = { lat: p.coords.latitude, lng: p.coords.longitude }; $('#gLocMsg').textContent = '내 위치를 반영했습니다.'; renderGuide(); },
      () => { $('#gLocMsg').textContent = '위치 권한이 허용되지 않았습니다. 위치 없이도 안내는 볼 수 있습니다.'; },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  });
  renderGuide();
}

// ---------- 기관용 분석 (공연 관람객 흐름 · 날씨 · 출입문) ----------
function lineChart(xs, series, opt) {
  const W = 760, Hh = 220, pl = 40, pb = 28, pt = 10;
  const all = series.flatMap((s) => s.ys); const ymax = Math.max(...all) * 1.1, ymin = Math.min(0, ...all);
  const X = (x) => pl + ((x - xs[0]) / (xs[xs.length - 1] - xs[0])) * (W - pl - 10);
  const Y = (y) => pt + (1 - (y - ymin) / (ymax - ymin)) * (Hh - pt - pb);
  let g = `<svg viewBox="0 0 ${W} ${Hh}" class="svgc" role="img">`;
  g += `<line x1="${X(0)}" x2="${X(0)}" y1="${pt}" y2="${Hh - pb}" stroke="#1d2533" stroke-dasharray="4 3"/><text x="${X(0) + 4}" y="${pt + 12}" font-size="12">공연 시작</text>`;
  for (let x = xs[0]; x <= xs[xs.length - 1]; x += 60) g += `<text x="${X(x)}" y="${Hh - 8}" font-size="11" text-anchor="middle" fill="#5d6878">${x === 0 ? '0' : (x > 0 ? '+' : '') + x / 60 + '시간'}</text>`;
  g += `<line x1="${pl}" x2="${W - 10}" y1="${Y(0)}" y2="${Y(0)}" stroke="#dfe5ee"/>`;
  series.forEach((s) => { g += `<polyline fill="none" stroke="${s.color}" stroke-width="2.5" points="${xs.map((x, i) => `${X(x)},${Y(s.ys[i])}`).join(' ')}"/>`; });
  return g + '</svg>' + `<div class="legend">${series.map((s) => `<span class="lv" style="background:${s.color}"></span>${s.name}`).join(' ')}</div>`;
}
const fmtOff = (m) => (m < 0 ? `${Math.floor(-m / 60) ? Math.floor(-m / 60) + '시간 ' : ''}${-m % 60 ? (-m % 60) + '분 ' : ''}전` : `${Math.floor(m / 60) ? Math.floor(m / 60) + '시간 ' : ''}${m % 60 ? (m % 60) + '분 ' : ''}후`);
function renderAnalysis() {
  const f = MODEL.flow, w = MODEL.weather;
  let h = `<div class="card"><h3>공연 관람객 흐름 분석 (2025년, 10분 단위)</h3>
    <p>공연 시작 전후로 평소보다 더 들어오고 나간 차량을 관람객 1천 명당으로 나타냈습니다.</p>
    ${lineChart(f.offsets, [{ name: '추가 입차', color: '#9a6700', ys: f.inPer1000 }, { name: '추가 출차', color: '#ec7f2c', ys: f.outPer1000 }])}
    <div class="grid3">
      <div class="kpi"><small>공연 전 추가 입차의 절반</small><b>시작 ${fmtOff(f.in50Min)}</b></div>
      <div class="kpi"><small>입차가 가장 몰리는 때</small><b>시작 ${fmtOff(f.peakInMin)}</b></div>
      <div class="kpi"><small>출차가 가장 몰리는 때</small><b>시작 ${fmtOff(f.peakOutMin)}</b></div>
    </div>
    <p class="muted">운영 권고: 공연 시작 ${fmtOff(f.in50Min - 60).replace(' 전', '')} 전부터 주차 안내 인력과 임시 주차 구역을 준비하고, 공연 종료 직후 30분은 출구 개방을 늘리세요.</p>
    <table><thead><tr><th>날짜</th><th>공연</th><th>관람객</th><th>공연 전 추가 입차</th><th>입차 최고</th></tr></thead><tbody>
    ${f.shows.map((s) => `<tr><td>${s.d} ${s.start}</td><td>${s.title}</td><td>${s.aud.toLocaleString()}</td><td>${s.extraIn.toLocaleString()}대</td><td>시작 ${fmtOff(s.peakIn)}</td></tr>`).join('')}
    </tbody></table></div>`;
  h += `<div class="card"><h3>날씨 기반 운영 전략</h3>
    <p>공연이 없는 날 오전 9시~오후 9시, 같은 요일·시간·달 기준 평소 대비 주차 차량 비율입니다(맑은 시간 = 100).</p>
    <table><thead><tr><th>조건</th><th>주차 차량</th><th>분석 시간</th></tr></thead><tbody>
    <tr><td>비 1mm 이상</td><td><b>${w.rain}</b></td><td>${w.rain_hours}시간</td></tr>
    ${w.temp.map((t) => `<tr><td>기온 ${t.bin}</td><td>${t.pct}</td><td>${t.hours}시간</td></tr>`).join('')}
    ${w.hum.map((t) => `<tr><td>습도 ${t.bin}</td><td>${t.pct}</td><td>${t.hours}시간</td></tr>`).join('')}
    </tbody></table>
    ${w.show_rain_days ? `<p>비 온 공연 날(${w.show_rain_days}일)에는 공연 전 추가 입차가 관람객 1천 명당 ${w.show_rain_extraIn_per1000}대로, 맑은 공연 날(${w.show_dry_extraIn_per1000}대)보다 적었습니다.</p>` : ''}
    <div class="safe"><b>비 예보일 전략</b> · 야외 주차 안내 인력 축소 · 역~공연장 동선과 실내 대기 공간에 인력 배치 · 실내 공연·실내 시설 안내 강화</div>
    <div class="safe"><b>영하·폭염일 전략</b> · 야외 대기줄을 짧게 운영 · 입장 시각 분산 안내</div></div>`;
  const gi = MODEL.gateIn, go = MODEL.gateOut;
  h += `<div class="card"><h3>공연 날 출입문 이용 (주차 공간 배치)</h3><table><thead><tr><th>출입문</th><th>들어온 차량</th><th>나간 차량</th></tr></thead><tbody>
    ${Object.keys(gi).map((k) => `<tr><td>${k}</td><td>${gi[k]}%</td><td>${go[k] ?? '-'}%</td></tr>`).join('')}</tbody></table>
    <p class="muted">공연 날 차량의 대부분이 북2문·동2문·남2문으로 드나듭니다. 남2문·서2문 쪽 주차로 나눠 안내하는 방안을 제안합니다.</p></div>`;
  const v = MODEL.valid;
  h += `<div class="card"><h3>예측 정확도</h3><p>시간 순서로 앞 75% 공연일로 계수를 만들고, 뒤 25%(${v.test_days}일, ${v.cut} 이후)를 예측해 공연 전후 7시간의 주차 차량 수를 비교했습니다. 평균 오차 ${v.mae_cars}대로, 공연·날씨를 고려하지 않은 평소 평균(${v.naive_mae_cars}대)보다 ${v.improve_pct}% 정확했습니다.</p></div>`;
  $('#analysis').innerHTML = h;
}

// ---------- 기관용: 주차장별 만차 기록 ----------
function renderLotStats() {
  const box = $('#lotStats'); if (!box || !PL || !PL.lotHist) return;
  const H = PL.lotHist, ZL = PL.zoneLots || {}, CARS = PL.lotCars || {};
  const zoneOf = (l) => Object.keys(ZL).find((g) => ZL[g].includes(l)) || '-';
  const rows = Object.entries(H).sort((a, b) => b[1].full - a[1].full);
  box.innerHTML = `<div class="card"><h3>주차장별 만차 기록</h3><p class="muted">기관 '주차장 혼잡도 정보'(2025년 2월~2026년 8월, 기록 699건) 중 주차장마다 '만차'로 기록된 비율과, 만차가 기록된 시각의 중앙값입니다.</p>
  <table><thead><tr><th>주차장</th><th>출입문 구역</th><th>주차면</th><th>만차 비율</th><th>주로 만차 시각</th><th>기록 수</th></tr></thead><tbody>${rows.map(([l, h]) => `<tr><td>${l}</td><td>${zoneOf(l)}</td><td>${CARS[l] || (CARS[l.replace(/[AB]$/, '')] ? `P1 합계 ${CARS.P1}` : '-')}</td><td><b>${h.full}%</b></td><td>${h.fullHourMed}시</td><td>${h.n}</td></tr>`).join('')}</tbody></table>
  <p class="muted"><b>데이터 개선 제안</b> · 만차 때문에 들어오지 못하고 돌아간 차량 수와 주차장별 실시간 빈자리는 아직 공개되지 않습니다. 이 두 가지가 공개되면 방문객을 빈 주차장으로 바로 안내하고, 만차로 인한 불편을 숫자로 관리할 수 있습니다.</p><p class="muted"><b>집계 기준 공개 요청</b> · 실시간 주차 합계(북2·동2·남2문)가 정원 2,200대보다 많게 집계되는 날이 있습니다. 2026-11-29에는 14:45에 2,220대로 정원을 넘었고 16:50에 3,212대까지 집계됐습니다. 합계에 포함되는 주차장과 주차장별 정원, 집계 방식(승하차·임시 주차 포함 여부)을 공개해 주시면 남은 자리를 정확하게 안내할 수 있습니다.</p></div>`;
}

// ---------- 예보 검증: 실측(10분마다 자동 기록)과 예보 비교 ----------
// 실측은 GitHub Actions가 기관 실시간 주차현황을 10분마다 받아 data 브랜치 log/에 쌓는다.
// 예보는 실측을 보지 않은 순수 예보(공연 일정·날씨·2025년 기록)로 계산해 공정하게 비교한다.
const LOG_BASE = 'https://raw.githubusercontent.com/kooks0627-ui/olpark-yebo/data/log/';
let VLOG = {};
async function loadVerify() {
  try {
    const idx = await (await fetch(LOG_BASE + 'index.json', { cache: 'no-store' })).json();
    const days = idx.slice(-14);
    const got = await Promise.all(days.map((d) => fetch(LOG_BASE + d + '.json', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).catch(() => null)));
    got.forEach((g) => { if (g && g.points && g.points.length) VLOG[g.date] = g; });
  } catch {}
}
function verifyDay(date) {
  const L = VLOG[date]; if (!L) return null;
  const pts = L.points.filter((p) => { const h = +p.t.slice(0, 2); return h >= 6 && h <= 22; });
  if (!pts.length) return null;
  const { occ } = predictDay(date, true);
  const base = MODEL.base[dayType(date)];
  const at = (arr, t) => { const m = toMin(t), h = Math.floor(m / 60), f = (m % 60) / 60; return arr[h] + (arr[Math.min(h + 1, 23)] - arr[h]) * f; };
  const rows = pts.map((p) => ({ t: p.t, n: p.n, f: at(occ, p.t), b: at(base, p.t) }));
  const mae = (k) => Math.round(rows.reduce((s, r) => s + Math.abs(r[k] - r.n), 0) / rows.length);
  return { rows, n: rows.length, mae: mae('f'), maeBase: mae('b'), cap: L.capacity || 2200, occ, base };
}
function verifyChart(v) {
  const W = 760, H = 230, pl = 46, pb = 26, pt = 10, h0 = 6, h1 = 23;
  const ymax = Math.max(v.cap, ...v.rows.map((r) => r.n), ...v.occ.slice(h0, h1)) * 1.05;
  const X = (m) => pl + ((m - h0 * 60) / ((h1 - h0) * 60)) * (W - pl - 10), Y = (y) => pt + (1 - y / ymax) * (H - pt - pb);
  let g = `<svg viewBox="0 0 ${W} ${H}" class="svgc" role="img">`;
  for (let h = h0; h <= h1; h += 2) g += `<text x="${X(h * 60)}" y="${H - 8}" font-size="11" text-anchor="middle" fill="#5d6878">${h}시</text>`;
  g += `<line x1="${pl}" x2="${W - 10}" y1="${Y(v.cap * 0.9)}" y2="${Y(v.cap * 0.9)}" stroke="#c0392b" stroke-dasharray="4 3"/><text x="${pl + 4}" y="${Y(v.cap * 0.9) - 4}" font-size="11" fill="#c0392b">만차 기준(90%)</text>`;
  const line = (arr, color, w, dash) => `<polyline fill="none" stroke="${color}" stroke-width="${w}" ${dash ? 'stroke-dasharray="5 4"' : ''} points="${arr.slice(h0, h1 + 1).map((y, i) => `${X((h0 + i) * 60)},${Y(y)}`).join(' ')}"/>`;
  g += line(v.base, '#9aa5b4', 2, true) + line(v.occ, '#9a6700', 2.5);
  g += v.rows.map((r) => `<circle cx="${X(toMin(r.t))}" cy="${Y(r.n)}" r="3" fill="#ec7f2c"/>`).join('');
  return g + '</svg><div class="legend"><span class="lv" style="background:#9a6700"></span>올팍 안전 365 <span class="lv" style="background:#9aa5b4"></span>평소 평균(공연·날씨 미반영) <span class="lv" style="background:#ec7f2c"></span>실측(10분마다)</div>';
}
function renderVerify() {
  const box = $('#verify'); if (!box) return;
  const days = Object.keys(VLOG).sort().reverse();
  if (!days.length) { box.innerHTML = '<div class="card"><h3>예보 검증 (실측과 비교)</h3><p class="muted">실측 기록을 모으고 있습니다. 기관 실시간 주차현황을 10분마다 자동으로 기록합니다.</p></div>'; return; }
  const sel = box.dataset.day && VLOG[box.dataset.day] ? box.dataset.day : days[0];
  const v = verifyDay(sel);
  const opts = days.map((d) => `<option ${d === sel ? 'selected' : ''}>${d}</option>`).join('');
  let h = `<div class="card"><h3>예보 검증 (실측과 비교)</h3><div class="row"><label class="lbl" for="vDay">날짜</label><select id="vDay">${opts}</select></div>`;
  if (v) {
    const better = v.maeBase > 0 ? Math.round((1 - v.mae / v.maeBase) * 100) : 0;
    const evs = eventsOn(sel);
    h += `<p>${sel}${evs.length ? ` (공연 ${evs.length}건)` : ' (공연 없음)'} · 실측 ${v.n}회(06~22시)</p>
      <div class="vgrid"><div><div class="muted">올팍 안전 365 평균 오차</div><div class="big">±${(v.mae / v.cap * 100).toFixed(1)}%p</div><small>이용률 기준</small></div>
      <div><div class="muted">평소 평균만 쓴 경우</div><div class="big">±${(v.maeBase / v.cap * 100).toFixed(1)}%p</div><small>${better > 0 ? `예보가 ${better}% 더 정확` : better < 0 ? `이날은 평소 평균이 ${-better}% 더 가까움` : '같음'}</small></div></div>
      ${verifyChart(v)}
      <p class="muted">예보는 실측을 보지 않고 공연 일정·날씨·2025년 입출차 기록만으로 계산한 값입니다. 예보(공원 전체 입출차 기준)와 실측(동2·남2·북2문 합계)은 범위가 달라, 각각의 기준 2,200대에 대한 이용률로 비교합니다. 실측은 GitHub에 날짜별로 공개 기록됩니다.</p>`;
  }
  box.innerHTML = h + '</div>';
  $('#vDay').addEventListener('change', (e) => { box.dataset.day = e.target.value; renderVerify(); });
}

// ---------- 시작 ----------
async function init() {
  [MODEL, EVENTS, PL] = await Promise.all([fetch('model.json').then((r) => r.json()), fetch('events.json').then((r) => r.json()), fetch('places.json').then((r) => r.json())]);
  [LIVE, PEOPLE] = await Promise.all([getJ('/api/live'), getJ('/api/people')]);
  pkSample();
  if (window.renderIntl) window.renderIntl();
  // 화면을 열어 두면 2분마다 실시간 주차대수를 다시 받아 빈자리·만차 예상을 고친다
  setInterval(() => { if (!document.hidden) refreshLive(); }, 60 * 1000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshLive(); });
  document.querySelectorAll('.tab').forEach((b) => b.addEventListener('click', () => {
    document.querySelectorAll('.tab').forEach((x) => x.classList.toggle('on', x === b));
    document.querySelectorAll('.panel').forEach((p) => p.classList.toggle('on', p.id === b.dataset.tab));
    document.body.classList.toggle('wide', b.dataset.tab === 'admin'); window.scrollTo(0, 0);
  }));
  const opts = PLACES.venues.map((v) => `<option>${v.id}</option>`).join('');
  $('#eVenue').innerHTML = opts;
  const t = todayStr();
  const next = EVENTS.find((e) => e.date >= t);
  $('#fdate').value = t;
  $('#fdate').addEventListener('change', renderForecast);
  renderForecast();
  $('#chatForm').addEventListener('submit', (e) => { e.preventDefault(); const q = $('#chatIn').value.trim(); if (q) { $('#chatIn').value = ''; ask(q); } });
  document.querySelectorAll('.chip').forEach((c) => c.addEventListener('click', () => ask(c.textContent)));
  $('#aFrom').value = t;
  const d = new Date(); d.setDate(d.getDate() + 45);
  $('#aTo').value = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  $('#btnReport').addEventListener('click', renderAdmin);
  $('#btnPrint').addEventListener('click', () => { renderAdmin(); window.print(); });
  $('#btnAddEvent').addEventListener('click', () => {
    const e = { date: $('#eDate').value, start: $('#eStart').value, venue: $('#eVenue').value, title: $('#eTitle').value || '공연', audience: Number($('#eAud').value) || 0 };
    if (!e.date || !e.start) { alertMsg('날짜와 시작 시각을 넣어 주세요.'); return; }
    const local = JSON.parse(localStorage.getItem('olpark_events') || '[]'); local.push(e);
    localStorage.setItem('olpark_events', JSON.stringify(local)); $('#eTitle').value = ''; renderAdmin(); renderForecast(); renderGuide();
  });
  renderAdmin();
  renderTopDays();
  initGuide();
  renderAnalysis();
  renderLotStats();
  loadVerify().then(() => { renderVerify(); renderForecast(); });
  loadForecast().then(() => { renderForecast(); renderGuide(); renderAdmin(); });
}
init();
