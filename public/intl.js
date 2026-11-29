// 올팍 안전 365 — 외국인 관람객 안내 (English · 日本語 · 中文)
// 한국어 화면 전체를 번역하지 않고, 처음 온 외국인에게 꼭 필요한 것만 한 화면에 담는다:
// 실시간 주차·만차 예상, 공연장 가는 지하철·출구·출입문, 공연 후 덜 붐비는 역, 긴급 전화, 해외 예매 링크.
// 데이터: 한국체육산업개발 실시간 주차현황·주차장 예상 이용률·영문 공연정보(해외 예매처), 공식 주차 안내.
(function () {
  const L = {
    en: {
      name: 'English', title: 'Olpark Safety 365 · Olympic Park Guide', sub: 'Concert-day guide for visitors from abroad',
      pick: 'Which show are you going to?', today: 'Today', none: 'No major shows scheduled.',
      live: 'Parking near the venues (all lots via N2·E2·S2 gates)', liveSrc: 'Live data from KSPO&CO (park operator), gates N2·E2·S2',
      cars: 'cars', left: 'spaces left (approx.)', fullAt: (t) => `Expected to be full around ${t}`, fullNow: 'Parking is full now',
      noFull: 'No full-parking forecast today',
      go: 'Getting there', subway: 'By subway (recommended)',
      subwayLine: (st, ex, v, m) => `Get off at <b>${st}</b>, take <b>Exit ${ex}</b>, then walk about <b>${m} min</b> to ${v}.`,
      arrive: (t) => `Crowds peak just before the show. Arriving by <b>${t}</b> gives you time to enter calmly.`,
      car: 'By car', carLot: (lot, n, g) => `Nearest parking: <b>${lot}</b> (${n} spaces), enter through <b>${g}</b>.`,
      carBy: (t) => `Park before <b>${t}</b>. After that the lots near the venue are likely full.`,
      carLate: 'Parking is nearly full. Please take the subway or try lot P1 (562 spaces).',
      fee: 'Fee: KRW 600 per 10 min for cars (max KRW 20,000/day). Free if you leave within 10 min. No pre-paid or ticket discounts on show days.',
      after: 'After the show', afterTxt: (n) => `About ${n.toLocaleString()} people leave at the same time. Olympic Park Station gets the most crowded.`,
      alt: (a, b) => `Less crowded: <b>${a}</b> (about 18 min walk) or <b>${b}</b> (about 23 min walk). Total time is similar or shorter.`,
      exitWait: (avg, max) => `If you drove: the exits are jammed for a while (avg. ${avg} min, up to ${max} min). Waiting 20–40 minutes in the park is often faster.`,
      help: 'Help & emergency', police: 'Police (danger, lost child)', fire: 'Fire / ambulance', tour: 'Korea Travel Hotline (English · 日本語 · 中文)',
      info: 'Park information center (lost & found)', meet: 'If you get separated, meet at the Meeting Plaza (만남의광장) information center.',
      ticket: 'Tickets for international visitors', map: 'Map', naver: 'Naver Map', google: 'Google Maps',
      note: 'Forecast from public data (2025 parking records, show schedules, weather). Follow on-site staff instructions.', back: '한국어',
      safeT: 'Safety first', safe: ['Keep to the right. Do not stop suddenly or change direction.', 'Take extra care on narrow paths, stairs and slopes.', 'If the crowd slows down or people are pressed against you, move away right away.', 'If you are pushed and cannot move: go with the flow, keep both hands in front of your chest to keep breathing space.', 'If you fall, cover your head with your arms and curl up.', 'In danger, call 112 (police) or 119 (ambulance).'],
      safeSrc: 'Based on the Korean government (Ministry of the Interior and Safety) crowd-safety guide', now: 'The show starts soon. Head there now.', stagger: (t) => `Big crowd leaving: please wait and leave at <b>${t}</b> (departure times are spread out for everyone's safety).`,
      gate: { '북2문': 'North Gate 2 (북2문)', '동2문': 'East Gate 2 (동2문)', '남2문': 'South Gate 2 (남2문)' },
      st: { '올림픽공원역': 'Olympic Park Station (Line 5·9)', '한성백제역': 'Hanseong Baekje Station (Line 9)', '몽촌토성역': 'Mongchontoseong Station (Line 8)' },
      v: { 'KSPO DOME': 'KSPO DOME', '티켓링크 라이브 아레나': 'Ticketlink Live Arena (Handball Stadium)', '올림픽홀': 'Olympic Hall', '우리금융아트홀': 'Woori Financial Art Hall', 'K-아트홀': 'K-Art Hall', '88잔디마당': '88 Lawn (88잔디마당)' },
      date: (d) => new Date(d + 'T00:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', weekday: 'short' }),
    },
    ja: {
      name: '日本語', title: 'Olpark Safety 365 · オリンピック公園ガイド', sub: '海外からの来場者向け 公演日ガイド',
      pick: 'どの公演に行きますか？', today: '今日', none: '大型公演の予定はありません。',
      live: '会場周辺の駐車場（北2・東2・南2門の合計）', liveSrc: '韓国体育産業開発のリアルタイム情報（北2・東2・南2門）',
      cars: '台', left: '台分の空き（目安）', fullAt: (t) => `${t}ごろ満車の見込み`, fullNow: '現在、満車です',
      noFull: '今日は満車の予報はありません',
      go: '行き方', subway: '地下鉄（おすすめ）',
      subwayLine: (st, ex, v, m) => `<b>${st}</b>で降りて<b>${ex}番出口</b>から${v}まで徒歩約<b>${m}分</b>です。`,
      arrive: (t) => `開演直前が最も混みます。<b>${t}</b>までに着くと落ち着いて入場できます。`,
      car: '車', carLot: (lot, n, g) => `最寄りの駐車場は<b>${lot}</b>（${n}台）、<b>${g}</b>から入ってください。`,
      carBy: (t) => `<b>${t}</b>までに駐車してください。それ以降は会場近くの駐車場が満車になる可能性が高いです。`,
      carLate: 'ほぼ満車です。地下鉄を利用するか、P1駐車場（562台）をご利用ください。',
      fee: '料金：普通車10分600ウォン（1日最大20,000ウォン）。10分以内の出庫は無料。公演日の前払い・チケット割引はありません。',
      after: '終演後', afterTxt: (n) => `約${n.toLocaleString()}人が同時に退場します。オリンピック公園駅が最も混雑します。`,
      alt: (a, b) => `空いている駅：<b>${a}</b>（徒歩約18分）、<b>${b}</b>（徒歩約23分）。全体の所要時間は同じか短くなります。`,
      exitWait: (avg, max) => `車の場合：出口がしばらく渋滞します（平均${avg}分、最大${max}分）。公園で20〜40分待つほうが早いことが多いです。`,
      help: '困ったとき・緊急', police: '警察（危険・迷子）', fire: '消防・救急', tour: '観光案内ダイヤル1330（日本語対応）',
      info: '公園案内センター（落とし物）', meet: 'はぐれたら「만남의광장（出会いの広場）」案内センターで会いましょう。',
      ticket: '海外向けチケット', map: '地図', naver: 'NAVER地図', google: 'Googleマップ',
      note: '公共データ（2025年駐車記録・公演日程・天気）による予報です。現地スタッフの案内に従ってください。', back: '한국어',
      safeT: '安全第一', safe: ['右側を歩き、急に立ち止まったり向きを変えたりしないでください。', '狭い道・階段・坂道では特に注意してください。', '歩みが遅くなったり、人と体が触れるほど混んだら、すぐにその場を離れてください。', '押されて動けないときは逆らわず流れに身を任せ、両手を胸の前に置いて呼吸の空間を確保してください。', '倒れたら両腕で頭を守り、体を丸めてください。', '危険を感じたら112（警察）・119（救急）へ。'],
      safeSrc: '韓国行政安全部「人波事故に備える国民行動要領」に基づく', now: 'まもなく開演です。すぐに向かってください。', stagger: (t) => `大勢が同時に退場します。安全のため出発時刻を分けています。<b>${t}</b>まで待ってから出発してください。`,
      gate: { '북2문': '北2門（북2문）', '동2문': '東2門（동2문）', '남2문': '南2門（남2문）' },
      st: { '올림픽공원역': 'オリンピック公園駅（5・9号線）', '한성백제역': '漢城百済駅（9号線）', '몽촌토성역': '夢村土城駅（8号線）' },
      v: { 'KSPO DOME': 'KSPO DOME', '티켓링크 라이브 아레나': 'チケットリンク ライブアリーナ（ハンドボール競技場）', '올림픽홀': 'オリンピックホール', '우리금융아트홀': 'ウリ金融アートホール', 'K-아트홀': 'Kアートホール', '88잔디마당': '88芝生広場（88잔디마당）' },
      date: (d) => new Date(d + 'T00:00:00').toLocaleDateString('ja-JP', { month: 'short', day: 'numeric', weekday: 'short' }),
    },
    zh: {
      name: '中文', title: 'Olpark Safety 365 · 奥林匹克公园指南', sub: '海外观众 演出日指南',
      pick: '您要去看哪场演出？', today: '今天', none: '没有大型演出安排。',
      live: '场馆周边停车场（北2·东2·南2门合计）', liveSrc: '韩国体育产业开发 实时数据（北2·东2·南2门）',
      cars: '辆', left: '个空位（约）', fullAt: (t) => `预计${t}左右停满`, fullNow: '停车场现已停满',
      noFull: '今天没有停满预报',
      go: '怎么去', subway: '地铁（推荐）',
      subwayLine: (st, ex, v, m) => `在<b>${st}</b>下车，从<b>${ex}号出口</b>出来，步行约<b>${m}分钟</b>到${v}。`,
      arrive: (t) => `开演前最拥挤。<b>${t}</b>前到达可以从容入场。`,
      car: '自驾', carLot: (lot, n, g) => `最近的停车场是<b>${lot}</b>（${n}个车位），请从<b>${g}</b>进入。`,
      carBy: (t) => `请在<b>${t}</b>前停好车。之后场馆附近的停车场很可能已满。`,
      carLate: '停车场即将停满。请乘坐地铁，或前往P1停车场（562个车位）。',
      fee: '收费：小型车每10分钟600韩元（每天最多20,000韩元），10分钟内离场免费。演出日没有预付或门票优惠。',
      after: '演出结束后', afterTxt: (n) => `约${n.toLocaleString()}人同时离场，奥林匹克公园站最拥挤。`,
      alt: (a, b) => `较空的车站：<b>${a}</b>（步行约18分钟）或<b>${b}</b>（步行约23分钟），总时间相近或更短。`,
      exitWait: (avg, max) => `自驾：出口会拥堵一段时间（平均${avg}分钟，最长${max}分钟）。在公园里等20〜40分钟往往更快。`,
      help: '求助与紧急', police: '警察（危险、走失儿童）', fire: '消防・急救', tour: '旅游咨询热线1330（中文服务）',
      info: '公园服务中心（失物招领）', meet: '走散时请到“만남의광장（相遇广场）”服务中心会合。',
      ticket: '海外购票', map: '地图', naver: 'NAVER地图', google: '谷歌地图',
      note: '根据公共数据（2025年停车记录、演出日程、天气）预报。请听从现场工作人员指引。', back: '한국어',
      safeT: '安全第一', safe: ['靠右行走，不要突然停下或改变方向。', '在狭窄道路、楼梯和坡道上要格外小心。', '行进变慢或与他人身体相贴时，请立即离开该处。', '被人群推挤无法移动时，不要对抗，顺着人流移动，双手放在胸前保留呼吸空间。', '如果摔倒，用双臂护住头部，蜷缩身体。', '感到危险请拨打112（警察）或119（急救）。'],
      safeSrc: '依据韩国行政安全部《人群拥挤事故应对国民行动要领》', now: '演出即将开始，请立即前往。', stagger: (t) => `大量观众同时离场。为了安全，出发时间分批安排，请等到<b>${t}</b>再出发。`,
      gate: { '북2문': '北2门（북2문）', '동2문': '东2门（동2문）', '남2문': '南2门（남2문）' },
      st: { '올림픽공원역': '奥林匹克公园站（5·9号线）', '한성백제역': '汉城百济站（9号线）', '몽촌토성역': '梦村土城站（8号线）' },
      v: { 'KSPO DOME': 'KSPO DOME', '티켓링크 라이브 아레나': 'Ticketlink Live Arena（手球馆）', '올림픽홀': '奥林匹克大厅', '우리금융아트홀': '友利金融艺术厅', 'K-아트홀': 'K艺术厅', '88잔디마당': '88草坪广场（88잔디마당）' },
      date: (d) => new Date(d + 'T00:00:00').toLocaleDateString('zh-CN', { month: 'short', day: 'numeric', weekday: 'short' }),
    },
  };
  const EXIT = { '올림픽공원역': 3, '한성백제역': 2, '몽촌토성역': 1 }; // 공식 안내 출구
  let EN = []; // 영문 공연정보(해외 예매처)
  let lang = null, sel = 0;
  const T = () => L[lang];
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  function ticketFor(title) {
    const stop = /^(the|concert|tour|live|seoul|special|in|world|fan|con|show|and|of)$/i;
    const toks = (title.match(/[A-Za-z0-9]{3,}/g) || []).filter((w) => !stop.test(w) && !/^20\d\d$/.test(w));
    if (!toks.length) return null;
    return EN.find((e) => toks.some((w) => new RegExp(`(^|[^A-Za-z0-9])${w}([^A-Za-z0-9]|$)`, 'i').test(e.title))) || null;
  }
  function upcoming() {
    const t = todayStr();
    const seen = new Set();
    const nowM = nowMin();
    return allEvents().filter((e) => e.date > t || (e.date === t && nowM <= toMin(e.start) + 180)).sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start))
      .filter((e) => { const k = e.date + e.venue; if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, 10);
  }
  const vName = (e) => { const id = (placeOf(e.venue) || {}).id || e.venue; return T().v[id] || id; };

  function render() {
    const box = document.getElementById('intl'); if (!box || !lang) return;
    const t = T(), evs = upcoming(), e = evs[sel] || evs[0];
    let h = `<div class="card"><h2 class="i-title">${t.title}</h2><p class="muted">${t.sub}</p></div>`;
    // 실시간 주차
    const p = LIVE && LIVE.parking;
    if (p && p.live && p.date === todayStr()) {
      const fa = fullAt(todayStr()), left = Math.max(p.live.capacity - p.live.parked, 0);
      const pct = Math.min(100, Math.round(p.live.parked / p.live.capacity * 100)), lv = levelOf(p.live.parked / p.live.capacity);
      h += `<div class="live"><div class="lv-top"><span class="dot"></span><b>${t.live}</b><small>${new Date(LIVE.parkingAt || LIVE.fetchedAt).toTimeString().slice(0, 5)}</small></div>
        <div class="lv-num"><b>${p.live.parked.toLocaleString()}</b> / ${p.live.capacity.toLocaleString()} ${t.cars} <span>${pct}%</span></div>
        <div class="meter"><i class="b${lv.cls}" style="width:${pct}%"></i></div>
        <div class="spot"><div class="sp-l"><b>${left.toLocaleString()}</b> ${t.left}</div><div class="sp-t"><b>${fa && fa.now ? t.fullNow : fa ? t.fullAt(hhmm(fa.m)) : t.noFull}</b></div></div>
        <small class="lv-src">${t.liveSrc}</small></div>`;
    }
    // 공연 고르기
    h += `<div class="sec">${t.pick}</div><div class="pick i-pick">` + (evs.length ? evs.map((x, i) => `<button class="pbtn row2 ${x === e ? 'on' : ''}" data-i="${i}"><b>${x.date === todayStr() ? t.today : t.date(x.date)} ${x.start} · ${esc(vName(x))}</b><small>${esc(x.title)}</small></button>`).join('') : `<p class="muted">${t.none}</p>`) + '</div>';
    if (e) {
      const v = venueOf(e), start = toMin(e.start);
      const st = PLACES.stations.map((s) => ({ ...s, w: walkMin(distM(s, v)) })).sort((a, b) => a.w - b.w);
      const tk = ticketFor(e.title);
      const q = encodeURIComponent(`올림픽공원 ${v.id}`);
      h += `<div class="card answer"><div class="ans-head"><div class="ans-sub">${e.date === todayStr() ? t.today : t.date(e.date)} ${e.start}</div><div class="big">${esc(vName(e))}</div></div><div class="ans-body">`;
      // 지하철
      h += `<h3>${t.go} · ${t.subway}</h3><p>${t.subwayLine(t.st[st[0].id], EXIT[st[0].id], esc(vName(e)), st[0].w)}</p><p>${e.date === todayStr() && nowMin() >= start - 60 ? (nowMin() < start + 30 ? `<b>${t.now}</b>` : '') : t.arrive(hhmm(Math.max(start - 60, 0)))}</p>`;
      h += `<div class="nav"><span>${t.map}</span><a class="navb" href="https://map.naver.com/p/search/${q}" target="_blank" rel="noopener">${t.naver}</a><a class="navb" href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent('Olympic Park Seoul ' + v.id)}" target="_blank" rel="noopener">${t.google}</a></div>`;
      // 자동차
      const pl = (PL && PL.places || []).find((x) => x.id === v.id) || {};
      const fa = fullAt(e.date), fullM = fa && fa.m <= start ? fa.m : null;
      const late = e.date === todayStr() && ((fa && fa.now) || (fullM != null && nowMin() >= fullM - 30));
      h += `<h3>${t.car}</h3>`;
      if (pl.lot) h += `<p>${t.carLot(pl.lot, pl.lotCars || '-', t.gate[(pl.gates || [])[0]] || (pl.gates || [])[0] || '')}</p>`;
      if (late) h += `<p class="warn">${t.carLate}</p>`; else if (fullM != null) h += `<p>${t.carBy(hhmm(Math.max(fullM - 30, 0)))}</p>`;
      h += `<p class="muted">${t.fee}</p>`;
      // 공연 후
      const same = eventsOn(e.date).filter((x) => Math.abs(toMin(x.start) - start) <= 60);
      const aud = same.reduce((s, x) => s + Number(x.audience || 0), 0);
      const w = exitWait(aud);
      const big = aud >= BIG_CROWD;
      const endM = endOf(e).min, w0 = endM + Math.min(2, Math.floor(((myLuck() * 7.31) % 1) * 3)) * 10, myAt = e.date === todayStr() ? Math.max(w0, nowMin()) : w0; // 한국어 화면과 같은 배정
      h += `<h3>${t.after}</h3><p>${t.afterTxt(aud)}</p>${big ? `<p>${t.stagger(hhmm(myAt))}</p>` : ''}<p>${t.alt(t.st['한성백제역'], t.st['몽촌토성역'])}</p>${w.clearMin >= 20 ? `<p class="muted">${t.exitWait(w.avgWait, w.clearMin)}</p>` : ''}`;
      if (big) h += `<div class="safety"><b>${t.safeT}</b><ul>${t.safe.map((x) => `<li>${x}</li>`).join('')}</ul><small>${t.safeSrc}</small></div>`;
      if (tk) h += `<h3>${t.ticket}</h3><p><a class="navb" href="${esc(tk.url)}" target="_blank" rel="noopener">${esc(tk.title)}</a></p>`;
      h += '</div></div>';
    }
    // 도움·긴급
    h += `<div class="sec">${t.help}</div><div class="links call">
      <a href="tel:112">112<small>${t.police}</small></a><a href="tel:119">119<small>${t.fire}</small></a>
      <a href="tel:1330">1330<small>${t.tour}</small></a><a href="tel:0221803566">02-2180-3566<small>${t.info}</small></a></div>
      <p class="note">${t.meet}</p><p class="note">${t.note}</p>`;
    box.innerHTML = h;
    box.querySelectorAll('[data-i]').forEach((b) => b.addEventListener('click', () => { sel = +b.dataset.i; render(); }));
  }
  function setLang(l) {
    lang = l === 'ko' ? null : l;
    try { localStorage.setItem('olpark_lang', l); } catch {}
    document.documentElement.lang = l === 'zh' ? 'zh-CN' : l;
    document.body.classList.toggle('intl-on', !!lang);
    const lp = document.getElementById('langPick'); if (lp) lp.value = l;
    if (lang) { render(); window.scrollTo(0, 0); }
  }
  window.renderIntl = render;
  async function init() {
    const sw = document.getElementById('langSel');
    sw.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/></svg><select id="langPick" aria-label="Language">' + ['ko', 'en', 'ja', 'zh'].map((l) => `<option value="${l}">${l === 'ko' ? '한국어' : L[l].name}</option>`).join('') + '</select>';
    $('#langPick').addEventListener('change', (ev) => setLang(ev.target.value));
    try { EN = await (await fetch('en_events.json')).json(); } catch {}
    let saved = null; try { saved = localStorage.getItem('olpark_lang'); } catch {}
    const nav = (navigator.language || 'ko').slice(0, 2);
    const first = saved || (['en', 'ja', 'zh'].includes(nav) ? nav : (nav === 'ko' ? 'ko' : 'en'));
    // 앱 데이터(MODEL·EVENTS·LIVE)가 준비된 뒤에 그린다
    const wait = () => (typeof MODEL !== 'undefined' && MODEL && typeof EVENTS !== 'undefined' && EVENTS ? setLang(first) : setTimeout(wait, 150));
    wait();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
