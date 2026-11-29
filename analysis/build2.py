"""올팍 예보 예측 계수·분석 만들기 (2판)
입력: inout/*.csv(입출차), hourly_performance_2025.csv(공연 관람객), weather_2025.json(날씨)
출력: model.json(화면용 계수·분석), report.json(기획서용 통계)
모델: 주차 차량 수 = 기준선(평일/주말·시간) × 월 계수 × 날씨 계수 + Σ 공연 효과(공연 시작 기준 시간별, 관람객 1천 명당)
"""
import glob, json, sys
import numpy as np, pandas as pd

HOL = ['2025-01-01','2025-01-27','2025-01-28','2025-01-29','2025-01-30','2025-03-01','2025-03-03','2025-05-05','2025-05-06',
       '2025-06-03','2025-06-06','2025-08-15','2025-10-03','2025-10-06','2025-10-07','2025-10-08','2025-10-09','2025-12-25']
OFF = 6
log = lambda *a: print(*a, file=sys.stderr)

# ---------- 입출차 ----------
df = pd.concat([pd.read_csv(f, header=None, names=['id', 'gin', 'tin', 'gout', 'tout'], dtype=str) for f in sorted(glob.glob('inout/p*.csv'))], ignore_index=True).drop_duplicates('id')
df['tin'] = pd.to_datetime(df.tin, errors='coerce'); df['tout'] = pd.to_datetime(df.tout, errors='coerce')
ok = df.dropna(subset=['tin', 'tout'])
ok = ok[(ok.tout > ok.tin) & ((ok.tout - ok.tin) < pd.Timedelta(hours=24)) & (ok.tin.dt.year == 2025)].copy()
ok['gin2'] = ok.gin.str.replace(r'(입구#\d+|CMB)', '', regex=True).str.strip()
ok['gout2'] = ok.gout.str.replace(r'(출구#\d+|CMB)', '', regex=True).str.strip()
daycnt = ok.tin.dt.strftime('%Y-%m-%d').value_counts()
VALID = set(daycnt[daycnt >= 5000].index)
month_rows = df.tin.dt.month.value_counts().sort_index()
log('rows', len(df), 'usable', len(ok), 'valid days', len(VALID))

hours = pd.date_range('2025-01-01', '2026-01-01', freq='h', inclusive='left')
mid = hours + pd.Timedelta(minutes=30)
tin = np.sort(ok.tin.values); tout = np.sort(ok.tout.values)
H = pd.DataFrame({'t': hours, 'occ': np.searchsorted(tin, mid.values, 'right') - np.searchsorted(tout, mid.values, 'right')})
H['date'] = H.t.dt.strftime('%Y-%m-%d'); H['h'] = H.t.dt.hour; H['mon'] = H.t.dt.month
H['dtyp'] = np.where((H.t.dt.dayofweek >= 5) | H.date.isin(HOL), 'we', 'wd')

# ---------- 공연 ----------
P = pd.read_csv('hourly_performance_2025.csv').rename(columns={'공연관람객수': 'aud', '공연명': 'title'})
P['t'] = pd.to_datetime(P['일시']); P['date'] = P.t.dt.strftime('%Y-%m-%d'); P['h'] = P.t.dt.hour
H = H.merge(P[['t', 'aud']], on='t', how='left').fillna({'aud': 0})
ev_all = P[P.aud > 0].groupby('date').agg(start=('h', 'min'), end=('h', 'max'), aud=('aud', 'max'), title=('title', 'first')).reset_index()
evdays = set(ev_all.date)
ev = ev_all[ev_all.date.isin(VALID)].reset_index(drop=True)

# ---------- 날씨 ----------
W = json.load(open('weather_2025.json'))['hourly']
Wd = pd.DataFrame({'t': pd.to_datetime(W['time']), 'temp': W['temperature_2m'], 'rain': W['precipitation'],
                   'hum': W['relative_humidity_2m'], 'wdir': W['wind_direction_10m'], 'wspd': W['wind_speed_10m']})
H = H.merge(Wd, on='t', how='left')
TB = [-99, 0, 10, 25, 30, 99]; TBN = ['영하', '0~10도', '10~25도', '25~30도', '30도 이상']
H['tbin'] = pd.cut(H.temp, TB, labels=False)
H['wet'] = (H.rain >= 1).astype(int)
H['humbin'] = pd.cut(H.hum, [0, 40, 70, 90, 101], labels=False)

Hall = H
H = H[H.date.isin(VALID)].copy()
DAY = (H.h >= 9) & (H.h <= 21)

def fit(Htr, evtr):
    evd = set(evtr.date)
    nonev = Htr[~Htr.date.isin(evdays)]
    base = {dt: [float(nonev[(nonev.dtyp == dt) & (nonev.h == h)].occ.mean()) for h in range(24)] for dt in ['wd', 'we']}
    b = np.array([base[a][h] for a, h in zip(Htr.dtyp, Htr.h)])
    Hx = Htr.assign(b=b, r=Htr.occ / np.maximum(b, 1))
    nd = Hx[(~Hx.date.isin(evdays)) & (Hx.h >= 9) & (Hx.h <= 21)]
    monf = {int(m): float(g.r.mean()) for m, g in nd.groupby('mon')}
    nd = nd.assign(r2=nd.r / nd.mon.map(monf))
    wetf = float(nd[nd.wet == 1].r2.mean() / nd[nd.wet == 0].r2.mean()) if (nd.wet == 1).any() else 1.0
    nd = nd.assign(r3=nd.r2 / np.where(nd.wet == 1, wetf, 1))
    tf = {int(k): float(g.r3.mean()) for k, g in nd.groupby('tbin')}
    norm = np.mean(list(tf.values())); tf = {k: v / norm for k, v in tf.items()}
    def expect(rows):
        return np.array([base[a][h] * monf.get(m, 1) * (wetf if w else 1) * tf.get(int(tb), 1) if h >= 9 and h <= 21 else base[a][h]
                         for a, h, m, w, tb in zip(rows.dtyp, rows.h, rows.mon, rows.wet, rows.tbin.fillna(2))])
    Hi = Htr.set_index(['date', 'h'])
    X = {k: [] for k in range(-OFF, OFF + 1)}; Y = {k: [] for k in range(-OFF, OFF + 1)}
    for _, e in evtr.iterrows():
        rows = Htr[Htr.date == e.date]
        ex = expect(rows); occ = rows.occ.values; hh = rows.h.values
        for k in range(-OFF, OFF + 1):
            h = e.start + k
            if 0 <= h < 24:
                i = np.where(hh == h)[0][0]
                X[k].append(e.aud / 1000); Y[k].append(occ[i] - ex[i])
    eff = []
    for k in range(-OFF, OFF + 1):
        x = np.array(X[k]); y = np.array(Y[k]); eff.append(float((x @ y) / (x @ x)) if len(x) else 0.0)
    return dict(base=base, monf=monf, wetf=wetf, tf=tf, eff=eff), expect

def predict(m, expect, rows, events):
    o = expect(rows).astype(float); hh = rows.h.values
    for _, e in events.iterrows():
        for i, v in enumerate(m['eff']):
            h = e.start + i - OFF
            if 0 <= h < 24: o[np.where(hh == h)[0][0]] += v * e.aud / 1000
    return o

# ---------- 검증 (시간 순서로 앞 75% 학습, 뒤 25% 평가) ----------
cut = sorted(ev.date)[int(len(ev) * 0.75)]
m_tr, exp_tr = fit(H[H.date < cut], ev[ev.date < cut])
E1, E0, R1 = [], [], []
for d, g in ev[ev.date >= cut].groupby('date'):
    rows = H[H.date == d]; act = rows.occ.values; sh = int(g.start.min())
    win = [i for i, h in enumerate(rows.h.values) if sh - 3 <= h <= sh + 3]
    p = predict(m_tr, exp_tr, rows, g)[win]
    nb = np.array([m_tr['base'][a][h] for a, h in zip(rows.dtyp, rows.h)])[win]
    E1.append(np.mean(np.abs(p - act[win]))); R1.append(np.mean(np.abs(p - act[win]) / np.maximum(act[win], 1))); E0.append(np.mean(np.abs(nb - act[win])))
valid = {'cut': cut, 'test_days': len(E1), 'mae_cars': round(float(np.mean(E1)), 1), 'mape': round(float(np.mean(R1)) * 100, 1),
         'naive_mae_cars': round(float(np.mean(E0)), 1), 'improve_pct': round((1 - np.mean(E1) / np.mean(E0)) * 100, 1)}
log('valid', valid)

# ---------- 최종 계수 ----------
M, EXP = fit(H, ev)
cap = float(np.percentile(H.occ, 99.7))

# ---------- 공연 관람객 흐름 (10분 단위, 공연 시작 기준 -4h ~ +5h) ----------
ins = ok.set_index('tin').resample('10min').size(); outs = ok.set_index('tout').resample('10min').size()
offs = list(range(-24, 31))  # 10분 단위
def curve(series, e):
    st = pd.Timestamp(e.date) + pd.Timedelta(hours=int(e.start))
    return np.array([series.get(st + pd.Timedelta(minutes=10 * k), 0) for k in offs], dtype=float)
nonev_days = sorted(d for d in VALID if d not in evdays)
def base_curve(series, e):
    st_t = pd.Timedelta(hours=int(e.start)); dt = 'we' if (pd.Timestamp(e.date).dayofweek >= 5 or e.date in HOL) else 'wd'
    sim = [d for d in nonev_days if ('we' if (pd.Timestamp(d).dayofweek >= 5 or d in HOL) else 'wd') == dt][:40]
    return np.mean([[series.get(pd.Timestamp(d) + st_t + pd.Timedelta(minutes=10 * k), 0) for k in offs] for d in sim], axis=0)
cin, cout, shows = [], [], []
for _, e in ev.iterrows():
    a = curve(ins, e) - base_curve(ins, e); b = curve(outs, e) - base_curve(outs, e)
    cin.append(a / (e.aud / 1000)); cout.append(b / (e.aud / 1000))
    pk_in = offs[int(np.argmax(a[:24]))] * 10; pk_out = offs[24 + int(np.argmax(b[24:]))] * 10
    shows.append({'d': e.date, 'title': str(e.title).split(',')[0].strip()[:40], 'start': f'{int(e.start):02d}:00', 'aud': int(e.aud),
                  'extraIn': int(max(a[:24].sum(), 0)), 'peakIn': pk_in, 'peakOut': pk_out, 'peakInCars': int(a[:24].max())})
cin = np.mean(cin, axis=0); cout = np.mean(cout, axis=0)
flow = {'offsets': [k * 10 for k in offs], 'inPer1000': [round(x, 2) for x in cin], 'outPer1000': [round(x, 2) for x in cout],
        'peakInMin': offs[int(np.argmax(cin[:24]))] * 10, 'peakOutMin': offs[24 + int(np.argmax(cout[24:]))] * 10,
        'shows': sorted(shows, key=lambda s: -s['aud'])[:15]}
pre = cin[:24]; cum = np.cumsum(pre) / max(pre.sum(), 1e-9)
flow['in50Min'] = offs[int(np.argmax(cum >= 0.5))] * 10  # 공연 전 추가 입차의 절반이 들어온 시각

# 공연 뒤 출차 → 1000명당 차량
end_out = cout[24:].clip(min=0).sum()
carsPer1000 = float(end_out)
exitRate10 = float(np.percentile(outs.values, 99.5))
car_share = min(carsPer1000 * 2.0 / 1000, 0.9)
subwayShare = round((1 - car_share) * 0.85, 3)

# ---------- 날씨 분석 ----------
nd = H[(~H.date.isin(evdays)) & DAY].copy()
nd['b'] = [M['base'][a][h] * M['monf'].get(m, 1) for a, h, m in zip(nd.dtyp, nd.h, nd.mon)]
nd['r'] = nd.occ / nd.b
dry = nd[nd.wet == 0].r.mean()
weather = {
    'rain': round(float(nd[nd.wet == 1].r.mean() / dry * 100), 1),
    'rain_hours': int((nd.wet == 1).sum()),
    'temp': [{'bin': TBN[int(k)], 'pct': round(float(g.r.mean() / dry * 100), 1), 'hours': int(len(g))} for k, g in nd.groupby('tbin')],
    'hum': [{'bin': ['40% 미만', '40~70%', '70~90%', '90% 이상'][int(k)], 'pct': round(float(g.r.mean() / dry * 100), 1), 'hours': int(len(g))} for k, g in nd.groupby('humbin')],
}
# 비 오는 날 공연일 추가 입차(관람객 1천 명당) 비교
def wet_day(d): return float(Hall[(Hall.date == d)].rain.sum()) >= 5
ev_w = [s for s in shows if wet_day(s['d'])]; ev_d = [s for s in shows if not wet_day(s['d'])]
weather['show_rain_extraIn_per1000'] = round(float(np.mean([s['extraIn'] / (s['aud'] / 1000) for s in ev_w])), 1) if ev_w else None
weather['show_dry_extraIn_per1000'] = round(float(np.mean([s['extraIn'] / (s['aud'] / 1000) for s in ev_d])), 1) if ev_d else None
weather['show_rain_days'] = len(ev_w)
# 풍향(16방위) 분포는 참고용
gate_ev = ok[ok.tin.dt.strftime('%Y-%m-%d').isin(set(ev.date))]
gate_in = (gate_ev.gin2.value_counts(normalize=True) * 100).round(1).head(7).to_dict()
gate_out = (gate_ev.gout2.value_counts(normalize=True) * 100).round(1).head(7).to_dict()

daily = H.groupby('date').agg(maxOcc=('occ', 'max'), aud=('aud', 'max')).reset_index()
top = daily.sort_values('maxOcc', ascending=False).head(10)

model = {
    'cap': round(cap), 'base': {k: [round(v, 1) for v in vs] for k, vs in M['base'].items()},
    'monf': {str(k): round(v, 3) for k, v in M['monf'].items()}, 'wetf': round(M['wetf'], 3),
    'tf': {str(k): round(v, 3) for k, v in M['tf'].items()}, 'tbins': TB,
    'eff': [round(v, 2) for v in M['eff']], 'effOffset': OFF, 'exitRate10': round(exitRate10, 1),
    'carsPer1000': round(carsPer1000, 1), 'subwayShare': subwayShare,
    'holidays': ['2026-12-25', '2027-01-01'],
    'topDays': [{'d': r.date, 'maxOcc': int(r.maxOcc), 'aud': int(r.aud)} for r in top.itertuples()],
    'flow': flow, 'weather': weather, 'gateIn': gate_in, 'gateOut': gate_out, 'valid': valid,
}
report = {
    'rows_total': int(len(df)), 'rows_used': int(len(ok)), 'valid_days': len(VALID), 'event_days': len(evdays), 'event_days_valid': len(ev),
    'month_rows': {int(k): int(v) for k, v in month_rows.items()}, 'valid': valid, 'cap': model['cap'],
    'exitRate10': model['exitRate10'], 'carsPer1000': model['carsPer1000'], 'car_share': round(car_share, 3),
    'wetf': model['wetf'], 'tf': model['tf'], 'monf': model['monf'], 'flow_peakInMin': flow['peakInMin'], 'flow_peakOutMin': flow['peakOutMin'],
    'flow_in50Min': flow['in50Min'], 'weather': weather, 'gate_in': gate_in, 'gate_out': gate_out,
    'event_day_peak_mean': round(float(daily[daily.date.isin(evdays)].maxOcc.mean())),
    'nonevent_day_peak_mean': round(float(daily[~daily.date.isin(evdays)].maxOcc.mean())),
}
json.dump(model, open('model.json', 'w', encoding='utf8'), ensure_ascii=False)
json.dump(report, open('report.json', 'w', encoding='utf8'), ensure_ascii=False, indent=1, default=str)
print(json.dumps({k: report[k] for k in ['rows_total', 'valid_days', 'event_days_valid', 'valid', 'carsPer1000', 'exitRate10', 'wetf', 'tf', 'flow_peakInMin', 'flow_peakOutMin', 'flow_in50Min', 'weather', 'gate_in', 'gate_out']}, ensure_ascii=False, default=str))
