// 올팍 안전 365 — 올림픽공원 실시간 인구·12시간 예측 (Vercel 서버 함수)
// 서울시 열린데이터광장 '서울 실시간 도시데이터(인구)' API, 장소: 올림픽공원(POI127).
// 인증키는 Vercel 환경 변수 SEOUL_API_KEY에만 둔다. 원본이 5분마다 갱신되므로 5분 동안 저장해 같이 쓴다.

const TTL = 5 * 60 * 1000;
let cache = null;

export default async function handler(req, res) {
  const key = process.env.SEOUL_API_KEY;
  if (!key) return res.status(503).json({ error: 'no key' });
  if (cache && Date.now() - cache.t < TTL) {
    res.setHeader('Cache-Control', 's-maxage=120, stale-while-revalidate=60');
    return res.json(cache.data);
  }
  try {
    const url = `http://openapi.seoul.go.kr:8088/${key}/json/citydata_ppltn/1/5/${encodeURIComponent('올림픽공원')}`;
    const r = await fetch(url, { signal: AbortSignal.timeout(8000) });
    const j = await r.json();
    const d = (j['SeoulRtd.citydata_ppltn'] || [])[0];
    if (!d) throw new Error('no data');
    const data = {
      area: d.AREA_NM,
      time: d.PPLTN_TIME,
      level: d.AREA_CONGEST_LVL,
      msg: d.AREA_CONGEST_MSG,
      min: Number(d.AREA_PPLTN_MIN),
      max: Number(d.AREA_PPLTN_MAX),
      forecast: (d.FCST_PPLTN || []).map((f) => ({ time: f.FCST_TIME, level: f.FCST_CONGEST_LVL, min: Number(f.FCST_PPLTN_MIN), max: Number(f.FCST_PPLTN_MAX) })),
    };
    cache = { t: Date.now(), data };
    res.setHeader('Cache-Control', 's-maxage=120, stale-while-revalidate=60');
    return res.json(data);
  } catch (e) {
    if (cache) return res.json(cache.data);
    return res.status(502).json({ error: 'fetch failed' });
  }
}
