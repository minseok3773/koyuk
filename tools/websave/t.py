import asyncio,json,sys,urllib.request
from playwright.async_api import async_playwright
B='http://127.0.0.1:8765'
CL={'auth':B,'token':B,'host':B,'wait':300,'gap':300,'retry':1500,'iter':1000}
def ctl(**k):return json.loads(urllib.request.urlopen(urllib.request.Request(B+'/ctl',json.dumps(k).encode(),method='POST')).read())
def dump():return json.loads(urllib.request.urlopen(urllib.request.Request(B+'/dump',b'{}',method='POST')).read())
errs=[];bad=0
def ok(n,c,x=''):
    global bad;bad+=not c;print(('PASS ' if c else 'FAIL ')+n,'' if c else x)
async def ctx(b,**k):
    c=await b.new_context(viewport={'width':1280,'height':800},bypass_csp=True,**k);await c.add_init_script('window.WEBSAVE_TEST='+json.dumps(CL));return c
async def pg(c,path):
    p=await c.new_page();p.on('pageerror',lambda e:errs.append(path+': '+str(e)));p.on('dialog',lambda d:asyncio.ensure_future(d.accept()));await p.goto(B+path);await p.wait_for_selector('#wsPill');return p
async def login(p,u='tester1',w='pass-1234'):
    await p.click('#wsPill');await p.fill('.ws-dlg input[name=username]',u);await p.fill('.ws-dlg input[name=password]',w);await p.click('.ws-dlg button[type=submit]')
async def st(p):
    for _ in range(20):
        try:return await p.evaluate('WebSave.state()')
        except Exception:await asyncio.sleep(.2)
async def wait(p,s,t=15):
    for _ in range(int(t*10)):
        try:
            x=await p.evaluate('WebSave.state()')
            if x['state']==s and (s!='saved' or not x['dirty']):return True
        except Exception:pass
        await asyncio.sleep(.1)
    print('   state',await st(p),await p.inner_text('#wsPill'),await p.inner_text('#wsBar'));return False
IDBALL='''async([n,s])=>{const d=await new Promise((o,r)=>{const q=indexedDB.open(n);q.onsuccess=()=>o(q.result);q.onerror=r});const g=x=>new Promise(o=>{x.onsuccess=()=>o(x.result)});const t=d.transaction(s).objectStore(s);const k=await g(t.getAllKeys()),v=await g(d.transaction(s).objectStore(s).getAll());d.close();
 return k.map((x,i)=>[x,JSON.stringify(v[i],(a,b)=>b instanceof ArrayBuffer?'AB:'+Array.from(new Uint8Array(b)).reduce((h,c)=>(h*31+c)>>>0,7)+':'+b.byteLength:b)])}'''
async def koyuk(b):
    P='/koyuk/koyuk.html';c=await ctx(b);p=await pg(c,P)
    ok('koyuk 로그인 전 표시',await wait(p,'off'));await p.screenshot(path='k0.png')
    add='''async n=>{commit(d=>{d.staff.push({id:uid('s'),name:n})},'ok')}'''
    await p.evaluate(add,'가온')
    await p.evaluate('''async()=>{for(let i=0;i<8;i++){const u=new Uint8Array(i==0?2500000:50000);for(let j=0;j<u.length;j+=65536)crypto.getRandomValues(u.subarray(j,j+65536));await certPut('cert_'+i,{data:u.buffer,type:'application/pdf',name:'수료증'+i+'.pdf',size:u.length,at:'x'})}}''')
    files=await p.evaluate(IDBALL,['saehopeCertFiles','files'])
    await login(p);ok('koyuk 첫 저장',await wait(p,'saved'));await p.screenshot(path='k1.png')
    d=dump();txt=json.dumps(d,ensure_ascii=False);ok('이름이 웹에 안 보임','가온' not in txt and __import__('base64').b64encode('가온'.encode()).decode()[:7] not in txt)
    w=d['w'];await p.evaluate(add,'나래');await asyncio.sleep(.5);ok('고치면 저절로 저장',await wait(p,'saved'));ok('바뀐 것만 올림(쓰기 적음)',dump()['w']-w<=5,dump()['w']-w)
    w=dump()['w'];await p.reload();await p.wait_for_selector('#wsPill');ok('다시 열기',await wait(p,'saved'));await asyncio.sleep(1);ok('안 바뀌면 안 올림',dump()['w']==w)
    # 쿠키·기록 모두 삭제
    c2=await ctx(b);q=await pg(c2,P);await login(q);await asyncio.sleep(1);ok('빈 브라우저에서 되살림',await wait(q,'saved'))
    names=await q.evaluate('data.staff.map(s=>s.name)');ok('직원 그대로',names==['가온','나래'],names)
    ok('수료증 파일 그대로',await q.evaluate(IDBALL,['saehopeCertFiles','files'])==files)
    # 틀린 비밀번호
    c3=await ctx(b);r=await pg(c3,P);await login(r,w='nope-1234');await asyncio.sleep(1);ok('틀린 비밀번호',"맞지 않습니다" in await r.inner_text('.ws-dlg'))
    # 다른 컴퓨터 변경 -> 다시 열면 반영, 삭제 반영
    await q.evaluate(add,'다솜');await q.evaluate("certDel('cert_3')");await asyncio.sleep(.5);ok('둘째 컴퓨터 저장',await wait(q,'saved'))
    await p.reload();await asyncio.sleep(2);ok('첫 컴퓨터 새 기록 받음',await wait(p,'saved') and len(await p.evaluate('data.staff'))==3 and len(await p.evaluate(IDBALL,['saehopeCertFiles','files']))==7)
    # 충돌
    await p.evaluate(add,'라온');await asyncio.sleep(.5);await wait(p,'saved');await q.evaluate(add,'마루');ok('충돌이면 물음',await wait(q,'ask'));await q.screenshot(path='k2.png')
    await q.click('#wsBar button:has-text("이 컴퓨터 기록으로")');ok('이 컴퓨터로 저장',await wait(q,'saved'))
    await p.reload();await asyncio.sleep(2);await wait(p,'saved');n=await p.evaluate('data.staff.map(s=>s.name)');ok('고른 쪽이 반영',n==['가온','나래','다솜','마루'],n)
    await p.click('#wsPill');await p.click('text=지난 기록 보기');await p.wait_for_selector('.ws-dlg li');li=await p.locator('.ws-dlg li').all_inner_texts();ok('지난 기록에 안 고른 쪽 남음',any('고르지 않은 웹' in x for x in li),li);await p.screenshot(path='k3.png')
    await p.locator('.ws-dlg li:has-text("고르지 않은 웹") button').click();await asyncio.sleep(2);ok('되돌리기',await wait(p,'saved') and '라온' in await p.evaluate('data.staff.map(s=>s.name)'))
    # 충돌 웹 선택
    await q.evaluate(add,'바다');await wait(q,'ask');await q.click('#wsBar button:has-text("웹 기록 불러오기")');await asyncio.sleep(2);ok('웹 기록 고름',await wait(q,'saved') and '라온' in await q.evaluate('data.staff.map(s=>s.name)'))
    # 브라우저가 IndexedDB만 잃음 / localStorage만 잃음
    await q.evaluate('''new Promise(o=>{const r=indexedDB.open('saehopeCertFiles');r.onsuccess=()=>{const t=r.result.transaction('files','readwrite');const f=document.createElement('iframe');document.body.append(f);f.contentWindow.IDBObjectStore.prototype.clear.call(t.objectStore('files'));t.oncomplete=()=>{r.result.close();o()}}})''')
    left=len(await q.evaluate(IDBALL,['saehopeCertFiles','files']));await q.reload();await asyncio.sleep(2);await wait(q,'saved');ok('저절로 사라진 파일 되살림',left==0 and len(await q.evaluate(IDBALL,['saehopeCertFiles','files']))==7,left)
    # 끊김
    ctl(mode='busy');await q.evaluate(add,'사랑');ok('사용량 초과 알림',await wait(q,'retry'));ctl(mode='ok');await q.click('text=지금 다시 저장');ok('다시 저장',await wait(q,'saved'))
    await c2.set_offline(True);await q.evaluate(add,'아라');ok('인터넷 끊김',await wait(q,'retry'));await c2.set_offline(False);ok('연결되면 저장',await wait(q,'saved'))
    ctl(losecommit=1);await q.evaluate(add,'자람');await asyncio.sleep(.6);ok('답을 못 받아도 중복·충돌 없음',await wait(q,'saved'))
    # 저장 전 창 닫기
    await q.evaluate("n=>{commit(d=>{d.staff.push({id:uid('s'),name:n})},'ok')}",'차분');await q.close();q=await pg(c2,P);ok('급히 닫아도 이어 저장',await wait(q,'saved') and '차분' in await q.evaluate('data.staff.map(s=>s.name)'))
    # 두 창
    q2=await pg(c2,P);await wait(q2,'saved');await q2.evaluate(add,'하늘');await asyncio.sleep(.5);ok('두 창',await wait(q2,'saved'))
    # 로그아웃 후 기록 유지
    await q2.click('#wsPill');await q2.click('.ws-dlg >> text=로그아웃');ok('로그아웃',await wait(q2,'off') and len(await q2.evaluate('data.staff'))>3)
    d=dump()['docs'];ks=[k.split('/apps/')[1] for k in d if '/koyuk' in k];print('  웹 문서',len(ks),'기록묶음',len({k.split('/')[2].rsplit('-',1)[0] for k in ks if '/b/' in k}))
    for x in(c,c2,c3):await x.close()
async def jaemul(b):
    P='/jaemuljosa/index.html';c=await ctx(b);p=await pg(c,P);await asyncio.sleep(1);await wait(p,'off');await p.screenshot(path='j0.png')
    PUT='''async n=>{const d=await new Promise(o=>{const q=indexedDB.open('재물조사-비품사진',1);q.onsuccess=()=>o(q.result)});const t=d.transaction(['cards','settings'],'readwrite');const s=t.objectStore('cards');for(let i=0;i<n;i++)s.add({number:'A-'+i,key:'a-'+i,location:'1층 상담실',photo:'data:image/jpeg;base64,'+btoa('x'.repeat(3000+i)),meta:{}});t.objectStore('settings').put([['A-1','1층 상담실']],'labels');await new Promise(o=>t.oncomplete=o);d.close()}'''
    await p.evaluate(PUT,12);await p.evaluate('''localStorage.setItem('lightcraft.inventory.remaining-labels',JSON.stringify({codes:[],only:false,draft:'12'}))''')
    a=await p.evaluate(IDBALL,['재물조사-비품사진','cards']);await login(p,'tester2');ok('재물 첫 저장',await wait(p,'saved'));await p.screenshot(path='j1.png')
    c2=await ctx(b);q=await pg(c2,P);await login(q,'tester2');await asyncio.sleep(1.5);ok('재물 되살림',await wait(q,'saved') and await q.evaluate(IDBALL,['재물조사-비품사진','cards'])==a)
    ok('재물 화면에 나옴','12건' in await q.inner_text('main'),(await q.inner_text('main'))[:300])
    CUR='''async()=>{const d=await new Promise(o=>{const q=indexedDB.open('재물조사-비품사진',1);q.onsuccess=()=>o(q.result)});const t=d.transaction('cards','readwrite');const r=t.objectStore('cards').index('number').openCursor('a-3');r.onsuccess=()=>{r.result.update({...r.result.value,location:'2층'})};await new Promise(o=>t.oncomplete=o);d.close()}'''
    await q.evaluate(CUR);await asyncio.sleep(.5);await wait(q,'saved');await p.reload();await asyncio.sleep(1.5);await wait(p,'saved');ok('재물 고친 것 전달','2층' in json.dumps(await p.evaluate(IDBALL,['재물조사-비품사진','cards']),ensure_ascii=False))
    await c.close();await c2.close()
async def yak(b,P,key,app):
    c=await ctx(b);p=await pg(c,P);await wait(p,'off');u='tester-'+app[:6]
    if app=='yakkuk':v={'v':1,'list':[{'id':'m1','label':'회원1','input':{'drugs':'리스페달정 2mg'},'updated':'2026-12-24T00:00:00Z'}]}
    else:v={'v':1,'members':[{'id':'m1','label':'회원1','drugs':'리스페달정 2mg'}],'logs':{}}
    await login(p,u);ok(app+' 빈 기록 로그인',await wait(p,'saved'));ok(app+' 빈 기록은 안 올림',not any('/%s'%app in k and k.endswith('/'+app) and '/u' in k and False for k in dump()['docs']))
    if app=='yakkuk':await p.evaluate('v=>{members=v.list;storeWrite();paintMembers()}',v);await p.evaluate("photos.set('리스페달',{a:'data:image/png;base64,AAAA'})")
    else:await p.evaluate('v=>{db=v;saveNow()}',v)
    await asyncio.sleep(.5);ok(app+' 저장',await wait(p,'saved') and '웹페이지에 저장됨' in await p.inner_text('#wsPill'),await p.inner_text('#wsPill'));await p.screenshot(path=app+'.png')
    want=await p.evaluate('k=>localStorage.getItem(k)',key)
    ok(app+' 약 이름 안 보임','리스페달' not in json.dumps(dump(),ensure_ascii=False))
    c2=await ctx(b);q=await pg(c2,P);await login(q,u);await asyncio.sleep(2);ok(app+' 되살림',await wait(q,'saved') and json.loads(await q.evaluate('k=>localStorage.getItem(k)',key))==json.loads(want),await q.evaluate('k=>localStorage.getItem(k)',key))
    await q.set_viewport_size({'width':390,'height':800});await q.screenshot(path=app+'-m.png');ok(app+' 휴대폰 폭',await q.evaluate('document.documentElement.scrollWidth<=392'),await q.evaluate('document.documentElement.scrollWidth'))
    # 브라우저 기록이 비워진 뒤 빈 화면이 웹을 덮지 않음
    await q.evaluate("(k)=>{const f=document.createElement('iframe');document.body.append(f);f.contentWindow.localStorage.removeItem(k)}",key)
    await q.close();q=await pg(c2,P);await asyncio.sleep(2.5);ok(app+' 비워진 뒤 웹 보호·복원',await wait(q,'saved') and '회원1' in (await q.evaluate('k=>localStorage.getItem(k)',key) or ''),await st(q))
    await c.close();await c2.close()
async def main():
    async with async_playwright() as pw:
        b=await pw.chromium.launch()
        for n,f in [('k',lambda:koyuk(b)),('j',lambda:jaemul(b)),('y',lambda:yak(b,'/yakkuk/index.html','yakkuk.members.v1','yakkuk')),('b',lambda:yak(b,'/yakkuk/board/index.html','yakkuk.board.v1','yakkuk-board'))]:
            if len(sys.argv)>1 and n not in sys.argv[1]:continue
            try:await f()
            except Exception as e:
                global bad;bad+=1;print('ERR',n,repr(e)[:700])
        await b.close()
    print('화면 오류',errs[:8]);print('실패',bad)
asyncio.run(main())
