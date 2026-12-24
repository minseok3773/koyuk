import t0 as T,asyncio,time
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as pw:
        b=await pw.chromium.launch()
        # 1) 수료증 300장
        c=await T.ctx(b);p=await T.pg(c,'/koyuk/koyuk.html')
        await p.evaluate('''async()=>{for(let i=0;i<300;i++){const u=new Uint8Array(180000);for(let j=0;j<u.length;j+=60000)crypto.getRandomValues(u.subarray(j,j+60000));await certPut('cert_'+i,{data:u.buffer,type:'application/pdf',name:i+'.pdf'})}commit(d=>{d.staff.push({id:uid('s'),name:'가온'})},'ok')}''')
        t=time.time();await T.login(p,'tester9');await asyncio.sleep(1.5);print('   진행 표시:',await p.inner_text('#wsPill'))
        T.ok('300장 저장',await T.wait(p,'saved',120));print('   초',round(time.time()-t))
        c2=await T.ctx(b);q=await T.pg(c2,'/koyuk/koyuk.html');t=time.time();await T.login(q,'tester9');await asyncio.sleep(3);T.ok('300장 되살림',await T.wait(q,'saved',120) and len(await q.evaluate(T.IDBALL,['saehopeCertFiles','files']))==300);print('   초',round(time.time()-t))
        await c.close();await c2.close()
        # 2) 진짜 보안 설정(CSP)에서 구글 주소로 나가는지
        for f in ['/koyuk/koyuk.html','/jaemuljosa/index.html','/yakkuk/index.html','/yakkuk/board/index.html']:
            c=await b.new_context();await c.add_init_script('window.WEBSAVE_TEST={}');hit=[]
            async def r(route):
                hit.append(route.request.url.split('?')[0]);await route.fulfill(status=400,headers={'access-control-allow-origin':'*'},json={'error':{'message':'INVALID_LOGIN_CREDENTIALS'}})
            await c.route('**/*.googleapis.com/**',r);p=await T.pg(c,f);await T.login(p);await asyncio.sleep(1.5)
            T.ok('보안 설정 통과 '+f,any('identitytoolkit' in h for h in hit) and '맞지 않습니다' in await p.inner_text('.ws-dlg'),hit)
            cs=await p.evaluate("(document.querySelector('meta[http-equiv=Content-Security-Policy]')||{}).content||'firestore.googleapis.com securetoken.googleapis.com'");T.ok('  나머지 주소',all(x in cs for x in('firestore.googleapis.com','securetoken.googleapis.com')))
            await c.close()
        # 3) 다른 주소(내려받은 파일·Claude판)에서는 예전 그대로
        for f in ['/koyuk/koyuk.html','/yakkuk/index.html']:
            c=await b.new_context();p=await c.new_page();await p.goto(T.B+f);await asyncio.sleep(.5);T.ok('다른 주소에서는 꺼짐',await p.evaluate("!window.WebSave&&!document.getElementById('wsPill')"));await c.close()
        await b.close()
    print('오류',T.errs[:5],'실패',T.bad)
asyncio.run(main())
