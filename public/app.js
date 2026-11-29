// 올팍 예보 — 화면 동작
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
    { id: '티켓링크 라이브 아레나', lat: 37.5174, lng: 127.1262, seats: 6000 },
    { id: '올림픽홀', lat: 37.5147, lng: 127.1275, seats: 3000 },
    { id: '우리금융아트홀', lat: 37.5167, lng: 127.1250, seats: 1180 },
    { id: 'K-아트홀', lat: 37.5134, lng: 127.1268, seats: 300 },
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

// ---------- 거리 ----------
function distM(a, b) {
  const R = 6371000, toR = Math.PI / 180;
  const dLat = (b.lat - a.lat) * toR, dLng = (b.lng - a.lng) * toR;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * toR) * Math.cos(b.lat * toR) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}
const walkMin = (m) => Math.max(1, Math.round((m * 1.3) / 75)); // 실제 길은 직선보다 약 1.3배, 분당 75m

// ---------- 예측 ----------
function eventsOn(date) {
  const local = JSON.parse(localStorage.getItem('olpark_events') || '[]');
  return [...EVENTS, ...local].filter((e) => e.date === date);
}
function dayType(date) {
  const d = new Date(date + 'T00:00:00').getDay();
  return d === 0 || d === 6 || (MODEL.holidays || []).includes(date) ? 'we' : 'wd';
}
function predictDay(date) {
  const dt = dayType(date);
  const evs = eventsOn(date);
  const occ = MODEL.base[dt].slice();
  for (const e of evs) {
    const sh = parseInt(e.start, 10);
    MODEL.eff.forEach((v, i) => {
      const h = sh + (i - MODEL.effOffset);
      if (h >= 0 && h < 24) occ[h] += (v * e.audience) / 1000;
    });
  }
  return { occ, ratio: occ.map((o) => o / MODEL.cap), evs };
}
function exitWait(audience) {
  // 공연 뒤 한꺼번에 빠져나가는 차량 수 / 출구 처리량
  const cars = (MODEL.carsPer1000 * audience) / 1000;
  const clearMin = (cars / MODEL.exitRate10) * 10;
  return { cars: Math.round(cars), clearMin: Math.round(clearMin), avgWait: Math.round(clearMin / 2) };
}

// ---------- 1. 예보 ----------
function renderForecast() {
  const date = $('#fdate').value;
  const { occ, ratio, evs } = predictDay(date);
  $('#fEvents').innerHTML = evs.length
    ? '<h3>이날 공연</h3>' + evs.map((e) => `<div class="ev-item"><span><b>${e.start}</b> ${e.venue} · ${e.title}</span><span>관람객 약 ${Number(e.audience).toLocaleString()}명</span></div>`).join('')
    : '<h3>이날 공연</h3><p class="muted">등록된 대형 공연이 없습니다.</p>';
  const peakH = ratio.indexOf(Math.max(...ratio));
  const lv = levelOf(ratio[peakH]);
  const fullH = ratio.findIndex((r) => r >= 0.9);
  let html = `<div class="muted">가장 붐비는 시간</div><div class="big">${peakH}시 · <span class="badge b${lv.cls}">${lv.name}</span></div>`;
  if (fullH >= 0) html += `<p><b>${fullH}시 무렵 주차장이 거의 찰 것으로 예상됩니다.</b> 차를 가져오신다면 ${Math.max(fullH - 1, 0)}시 전에 도착하거나 지하철(5·8·9호선)을 이용하세요.</p>`;
  else if (lv.cls >= 3) html += '<p>주차장이 붐빕니다. 가능하면 지하철을 이용하세요.</p>';
  else html += '<p>주차에 큰 어려움은 없을 것으로 보입니다.</p>';
  for (const e of evs) {
    const w = exitWait(e.audience);
    if (w.clearMin >= 15) html += `<p>${e.title} 끝난 뒤 차량 약 ${w.cars.toLocaleString()}대가 한꺼번에 나가 <b>출차에 평균 ${w.avgWait}분, 길게는 ${w.clearMin}분</b> 걸릴 수 있습니다.</p>`;
  }
  $('#fSummary').innerHTML = html;
  const evHours = new Set(evs.map((e) => parseInt(e.start, 10)));
  $('#fChart').innerHTML = ratio.map((r, h) => {
    const l = levelOf(r);
    return `<div class="bar ${evHours.has(h) ? 'ev' : ''}" title="${h}시 ${Math.round(Math.min(r, 1.2) * 100)}%"><i style="height:${Math.min(r, 1.05) * 95}%;background:var(--l${l.cls})"></i>${h % 3 === 0 ? `<span>${h}</span>` : ''}</div>`;
  }).join('');
}

// ---------- 2. 내 위치 ----------
let lastPos = null;
function renderHere() {
  if (!lastPos) return;
  const easy = $('#easyMode').checked;
  const dest = PLACES.venues.find((v) => v.id === $('#dest').value) || PLACES.venues[0];
  const date = todayStr();
  const { ratio } = predictDay(date);
  const h = new Date().getHours();
  const lv = levelOf(ratio[h]);
  const gates = PLACES.gates.map((g) => ({ ...g, d: distM(lastPos, g), dv: distM(g, dest) }))
    .sort((a, b) => (easy ? a.dv - b.dv : a.d - b.d));
  const st = PLACES.stations.map((s) => ({ ...s, d: distM(lastPos, s) })).sort((a, b) => a.d - b.d);
  const inPark = distM(lastPos, { lat: 37.5185, lng: 127.1220 }) < 1500;
  let html = '';
  if (!inPark) html += '<div class="card"><p>지금 위치가 올림픽공원에서 1.5km 넘게 떨어져 있습니다. 아래 안내는 공원에 왔을 때 기준으로 보세요.</p></div>';
  html += `<div class="card"><h3>${easy ? '목적지에 가장 가까운 출입문' : '가장 가까운 출입문'}</h3>` +
    gates.slice(0, 3).map((g, i) => `<div class="opt ${i === 0 ? 'best' : ''}"><b>${g.id}</b> · 지금 위치에서 걸어서 약 ${walkMin(g.d)}분 · ${dest.id}까지 약 ${walkMin(g.dv)}분</div>`).join('') +
    `<p class="muted">지금 주차장 예보: <span class="badge b${lv.cls}">${lv.name}</span></p>` +
    (easy ? '<p class="muted">이동 약자 모드는 목적지와 가까운 출입문을 먼저 보여 줍니다. 계단·경사로 정보가 개방되면 더 정확하게 안내할 수 있습니다.</p>' : '') + '</div>';
  html += '<div class="card"><h3>가까운 지하철역</h3>' + st.map((s) => `<div class="ev-item"><span><b>${s.id}</b> ${s.lines}</span><span>걸어서 약 ${walkMin(s.d)}분</span></div>`).join('') + '</div>';
  $('#hereOut').innerHTML = html;
}
function locate() {
  if (!navigator.geolocation) { $('#hereOut').innerHTML = '<div class="card">이 브라우저에서는 위치 기능을 쓸 수 없습니다.</div>'; return; }
  $('#hereOut').innerHTML = '<div class="card">위치를 확인하고 있습니다…</div>';
  navigator.geolocation.getCurrentPosition(
    (p) => { lastPos = { lat: p.coords.latitude, lng: p.coords.longitude }; renderHere(); },
    () => { $('#hereOut').innerHTML = '<div class="card">위치 권한이 허용되지 않았습니다. 브라우저 설정에서 위치 권한을 허용해 주세요.</div>'; },
    { enableHighAccuracy: true, timeout: 10000 }
  );
}

// ---------- 3. 귀가 ----------
function renderHome() {
  const v = PLACES.venues.find((x) => x.id === $('#hVenue').value);
  const aud = Number($('#hAud').value) || 0;
  const subwayPeople = aud * MODEL.subwayShare;
  // 각 역까지 걷는 시간 + 대기 시간을 계산해 사람을 나눈다(대기는 남은 사람 수 / 역 처리량)
  const st = PLACES.stations.map((s) => ({ ...s, walk: walkMin(distM(v, s)) }));
  const naive = st.map((s, i) => (i === 0 ? subwayPeople * 0.85 : subwayPeople * 0.075));
  const waitOf = (people, s) => Math.round(people / s.cap / 2);
  // 균형 배분: 총 소요 시간이 비슷해지도록 반복 조정
  let share = st.map(() => subwayPeople / st.length);
  for (let k = 0; k < 200; k++) {
    const t = st.map((s, i) => s.walk + waitOf(share[i], s));
    const hi = t.indexOf(Math.max(...t)), lo = t.indexOf(Math.min(...t));
    const move = Math.min(share[hi], subwayPeople * 0.01);
    share[hi] -= move; share[lo] += move;
  }
  const end = $('#hEnd').value;
  let html = `<div class="card summary"><div class="muted">${v.id} · ${end} 종료 · 지하철 이용 약 ${Math.round(subwayPeople).toLocaleString()}명 예상</div>`;
  html += `<div class="big">모두 올림픽공원역으로 가면 대기 약 ${waitOf(naive[0], st[0])}분</div><p>아래처럼 나눠 가면 대기가 줄어듭니다.</p></div>`;
  html += '<div class="card"><h3>추천 귀가 경로</h3>' + st.map((s, i) => {
    const total = s.walk + waitOf(share[i], s);
    return { s, i, total };
  }).sort((a, b) => a.total - b.total).map(({ s, i, total }, k) => `<div class="opt ${k === 0 ? 'best' : ''}"><b>${s.id}</b> (${s.lines}) · 걸어서 ${s.walk}분 + 대기 약 ${waitOf(share[i], s)}분 = <b>약 ${total}분</b><div class="muted">권장 인원 약 ${Math.round(share[i]).toLocaleString()}명</div></div>`).join('') + '</div>';
  const w = exitWait(aud);
  html += `<div class="card"><h3>차를 가져온 경우</h3><p>공연 뒤 차량 약 ${w.cars.toLocaleString()}대가 나갑니다. 출차에 평균 ${w.avgWait}분, 길게는 ${w.clearMin}분 걸릴 수 있습니다. 공연이 끝나고 30분쯤 쉬었다가 나가면 대기가 크게 줄어듭니다.</p></div>`;
  html += '<p class="note">대기 시간은 역별 처리 인원(추정)과 공연 관람객 수로 계산한 예상값입니다.</p>';
  $('#homeOut').innerHTML = html;
}

// ---------- 4. 물어보기 ----------
function contextText() {
  const t = todayStr();
  const upcoming = [...EVENTS, ...JSON.parse(localStorage.getItem('olpark_events') || '[]')].filter((e) => e.date >= t).slice(0, 12);
  const lines = upcoming.map((e) => {
    const { ratio } = predictDay(e.date);
    const peakH = ratio.indexOf(Math.max(...ratio));
    const fullH = ratio.findIndex((r) => r >= 0.9);
    const w = exitWait(e.audience);
    return `${e.date} ${e.start} ${e.venue} ${e.title} 관람객약${e.audience}명 | 주차 최대혼잡 ${peakH}시(${levelOf(ratio[peakH]).name})${fullH >= 0 ? `, ${fullH}시 무렵 만차 위험` : ''} | 출차 평균${w.avgWait}분 최대${w.clearMin}분`;
  });
  return `오늘: ${t}\n다가오는 공연과 예보:\n${lines.join('\n') || '등록된 공연 없음'}\n지하철: 올림픽공원역(5·9호선), 한성백제역(9호선), 몽촌토성역(8호선)\n주차요금: 소형 10분당 600원(일 최대 20,000원), 10분 이내 출차 무료\n공원 출입: 도보 05:00~22:00, 차량 06:00~22:00`;
}
async function ask(q) {
  const log = $('#chatLog');
  log.insertAdjacentHTML('beforeend', `<div class="msg me"></div>`);
  log.lastElementChild.textContent = q;
  log.insertAdjacentHTML('beforeend', `<div class="msg bot">답을 찾고 있습니다…</div>`);
  const out = log.lastElementChild;
  log.scrollTop = log.scrollHeight;
  try {
    const r = await fetch('/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ q, context: contextText() }) });
    if (!r.ok) throw new Error();
    const j = await r.json();
    out.textContent = j.answer;
  } catch {
    out.textContent = localAnswer(q);
  }
  log.scrollTop = log.scrollHeight;
}
function localAnswer(q) {
  const t = todayStr();
  const up = [...EVENTS].filter((e) => e.date >= t);
  if (/공연|일정|주말/.test(q)) return up.length ? '다가오는 공연입니다.\n' + up.slice(0, 5).map((e) => `· ${e.date} ${e.start} ${e.venue} ${e.title}`).join('\n') : '등록된 공연이 없습니다.';
  if (/역|귀가|지하철/.test(q)) return "공연이 끝나면 올림픽공원역이 가장 붐빕니다. 한성백제역(9호선)이나 몽촌토성역(8호선)까지 20분 정도 걸으면 대기 없이 탈 수 있습니다. '귀가 안내' 탭에서 자세히 볼 수 있습니다.";
  if (/주차|차/.test(q)) return "대형 공연 날은 공연 시작 2~3시간 전부터 주차장이 빠르게 찹니다. '예보' 탭에서 날짜를 고르면 시간대별 혼잡을 볼 수 있습니다.";
  return "예보·내 위치·귀가 안내 탭에서 자세한 정보를 볼 수 있습니다.";
}

// ---------- 5. 기관용 ----------
function renderAdmin() {
  const from = $('#aFrom').value, to = $('#aTo').value;
  const all = [...EVENTS, ...JSON.parse(localStorage.getItem('olpark_events') || '[]')].filter((e) => e.date >= from && e.date <= to).sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start));
  const days = [...new Set(all.map((e) => e.date))];
  const rows = days.map((d) => {
    const { ratio, evs } = predictDay(d);
    const peak = Math.max(...ratio), peakH = ratio.indexOf(peak);
    const aud = evs.reduce((s, e) => s + Number(e.audience), 0);
    const w = exitWait(aud);
    const lv = levelOf(peak);
    const acts = [];
    if (lv.cls >= 4) acts.push('임시 주차 안내·만차 사전 공지', `${Math.max(peakH - 3, 0)}시부터 주차 안내 인력 배치`);
    else if (lv.cls >= 3) acts.push(`${Math.max(peakH - 2, 0)}시부터 주차 안내 인력 배치`);
    if (w.clearMin >= 30) acts.push('공연 종료 후 출구 개방 확대·분산 출차 안내');
    if (aud >= 10000) acts.push('귀가 분산 안내(한성백제역·몽촌토성역) 문자·현장 안내');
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

// ---------- 시작 ----------
async function init() {
  [MODEL, EVENTS] = await Promise.all([fetch('model.json').then((r) => r.json()), fetch('events.json').then((r) => r.json())]);
  document.querySelectorAll('.tab').forEach((b) => b.addEventListener('click', () => {
    document.querySelectorAll('.tab').forEach((x) => x.classList.toggle('on', x === b));
    document.querySelectorAll('.panel').forEach((p) => p.classList.toggle('on', p.id === b.dataset.tab));
  }));
  const opts = PLACES.venues.map((v) => `<option>${v.id}</option>`).join('');
  $('#dest').innerHTML = opts; $('#hVenue').innerHTML = opts; $('#eVenue').innerHTML = opts;
  const t = todayStr();
  const next = EVENTS.find((e) => e.date >= t);
  $('#fdate').value = next ? next.date : t;
  $('#fdate').addEventListener('change', renderForecast);
  renderForecast();
  $('#btnLoc').addEventListener('click', locate);
  $('#easyMode').addEventListener('change', renderHere);
  $('#dest').addEventListener('change', renderHere);
  $('#btnHome').addEventListener('click', renderHome);
  if (next) { const sh = parseInt(next.start, 10); $('#hEnd').value = `${pad((sh + 2) % 24)}:30`; $('#hAud').value = next.audience; }
  $('#chatForm').addEventListener('submit', (e) => { e.preventDefault(); const q = $('#chatIn').value.trim(); if (q) { $('#chatIn').value = ''; ask(q); } });
  document.querySelectorAll('.chip').forEach((c) => c.addEventListener('click', () => ask(c.textContent)));
  $('#aFrom').value = t;
  const d = new Date(); d.setDate(d.getDate() + 45);
  $('#aTo').value = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  $('#btnReport').addEventListener('click', renderAdmin);
  $('#btnPrint').addEventListener('click', () => { renderAdmin(); window.print(); });
  $('#btnAddEvent').addEventListener('click', () => {
    const e = { date: $('#eDate').value, start: $('#eStart').value, venue: $('#eVenue').value, title: $('#eTitle').value || '공연', audience: Number($('#eAud').value) || 0 };
    if (!e.date) return;
    const local = JSON.parse(localStorage.getItem('olpark_events') || '[]'); local.push(e);
    localStorage.setItem('olpark_events', JSON.stringify(local)); renderAdmin(); renderForecast();
  });
  renderAdmin();
  renderTopDays();
}
init();
