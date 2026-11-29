// 올팍 예보 — 방문객 질문 답변 (Vercel 서버 함수)
// 환경변수 ANTHROPIC_API_KEY 가 있어야 동작한다. 없으면 화면이 기본 답변으로 대신한다.

const SYSTEM = `당신은 올림픽공원(서울 송파구) 방문객을 돕는 '올팍 예보' 안내원입니다.
- 아래 [예보 자료]에 있는 공연 일정과 혼잡 예보만 근거로 답합니다. 자료에 없는 공연·시간·요금은 지어내지 말고 "확인되지 않습니다"라고 말합니다.
- 짧고 친절하게, 존댓말(~습니다)로 3~6문장 안에서 답합니다.
- 차량보다 대중교통을 먼저 권하고, 공연이 끝난 뒤에는 한성백제역(9호선)·몽촌토성역(8호선)으로 나눠 가는 방법을 알려 줍니다.
- 예보는 2025년 실제 입출차 기록으로 만든 예상값이라는 점을 필요할 때 밝힙니다.`;

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return res.status(503).json({ error: 'no key' });
  const { q, context } = req.body || {};
  if (!q || typeof q !== 'string' || q.length > 500) return res.status(400).json({ error: 'bad question' });
  try {
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({
        model: process.env.CHAT_MODEL || 'claude-sonnet-5-5',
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
