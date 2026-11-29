// 올팍 안전 365 — 공연장 현황판 (운영판 안)
// 공원 안 모든 공연장의 하루 일정·관객 수·수용 인원 대비 비율을 한 판에 보여 주고,
// 10분 단위로 공원 전체의 입장·퇴장 인원을 합쳐 '동시에 몰리는 시간'을 미리 찾는다.
// 일정을 옮겨 보거나(시작 시각 조정) 새 공연을 넣어 보면 바로 다시 계산한다(대관 단계 사전 검토).

const B0 = 8 * 60, B1 = 24 * 60, BW = 10, NB = (B1 - B0) / BW; // 08:00~24:00, 10분 칸
const EXIT10 = [0.55, 0.30, 0.15]; // 종료 후 10분 칸별 퇴장 비율(운영판 가정과 같음)
let IN10 = null; // 시작 기준 입장 분포 [{o, w}]

function inProfile() {
  if (IN10) return IN10;
  const f = MODEL && MODEL.flow;
  if (!f || !f.offsets) { IN10 = [{ o: -60, w: 0.25 }, { o: -50, w: 0.2 }, { o: -40, w: 0.2 }, { o: -30, w: 0.15 }, { o: -20, w: 0.1 }, { o: -10, w: 0.1 }]; return IN10; }
  // 2025년 공연일 입차 기록(관객 1천 명당, 시작 시각 기준 10분 단위)에서 평소 수준을 뺀 모양을 입장 분포로 쓴다
  const pts = f.offsets.map((o, i) => ({ o, v: f.inPer1000[i] })).filter((p) => p.o >= -180 && p.o <= 30);
  const base = Math.min(...pts.map((p) => p.v));
  const tot = pts.reduce((a, p) => a + Math.max(0, p.v - base), 0) || 1;
  IN10 = pts.map((p) => ({ o: p.o, w: Math.max(0, p.v - base) / tot }));
  return IN10;
}
function limit10() {
  const cap = STATIONS.reduce((a, s) => a + s.cap, 0); // 세 역이 1분에 들여보내는 인원(추정)
  return Math.round((cap * BW) / ((MODEL && MODEL.subwayShare) || 0.686));
}
const bi = (m) => Math.floor((m - B0) / BW);
function flows(evs) {
  const inF = new Array(NB).fill(0), outF = new Array(NB).fill(0), who = Array.from({ length: NB }, () => new Set());
  for (const e of evs) {
    if (!e.aud) continue;
    for (const p of inProfile()) { const b = bi(e.st + p.o); if (b >= 0 && b < NB) { inF[b] += e.aud * p.w; if (p.w > 0.03) who[b].add(e.v.id); } }
    EXIT10.forEach((w, k) => { const b = bi(e.end) + k; if (b >= 0 && b < NB) { outF[b] += e.aud * w; who[b].add(e.v.id); } });
  }
  return { inF, outF, who };
}
// 퇴장이 몰리는 칸에 입장까지 겹치면 같은 길·같은 역을 반대로 오가므로 둘을 더해 본다
function peakOf(F) { let m = 0, at = 0; F.outF.forEach((o, i) => { const v = o + F.inF[i] * 0.5; if (v > m) { m = v; at = i; } }); return { m, at: B0 + at * BW }; }

function occ(e) {
  if (e.v.seats) return { r: e.aud / e.v.seats, txt: `${Math.round((e.aud / e.v.seats) * 100)}%` };
  if (e.v.area) return { r: null, txt: `1㎡당 ${(e.aud / e.v.area).toFixed(2)}명` };
  return { r: null, txt: '수용 인원 입력 필요', none: true };
}
function occLv(e) {
  const o = occ(e);
  if (o.none) return 1;
  if (o.r == null) { const d = e.aud / e.v.area; return d >= 3 ? 3 : d >= 2 ? 2 : 1; } // 행안부 밀집 단계(2·3~4·5명/㎡)를 보수적으로
  return o.r >= 0.9 ? 3 : o.r >= 0.7 ? 2 : 1;
}

function renderBoard(date) {
  const el = $('#opsBoard'); if (!el) return;
  const evs = eventsOn(date);
  const F = flows(evs), L = limit10(), pk = peakOf(F);
  const isToday = date === todayStr(), n = nowMin();
  // 1) 건물별 현황
  const rows = VENUES.map((v) => {
    const list = evs.filter((e) => e.v.id === v.id);
    const capIn = v.sport ? `<small>관람석 <input class="cap" type="number" min="0" step="100" value="${v.capUser ? v.seats : ''}" placeholder="입력" data-v="${v.id}" aria-label="${v.id} 관람석 수">석</small>` : '';
    const name = `<b>${v.id}</b><small>${v.sport && v.capUser ? `관람석 ${fmt(v.seats)}석(기관 입력)` : v.note}</small>${capIn}`;
    if (!list.length) return `<tr class="off"><td>${name}</td><td colspan="4" class="muted">공연·경기 없음</td></tr>`;
    return list.map((e, i) => {
      const o = occ(e), lv = occLv(e), live = isToday && n >= e.st && n < e.end ? '<span class="now-tag">공연 중</span>' : isToday && n >= e.end ? '<span class="end-tag">종료</span>' : '';
      return `<tr>${i === 0 ? `<td rowspan="${list.length}">${name}</td>` : ''}
        <td><b>${hm(e.st)}~${hm(e.end)}</b>${live}<small>${e.title}${e.shift ? ` · <b class="hot">시작 ${e.shift > 0 ? '+' : ''}${e.shift}분 조정안</b>` : ''}${e.endOfficial ? '' : ' · 종료 시각 추정(150분)'}${e.plan ? ' · <b class="hot">검토용 가상 공연</b>' : ''}</small></td>
        <td><input class="aud" type="number" min="0" step="100" value="${e.aud}" data-k="${e.key}" aria-label="관객 수"><small>${e.audFixed ? '직접 입력' : e.src ? '좌석의 90% 가정' : '예상'}</small></td>
        <td><span class="badge b${STAGE[lv].cls}">${o.txt}</span></td>
        <td><select class="shift" data-k="${e.key}" aria-label="시작 시각 조정">${[-60, -30, -20, -10, 0, 10, 20, 30, 60, 90].map((s) => `<option value="${s}" ${s === e.shift ? 'selected' : ''}>${s === 0 ? '그대로' : `${s > 0 ? '+' : ''}${s}분`}</option>`).join('')}</select></td></tr>`;
    }).join('');
  }).join('');

  // 2) 공원 전체 시간표(간트) + 입장·퇴장 흐름
  const W = 900, LW = 120, X = (m) => LW + ((m - B0) / (B1 - B0)) * (W - LW - 10);
  const used = VENUES.filter((v) => evs.some((e) => e.v.id === v.id));
  const RH = 22, GH = used.length * RH + 6, CH = 150, H = GH + CH + 30;
  const maxF = Math.max(L * 1.2, ...F.outF.map((o, i) => o + F.inF[i]));
  const Y = (v) => GH + CH - (v / maxF) * CH;
  let svg = `<svg viewBox="0 0 ${W} ${H}" class="gantt" role="img" aria-label="공연장별 일정과 공원 전체 입장·퇴장 인원">`;
  for (let h = 8; h <= 24; h += 2) svg += `<line x1="${X(h * 60)}" x2="${X(h * 60)}" y1="0" y2="${GH + CH}" class="grid"/><text x="${X(h * 60)}" y="${H - 8}" class="lab" text-anchor="middle">${pad(h)}:00</text>`;
  used.forEach((v, r) => {
    const y = r * RH + 4;
    svg += `<text x="4" y="${y + 15}" class="lab b">${v.id}</text>`;
    evs.filter((e) => e.v.id === v.id).forEach((e) => {
      const lv = occLv(e);
      svg += `<rect x="${X(e.st)}" y="${y}" width="${Math.max(3, X(e.end) - X(e.st))}" height="${RH - 6}" class="bar l${lv}${e.plan ? ' plan' : ''}"><title>${e.title} ${hm(e.st)}~${hm(e.end)} · ${fmt(e.aud)}명</title></rect><text x="${X(e.st) + 4}" y="${y + 12}" class="lab w">${fmt(e.aud)}</text>`;
    });
  });
  // 위험 칸 배경
  F.outF.forEach((o, i) => { const v = o + F.inF[i] * 0.5, r = v / L; if (r >= 0.7) svg += `<rect x="${X(B0 + i * BW)}" y="${GH}" width="${X(B0 + BW) - X(B0)}" height="${CH}" class="${r >= 1 ? 'hz3' : 'hz2'}"/>`; });
  const line = (A, cls) => `<path d="${A.map((v, i) => `${i ? 'L' : 'M'}${X(B0 + i * BW + BW / 2).toFixed(1)},${Y(v).toFixed(1)}`).join('')}" class="${cls}"/>`;
  svg += line(F.inF, 'fin') + line(F.outF, 'fout');
  svg += `<line x1="${LW}" x2="${W - 10}" y1="${Y(L)}" y2="${Y(L)}" class="lim"/><text x="${W - 12}" y="${Y(L) - 4}" class="lab" text-anchor="end">처리 한계(추정) 10분에 ${fmt(L)}명</text>`;
  if (isToday && n >= B0 && n <= B1) svg += `<line x1="${X(n)}" x2="${X(n)}" y1="0" y2="${GH + CH}" class="nowl"/>`;
  svg += `<text x="4" y="${GH + 14}" class="lab"><tspan class="cin">━ 입장</tspan></text><text x="4" y="${GH + 30}" class="lab"><tspan class="cout">━ 퇴장</tspan></text></svg>`;

  // 3) 겹침 경보(퇴장 + 입장의 반이 한계의 70% 이상인 시간대)
  const warns = [];
  let cur = null;
  F.outF.forEach((o, i) => {
    const v = o + F.inF[i] * 0.5, r = v / L;
    if (r >= 0.7) {
      if (!cur) { cur = { a: B0 + i * BW, b: B0 + (i + 1) * BW, m: v, inM: F.inF[i], outM: o, who: new Set(F.who[i]) }; warns.push(cur); }
      else { cur.b = B0 + (i + 1) * BW; if (v > cur.m) { cur.m = v; cur.inM = F.inF[i]; cur.outM = o; } F.who[i].forEach((w) => cur.who.add(w)); }
    } else cur = null;
  });
  const ctl = (w) => {
    const r = w.m / L, a = [];
    if (w.inM > L * 0.2 && w.outM > L * 0.2) a.push('들어오는 관객과 나가는 관객의 동선을 나눕니다(입장 동선·퇴장 동선 분리, 일방통행).');
    a.push(r >= 1 ? '공연장별로 퇴장 시각을 10~20분씩 나눠 내보내고, 역 출입구를 들어가는 곳·나가는 곳으로 나눕니다. 역에 교차 정차·무정차 통과를 미리 요청합니다.' : '퇴장 안내 방송을 나눠 내보내고, 붐비는 역 대신 다른 역을 안내합니다.');
    if (w.who.size > 1) a.push(`${[...w.who].join('·')} 관객이 같은 시간에 움직입니다. 합류 지점에 요원을 둡니다.`);
    return a;
  };

  // 4) 자동 조정 제안: 큰 공연은 그대로 두고, 나머지 공연의 시작을 -30~+60분 옮겨 가장 붐비는 순간을 낮춘다
  const sugg = suggestShifts(date, evs);

  const sum = `<div class="board-sum"><div><b>${evs.length}</b><span>공연</span></div><div><b>${fmt(evs.reduce((a, e) => a + e.aud, 0))}</b><span>관객 합계</span></div><div><b>${hm(pk.at)}</b><span>가장 붐비는 10분</span></div><div class="${pk.m >= L ? 'bad' : pk.m >= L * 0.7 ? 'mid' : ''}"><b>${Math.round((pk.m / L) * 100)}%</b><span>처리 한계 대비</span></div></div>`;
  el.innerHTML = `<div class="card" data-pane="map"><h3>공원 지도 현황 <small>${date === todayStr() ? '오늘' : date} · 시각을 옮겨 보면 건물·역·출입문 상태가 바뀝니다</small></h3>${sum}
    <div class="map-ctl"><input type="range" id="mapT" min="${B0}" max="${B1 - BW}" step="${BW}" value="${mapT(date, pk)}" aria-label="지도 시각"><button class="btn small" data-mt="${pk.at}">가장 붐빌 때 ${hm(pk.at)}</button>${isToday ? `<button class="btn small" data-mt="${Math.floor(n / BW) * BW}">지금</button>` : ''}</div>
    <div class="map-kind"><button class="btn small ${MAP_KIND === 'real' ? 'on' : ''}" data-mk="real">실제 지도</button><button class="btn small ${MAP_KIND === 'svg' ? 'on' : ''}" data-mk="svg">안내도 그림</button></div>
    <div id="mapBox" class="mapbox">${MAP_KIND === 'real' && window.L ? '<div id="lmap"></div>' : mapSvg(date, evs, mapT(date, pk))}</div>
    </div><div class="card" data-pane="flow"><h3>겹침 경보·일정 조정 <small>건물별 공연 시간과 공원 전체 입장·퇴장 인원(10분 단위)</small></h3>${sum}
    <div class="gwrap">${svg}</div>
    ${warns.length ? `<h4>겹침 경보</h4>${warns.map((w) => `<div class="${w.m >= L ? 'warn' : 'note-y'}"><b>${hm(w.a)}~${hm(w.b)} · ${[...w.who].join(' + ')}</b> — 10분에 최대 퇴장 약 ${fmt(w.outM)}명${w.inM > 100 ? ` + 입장 약 ${fmt(w.inM)}명` : ''} (처리 한계의 ${Math.round((w.m / L) * 100)}%)<ul>${ctl(w).map((x) => `<li>${x}</li>`).join('')}</ul></div>`).join('')}` : '<div class="safe">이 날은 입장·퇴장이 처리 한계의 70%를 넘는 시간대가 없습니다.</div>'}
    ${sugg ? `<h4>일정 조정 제안 <small>(대관 단계에서 시작 시각을 정할 때)</small></h4><div class="sugg"><p>${sugg.items.map((x) => `<b>${x.e.v.id}</b> ${x.e.title.slice(0, 24)} — 시작 ${hm(x.e.st - x.e.shift)} → <b>${hm(x.e.st - x.e.shift + x.s)}</b> (${x.s > 0 ? '+' : ''}${x.s}분)`).join('<br>')}</p><p>가장 붐비는 10분: 약 ${fmt(sugg.before)}명 → <b>${fmt(sugg.after)}명</b> (처리 한계의 ${Math.round((sugg.before / L) * 100)}% → ${Math.round((sugg.after / L) * 100)}%)</p><button class="btn small" id="bApply">이 제안으로 표 바꿔 보기</button> <button class="btn small" id="bReset">조정 모두 되돌리기</button></div>` : (evs.some((e) => e.shift) ? '<button class="btn small" id="bReset">조정 모두 되돌리기</button>' : '')}
    </div><div class="card" data-pane="venues"><h3>건물별 일정 <small>공원 안 ${VENUES.length}곳 · 관객 수를 고치거나 시작 시각을 옮기면 겹침 경보가 바로 바뀝니다</small></h3>
    <table class="ops-t board"><thead><tr><th>건물·수용</th><th>공연</th><th>관객</th><th>수용 대비</th><th>시작 조정</th></tr></thead><tbody>${rows}</tbody></table>
    <small class="ops-note">수용 대비: 관객 수(예상)를 공식 수용 인원으로 나눈 값입니다. 90% 이상 위험, 70% 이상 주의로 표시합니다. 야외는 1㎡당 2명 이상 주의, 3명 이상 위험으로 보수적으로 봅니다(행정안전부 밀집 단계 2명·3~4명·5명). 처리 한계는 세 역이 1분에 들여보내는 인원(추정)을 지하철 이용 비율로 나눈 값입니다.</small>
    <h4>새 공연 검토 <small>대관 전에 넣어 보고 겹침을 확인</small></h4>
    <div class="plan-f"><select id="pV">${VENUES.map((v) => `<option>${v.id}</option>`).join('')}</select><input type="time" id="pS" value="19:00"><input type="number" id="pLen" value="150" min="30" step="10" aria-label="공연 길이(분)"><span>분</span><input type="number" id="pA" value="3000" min="0" step="100" aria-label="예상 관객"><span>명</span><button class="btn small primary" id="pAdd">넣어 보기</button><button class="btn small" id="pBest">좋은 시작 시각 찾기</button></div>
    <div id="pOut"></div>
    ${store.get('ops_plan', []).some((p) => p.date === date) ? '<button class="btn small" id="pClear">검토용 공연 지우기</button>' : ''}</div>`;

  el.querySelectorAll('input.cap').forEach((i) => i.addEventListener('change', () => { const c = store.get('ops_cap', {}); const n = Math.max(0, Number(i.value) || 0); const v = VENUES.find((x) => x.id === i.dataset.v); if (n) { c[v.id] = n; v.seats = n; v.capUser = true; } else { delete c[v.id]; delete v.seats; v.capUser = false; } store.set('ops_cap', c); renderAll(); }));
  const drawMap = (t) => { if (MAP_KIND === 'real' && window.L) realMap(date, evs, t); else $('#mapBox').innerHTML = mapSvg(date, evs, t); };
  drawMap(mapT(date, pk));
  const ts = $('#mapT'); if (ts) ts.addEventListener('input', () => { MAP_T = Number(ts.value); drawMap(MAP_T); });
  el.querySelectorAll('[data-mk]').forEach((b) => b.addEventListener('click', () => { MAP_KIND = b.dataset.mk; store.set('ops_mapkind', MAP_KIND); renderAll(); }));
  el.querySelectorAll('[data-mt]').forEach((b) => b.addEventListener('click', () => { MAP_T = Number(b.dataset.mt); renderAll(); }));
  el.querySelectorAll('input.aud').forEach((i) => i.addEventListener('change', () => { const m = store.get(`ops_aud_${date}`, {}); m[i.dataset.k] = Math.max(0, Number(i.value) || 0); store.set(`ops_aud_${date}`, m); renderAll(); }));
  el.querySelectorAll('select.shift').forEach((i) => i.addEventListener('change', () => { const m = store.get(`ops_shift_${date}`, {}); const v = Number(i.value); if (v) m[i.dataset.k] = v; else delete m[i.dataset.k]; store.set(`ops_shift_${date}`, m); renderAll(); }));
  const ap = $('#bApply'); if (ap) ap.addEventListener('click', () => { const m = store.get(`ops_shift_${date}`, {}); sugg.items.forEach((x) => { const v = x.e.shift + x.s; if (v) m[x.e.key] = v; else delete m[x.e.key]; }); store.set(`ops_shift_${date}`, m); renderAll(); });
  const rs = $('#bReset'); if (rs) rs.addEventListener('click', () => { store.set(`ops_shift_${date}`, {}); renderAll(); });
  const planEv = () => ({ date, start: $('#pS').value || '19:00', venue: $('#pV').value, title: '검토용 새 공연', audience: Math.max(0, Number($('#pA').value) || 0), plan: true, len: Math.max(30, Number($('#pLen').value) || 150) });
  $('#pAdd').addEventListener('click', () => { const p = planEv(); store.set('ops_plan', [...store.get('ops_plan', []), p]); renderAll(); });
  $('#pBest').addEventListener('click', () => {
    const p = planEv(), base = eventsOn(date), v = venueOf(p.venue), res = [];
    for (let s = 10 * 60; s <= 21 * 60; s += 30) {
      const e = { ...p, v, st: s, end: s + p.len, aud: p.audience, key: 'plan' };
      const busy = base.some((x) => x.v.id === v.id && s < x.end + 60 && x.st < s + p.len + 60); // 같은 건물은 앞뒤 60분 비워 둠
      if (busy) continue;
      // 새 공연이 사람을 움직이는 칸들 중 가장 붐비는 칸(다른 공연과 합친 값)으로 비교한다
      const F = flows([...base, e]), own = flows([e]);
      let m = 0; own.outF.forEach((o, i) => { if (o + own.inF[i] > 1) m = Math.max(m, F.outF[i] + F.inF[i] * 0.5); });
      res.push({ s, m });
    }
    res.sort((a, b) => a.m - b.m || Math.abs(a.s - 19 * 60) - Math.abs(b.s - 19 * 60));
    $('#pOut').innerHTML = res.length ? `<div class="sugg"><b>${v.id} · ${fmt(p.audience)}명 · ${p.len}분 공연을 넣을 때 덜 겹치는 시작 시각</b><ol>${res.slice(0, 3).map((r) => `<li><b>${hm(r.s)} 시작</b> (종료 ${hm(r.s + p.len)}) — 이 공연 입장·퇴장 시간대에 가장 붐빌 때 처리 한계의 ${Math.round((r.m / L) * 100)}%</li>`).join('')}</ol><small class="ops-note">같은 건물의 다른 공연과 앞뒤 60분은 비워 두고 찾았습니다.</small></div>` : '<p class="muted">이 건물에 넣을 수 있는 시간이 없습니다.</p>';
  });
  const pc = $('#pClear'); if (pc) pc.addEventListener('click', () => { store.set('ops_plan', store.get('ops_plan', []).filter((p) => p.date !== date)); renderAll(); });
}

function suggestShifts(date, evs) {
  const L = limit10(), base = peakOf(flows(evs)).m;
  if (base < L * 0.7 || evs.length < 2) return null;
  const big = evs.slice().sort((a, b) => b.aud - a.aud)[0];
  const cur = evs.map((e) => ({ ...e }));
  const items = [];
  for (const e of evs.slice().sort((a, b) => b.aud - a.aud)) {
    if (e === big || e.aud < 300) continue;
    const idx = evs.indexOf(e);
    let best = { s: 0, m: peakOf(flows(cur)).m };
    for (const s of [-30, -20, -10, 10, 20, 30, 40, 50, 60]) {
      const t = cur.map((x, i) => (i === idx ? { ...x, st: x.st + s, end: x.end + s } : x));
      const clash = t.some((x, i) => i !== idx && x.v.id === e.v.id && t[idx].st < x.end + 30 && x.st < t[idx].end + 30);
      if (clash) continue;
      const m = peakOf(flows(t)).m;
      if (m < best.m - L * 0.03 || (Math.abs(m - best.m) < L * 0.01 && Math.abs(s) < Math.abs(best.s) && m < best.m)) best = { s, m };
    }
    if (best.s) { cur[idx] = { ...cur[idx], st: cur[idx].st + best.s, end: cur[idx].end + best.s }; items.push({ e, s: best.s }); }
  }
  const after = peakOf(flows(cur)).m;
  return items.length && after < base ? { items, before: base, after } : null;
}

// ---------- 공원 지도 현황 ----------
// 위치는 올림픽공원 공식 공원 안내도(1100×774) 위 좌표. 안내도에 없는 곳(88잔디마당·K-아트홀)은 지도에 그리지 않는다.
const MAPXY = {
  venues: { 'KSPO DOME': [730, 300], '올림픽수영장': [635, 215], '티켓링크 라이브 아레나': [745, 440], '우리금융아트홀': [690, 495], '벨로드롬': [590, 545], '올림픽홀': [905, 548], '올림픽테니스경기장': [975, 470], '실내테니스장': [995, 595], '평화의광장': [165, 655] },
  stations: { 올림픽공원역: [1000, 345], 한성백제역: [283, 688], 몽촌토성역: [60, 700] },
  gates: { 북1문: [345, 22], 북2문: [590, 22], 동1문: [1070, 367], 동2문: [1070, 418], 남1문: [1015, 752], 남2문: [700, 752], 남3문: [463, 752], 남4문: [295, 752], 서1문: [25, 600], 서2문: [25, 483] },
};
let MAP_T = null;
function mapT(date, pk) {
  if (MAP_T != null && $('#opsDate').value === date) return MAP_T;
  if (date === todayStr()) { const n = nowMin(); if (n >= B0 && n < B1) return Math.floor(n / BW) * BW; }
  return pk.at;
}
function mapState(date, evs, t) {
  const b = bi(t), share = (MODEL && MODEL.subwayShare) || 0.686, rate10 = (MODEL && MODEL.exitRate10) || 207, cpk = ((MODEL && MODEL.carsPer1000) || 96.7) / 1000;
  // 건물 상태
  const vs = {};
  for (const e of evs) {
    let st = '';
    if (t >= e.st - 60 && t < e.st) st = '입장 중'; else if (t >= e.st && t < e.end) st = '공연 중'; else if (t >= e.end && t < e.end + 30) st = '퇴장 중';
    if (!st) continue;
    const F = flows([e]);
    const moving = Math.round((F.inF[b] || 0) + (F.outF[b] || 0));
    const cur = vs[e.v.id];
    if (!cur || moving > cur.moving) vs[e.v.id] = { st, moving, lv: occLv(e), e };
  }
  // 역: 지금 칸과 앞 칸(걸어가는 시간)에 나온 관객을 가장 가까운 역 85% 기준으로 나눔
  const stLoad = {};
  STATIONS.forEach((s) => (stLoad[s.id] = 0));
  for (const e of evs) {
    const F = flows([e]);
    const out = (F.outF[b] || 0) * 0.5 + (F.outF[b - 1] || 0) * 0.5;
    if (out < 1) continue;
    stationSplit(e.v, out * share, false).forEach((x) => (stLoad[x.s.id] += x.people));
  }
  // 출차 대기: 공연별 차량이 종료 후 나가려 하고, 출입문은 10분에 rate10대만 내보낸다
  let q = 0;
  for (let i = 0; i <= b; i++) { let arr = 0; for (const e of evs) { const k = i - bi(e.end); if (k >= 0 && k < EXIT10.length) arr += e.aud * cpk * EXIT10[k]; } q = Math.max(0, q + arr - rate10); }
  const go = (MODEL && MODEL.gateOut) || { 동2문: 35.5, 북2문: 29.2, 남2문: 19.5 }, gsum = (go['동2문'] || 0) + (go['북2문'] || 0) + (go['남2문'] || 0);
  const gateCars = {}; ['동2문', '북2문', '남2문'].forEach((k) => (gateCars[k] = q > 0 ? Math.round((q * (go[k] || 0)) / gsum) : 0));
  return { vs, stLoad, gateCars };
}
const MCOL = { 1: '#3f9b6e', 2: '#d99a1e', 3: '#c9473b' };
const stLv = (k, load) => { const s = STATIONS.find((z) => z.id === k), r = load / (s.cap * BW); return { r, lv: r >= 1 ? 3 : r >= 0.7 ? 2 : 1 }; };
function mapSvg(date, evs, t) {
  const { vs, stLoad, gateCars } = mapState(date, evs, t);
  const col = MCOL;
  let g = `<svg viewBox="0 0 1100 774" class="pmap" role="img" aria-label="${hm(t)} 공원 지도 현황"><rect x="40" y="40" width="1020" height="700" class="park"/>`;
  g += `<text x="60" y="78" class="mt">${hm(t)} 공원 현황</text>`;
  for (const [k, [x, y]] of Object.entries(MAPXY.gates)) {
    const main = ['동2문', '북2문', '남2문'].includes(k), cars = gateCars[k] || 0;
    g += `<g class="gate${main ? ' main' : ''}"><rect x="${x - 26}" y="${y - 11}" width="52" height="22"/><text x="${x}" y="${y + 5}" text-anchor="middle">${k}</text>${cars ? (x > 1000 ? `<text x="${x - 32}" y="${y + 5}" text-anchor="end" class="car">출차 대기 약 ${fmt(cars)}대</text>` : `<text x="${x}" y="${y + (y > 700 ? -18 : 30)}" text-anchor="middle" class="car">출차 대기 약 ${fmt(cars)}대</text>`) : ''}</g>`;
  }
  for (const [k, [x, y]] of Object.entries(MAPXY.stations)) {
    const s = STATIONS.find((z) => z.id === k), r = stLoad[k] / (s.cap * BW), lv = r >= 1 ? 3 : r >= 0.7 ? 2 : 1;
    g += `<g class="stn"><circle cx="${x}" cy="${y}" r="16" fill="${stLoad[k] >= 50 ? col[lv] : '#fff'}"/><text x="${x}" y="${y + 5}" text-anchor="middle" class="${stLoad[k] >= 50 ? 'w' : ''}">역</text><text x="${x < 100 ? x - 16 : x}" y="${y + 34}" text-anchor="${x < 100 ? 'start' : 'middle'}" class="lbl">${k}</text>${stLoad[k] >= 50 ? `<text x="${x < 100 ? x - 16 : x}" y="${y + 50}" text-anchor="${x < 100 ? 'start' : 'middle'}" class="sub">10분에 약 ${fmt(stLoad[k])}명 (${Math.round(r * 100)}%)</text>` : ''}</g>`;
  }
  for (const [k, [x, y]] of Object.entries(MAPXY.venues)) {
    const v = VENUES.find((z) => z.id === k), s = vs[k];
    const r = s ? Math.max(14, Math.min(46, 10 + Math.sqrt(s.e.aud) / 3)) : 10;
    g += `<g class="ven"><circle cx="${x}" cy="${y}" r="${r}" fill="${s ? col[s.lv] : '#d6dce4'}" class="${s && s.st !== '공연 중' ? 'mov' : ''}"/><text x="${x}" y="${y - r - 6}" text-anchor="middle" class="lbl">${k}</text>${s ? `<text x="${x}" y="${y + 5}" text-anchor="middle" class="w">${s.st}</text><text x="${x}" y="${y + r + 16}" text-anchor="middle" class="sub">${s.st === '공연 중' ? `관객 ${fmt(s.e.aud)}명` : `10분에 약 ${fmt(s.moving)}명 이동`}</text>` : ''}</g>`;
  }
  g += `</svg>`;
  const hidden = evs.filter((e) => !MAPXY.venues[e.v.id]).map((e) => (e.v.id === '뮤즈라이브' ? '뮤즈라이브(올림픽홀 건물 안)' : e.v.id));
  return g + `<div class="map-lg"><span><i style="background:#3f9b6e"></i>여유</span><span><i style="background:#d99a1e"></i>주의</span><span><i style="background:#c9473b"></i>위험</span><span>원 크기 = 관객 수 · 역 % = 역 처리량(추정) 대비 · 위치: 공식 공원 안내도 기준</span>${hidden.length ? `<span>지도에 위치를 표시하지 않은 곳: ${[...new Set(hidden)].join(', ')}</span>` : ''}</div>`;
}

// ---------- 실제 지도(오픈스트리트맵 + Leaflet) ----------
// 지도 서비스 키 없이 쓰는 공개 지도. 브이월드·카카오 키를 받으면 타일 주소만 바꾸면 된다.
let MAP_KIND = (function () { try { return JSON.parse(localStorage.getItem('ops_mapkind')) || 'real'; } catch { return 'real'; } })();
let LMAP = null, LLAYER = null, LVIEW = null;
// 북2·남2·서1문은 지도 지명 좌표, 나머지는 공식 안내도 위치를 지명 좌표로 맞춘 추정(오차 약 50~80m)
const GATES_LL = { 북1문: [37.5252, 127.1242], 북2문: [37.5238, 127.1278], 동1문: [37.5162, 127.1318], 동2문: [37.5155, 127.1313], 남1문: [37.5115, 127.1273], 남2문: [37.5142, 127.1231], 남3문: [37.5150, 127.1190], 남4문: [37.5161, 127.1165], 서1문: [37.5202, 127.1146], 서2문: [37.5212, 127.1150] };
function realMap(date, evs, t) {
  const box = $('#lmap'); if (!box) return;
  if (LMAP && LMAP.getContainer() !== box) { LVIEW = { c: LMAP.getCenter(), z: LMAP.getZoom() }; LMAP.remove(); LMAP = null; }
  if (!LMAP) {
    LMAP = L.map(box, { scrollWheelZoom: false, zoomSnap: 0.5 }).setView(LVIEW ? LVIEW.c : [37.5183, 127.1225], LVIEW ? LVIEW.z : 15.5);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap contributors' }).addTo(LMAP);
  }
  if (LLAYER) LLAYER.remove();
  LLAYER = L.layerGroup().addTo(LMAP);
  const { vs, stLoad, gateCars } = mapState(date, evs, t);
  const tip = (html, dir = 'top') => ({ permanent: true, direction: dir, className: 'ltip', offset: [0, dir === 'top' ? -6 : dir === 'bottom' ? 6 : 0] });
  for (const v of VENUES) {
    const s = vs[v.id];
    if (v.id === '뮤즈라이브' && !s) continue;
    const r = s ? Math.max(12, Math.min(40, 8 + Math.sqrt(s.e.aud) / 3.5)) : 6;
    const m = L.circleMarker([v.lat, v.lng], { radius: r, color: s && s.st !== '공연 중' ? '#1b2230' : '#fff', weight: s && s.st !== '공연 중' ? 3 : 2, dashArray: s && s.st !== '공연 중' ? '6 4' : null, fillColor: s ? MCOL[s.lv] : '#9aa5b4', fillOpacity: s ? 0.85 : 0.6 }).addTo(LLAYER);
    // 움직임이 있는 건물만 이름표를 늘 보이게(나머지는 손가락을 대면 보임)
    m.bindTooltip(`<b>${v.id}</b>${s ? `<br>${s.st} · ${s.st === '공연 중' ? `관객 ${fmt(s.e.aud)}명` : `10분에 약 ${fmt(s.moving)}명`}` : ''}`, s ? { ...tip('', 'right'), offset: [r, 0] } : { direction: 'top', className: 'ltip' });
  }
  for (const s of STATIONS) {
    const load = stLoad[s.id], { r, lv } = stLv(s.id, load), on = load >= 50;
    L.circleMarker([s.lat, s.lng], { radius: 11, color: '#1b2230', weight: 2, fillColor: on ? MCOL[lv] : '#fff', fillOpacity: 1 }).addTo(LLAYER)
      .bindTooltip(`<b>${s.id}</b> ${s.lines}${on ? `<br>10분에 약 ${fmt(load)}명 (${Math.round(r * 100)}%)` : ''}`, s.lng > 127.13 ? { ...tip('', 'top'), offset: [0, -10] } : tip('', 'bottom'));
  }
  for (const [k, ll] of Object.entries(GATES_LL)) {
    const main = ['동2문', '북2문', '남2문'].includes(k), cars = gateCars[k] || 0;
    const ic = L.divIcon({ className: '', html: `<div class="lgate${main ? ' main' : ''}">${k}${cars ? `<b>출차 대기 약 ${fmt(cars)}대</b>` : ''}</div>`, iconSize: null });
    L.marker(ll, { icon: ic, interactive: false }).addTo(LLAYER);
  }
  setTimeout(() => LMAP && LMAP.invalidateSize(), 50);
}
