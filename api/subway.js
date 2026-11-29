// 올팍 안전 365 — 지하철 실시간 도착정보 (Vercel 서버 함수)
// 서울시 열린데이터광장 '서울시 지하철 실시간 도착정보' API. 인증키는 Vercel 환경 변수 SEOUL_SUBWAY_KEY에만 둔다.
// 하루 호출 한도(1,000회)를 아끼려고 역마다 90초 동안 결과를 저장해 여러 사람이 같이 쓴다.

const ST = { 올림픽공원역: '올림픽공원', 한성백제역: '한성백제', 몽촌토성역: '몽촌토성(평화의문)' };
const LINE = { 1005: '5호선', 1008: '8호선', 1009: '9호선' };
const TTL = 90 * 1000;
const cache = {};

export default async function handler(req, res) {
  const key = process.env.SEOUL_SUBWAY_KEY;
  const id = (req.query && req.query.st) || '';
  if (!ST[id]) return res.status(400).json({ error: 'unknown station' });
  if (!key) return res.status(503).json({ error: 'no key' });
  const hit = cache[id];
  if (hit && Date.now() - hit.t < TTL) {
    res.setHeader('Cache-Control', 's-maxage=60, stale-while-revalidate=30');
    return res.json(hit.data);
  }
  try {
    const url = `http://swopenapi.seoul.go.kr/api/subway/${key}/json/realtimeStationArrival/0/20/${encodeURIComponent(ST[id])}`;
    const r = await fetch(url, { signal: AbortSignal.timeout(6000) });
    const j = await r.json();
    const list = (j.realtimeArrivalList || []).map((a) => ({
      line: LINE[a.subwayId] || a.subwayId,
      dir: a.trainLineNm,
      updn: a.updnLine,
      sec: Number(a.barvlDt) || 0,
      msg: a.arvlMsg2,
      at: a.recptnDt,
      last: a.lstcarAt === '1',
      express: a.btrainSttus === '급행',
    }));
    const data = { station: id, fetchedAt: new Date().toISOString(), ok: !!j.realtimeArrivalList, list };
    cache[id] = { t: Date.now(), data };
    res.setHeader('Cache-Control', 's-maxage=60, stale-while-revalidate=30');
    return res.json(data);
  } catch (e) {
    if (hit) return res.json(hit.data);
    return res.status(502).json({ error: 'fetch failed' });
  }
}
