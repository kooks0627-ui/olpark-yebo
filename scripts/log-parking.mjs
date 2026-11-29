// 기관 '올림픽공원 실시간 주차현황'(동2·남2·북2문 합계)을 받아 log/YYYY-MM-DD.json(한국 날짜)에 이어 붙인다.
// GitHub Actions가 10분마다 실행한다. 예보가 실제로 맞았는지 비교하는 데 쓴다.
import fs from 'node:fs';
const URL = 'https://www.ksponco.or.kr/online/main/parkingorsApi.do?apiKey=PARKING21803504';
const now = new Date(Date.now() + 9 * 3600 * 1000); // KST
const day = now.toISOString().slice(0, 10), hm = now.toISOString().slice(11, 16);
let n = null, err = null;
for (let i = 0; i < 3 && n == null; i++) {
  try {
    const r = await fetch(URL, { headers: { 'User-Agent': 'Mozilla/5.0 (olpark-yebo logger)' }, signal: AbortSignal.timeout(15000) });
    const j = await r.json();
    const v = Number((Array.isArray(j) ? j[0] : j).parking_sum);
    if (Number.isFinite(v)) n = v; else err = 'bad';
  } catch (e) { err = String(e); await new Promise((r) => setTimeout(r, 3000)); }
}
fs.mkdirSync('log', { recursive: true });
const f = `log/${day}.json`;
const d = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : { date: day, capacity: 2200, source: '한국체육산업개발 올림픽공원 실시간 주차현황(동2·남2·북2문)', points: [] };
if (n != null && !d.points.some((p) => p.t === hm)) d.points.push({ t: hm, n });
d.points.sort((a, b) => a.t.localeCompare(b.t));
fs.writeFileSync(f, JSON.stringify(d));
const idx = fs.readdirSync('log').filter((x) => /^\d{4}-\d{2}-\d{2}\.json$/.test(x)).map((x) => x.slice(0, 10)).sort();
fs.writeFileSync('log/index.json', JSON.stringify(idx));
console.log(day, hm, n, err || '');
if (n == null) process.exitCode = 1;
