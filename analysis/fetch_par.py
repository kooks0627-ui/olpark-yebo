import json,urllib.request,time,csv,os,re,threading,queue
K=open('.env.local').read().split('KSPONCO_INOUT_KEY=')[1].split()[0]
N=10000; pages=242
pat=re.compile(r'입구:([^,]*), 입차시간:([^,]*), 출구:([^,]*), 출차시간:(.*)')
q=queue.Queue()
for p in range(1,pages+1):
    if not os.path.exists(f'inout/p{p:03d}.csv'): q.put(p)
lock=threading.Lock(); last=[0.0]
def gate():
    with lock:
        w=last[0]+7-time.time()
        if w>0: time.sleep(w)
        last[0]=time.time()
def work():
    while True:
        try: p=q.get_nowait()
        except queue.Empty: return
        fn=f'inout/p{p:03d}.csv'
        for t in range(12):
            gate(); t0=time.time()
            try:
                req=urllib.request.Request(f'https://api.kcisa.kr/openapi/API_CPM_008/request?serviceKey={K}&numOfRows={N}&pageNo={p}',headers={'Accept':'application/json'})
                items=json.loads(urllib.request.urlopen(req,timeout=170).read())['response']['body']['items']['item']; break
            except Exception as e:
                print(p,'retry',str(e)[:60],flush=True); time.sleep(3)
        else:
            print(p,'FAILED',flush=True); continue
        with open(fn+'.tmp','w',newline='',encoding='utf-8') as f:
            w=csv.writer(f)
            for it in items:
                m=pat.match(it.get('DESCRIPTION') or '')
                w.writerow([it['LOCAL_ID'],*[x.strip() for x in m.groups()]] if m else [it['LOCAL_ID'],'',it['ISSUED_DATE'],'',''])
        os.replace(fn+'.tmp',fn); print(p,len(items),round(time.time()-t0,1),flush=True)
ts=[threading.Thread(target=work) for _ in range(6)]
[t.start() for t in ts]; [t.join() for t in ts]
print('DONE',flush=True)
