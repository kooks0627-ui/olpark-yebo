// 올팍 안전 365 — 방문객 질문 답변 (Vercel 서버 함수)
// 환경변수 ANTHROPIC_API_KEY 가 있어야 동작한다. 없으면 화면이 기본 답변으로 대신한다.

const SYSTEM = `당신은 올림픽공원(서울 송파구) 방문객을 돕는 '올팍 안전 365' 안내원입니다.
- 아래 [예보 자료]에 있는 공연 일정과 혼잡 예보만 근거로 답합니다. 자료에 없는 공연·시간·요금은 지어내지 말고 "확인되지 않습니다"라고 말합니다.
- 짧고 친절하게, 존댓말(~습니다)로 3~6문장 안에서 답합니다.
- 차량보다 대중교통을 먼저 권하고, 공연이 끝난 뒤에는 한성백제역(9호선)·몽촌토성역(8호선)으로 나눠 가는 방법을 알려 줍니다.
- 예보는 2025년 실제 입출차 기록으로 만든 예상값이라는 점을 필요할 때 밝힙니다.`;

const LIMIT = { day: '', total: 0, ip: new Map() };
export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return res.status(503).json({ error: 'no key' });
  const { q, context, pos } = req.body || {};
  if (!q || typeof q !== 'string' || q.length > 300) return res.status(400).json({ error: 'bad question' });
  // 올림픽공원 안(중심 2km 이내)에서 보낸 질문만 받는다
  const R = 6371000, rad = (d) => (d * Math.PI) / 180, P = { lat: 37.5207, lng: 127.1215 };
  const d = pos && Number.isFinite(pos.lat) && Number.isFinite(pos.lng) ? 2 * R * Math.asin(Math.sqrt(Math.sin(rad(pos.lat - P.lat) / 2) ** 2 + Math.cos(rad(P.lat)) * Math.cos(rad(pos.lat)) * Math.sin(rad(pos.lng - P.lng) / 2) ** 2)) : Infinity;
  if (d > 2000) return res.status(403).json({ error: 'outside park' });
  // 횟수 제한: 접속 주소당 하루 20건, 서버 1대당 하루 500건(가장 확실한 상한은 Anthropic 콘솔의 월 사용 한도)
  const day = new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
  if (LIMIT.day !== day) { LIMIT.day = day; LIMIT.total = 0; LIMIT.ip = new Map(); }
  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'x';
  const n = (LIMIT.ip.get(ip) || 0) + 1;
  if (n > 20 || LIMIT.total >= 500) return res.status(429).json({ error: 'limit' });
  LIMIT.ip.set(ip, n); LIMIT.total++;
  try {
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({
        model: process.env.CHAT_MODEL || 'claude-haiku-5-5',
        max_tokens: 500,
        system: `${SYSTEM}\n\n[예보 자료]\n${String(context || '').slice(0, 6000)}`,
        messages: [{ role: 'user', content: q }],
      }),
    });
    const j = await r.json();
    const answer = (j.content || []).map((c) => c.text || '').join('').trim();
    if (!answer) throw new Error('empty');
    res.status(200).json({ answer });
  } catch (e) {
    res.status(502).json({ error: 'upstream' });
  }
}
