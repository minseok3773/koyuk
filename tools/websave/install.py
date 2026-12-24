"""websave.js를 각 프로그램 html에 넣는다(이미 있으면 바꾼다)."""
import re,sys
H='/home/claude/'
js=open(H+'websave/websave.js',encoding='utf-8').read()
G='https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://firestore.googleapis.com'
APPS={
'koyuk/koyuk.html':("""{app:'koyuk',title:'직원교육관리',slot:'body>header .brand',bar:'body>header',
 ls:['saehopeEducationManagerV3','saehopeEducationManagerV3_legacyOriginal','saehopeEducationManager'],
 idb:[{name:'saehopeCertFiles',version:1,stores:['files'],up:db=>{db.createObjectStore('files')}}]}""",("connect-src blob: data:","connect-src blob: data: "+G)),
'jaemuljosa/index.html':("""{app:'jaemuljosa',title:'재물조사 비품 목록',slot:'main>header .actions',bar:'main>header',
 ls:['lightcraft.inventory.remaining-labels'],
 blank:(k,v)=>{try{const x=JSON.parse(v);return !x||(!x.codes.length&&!String(x.draft||'').trim())}catch(e){return false}},
 idb:[{name:'재물조사-비품사진',version:1,stores:['cards','settings'],up:db=>{db.createObjectStore('cards',{autoIncrement:true}).createIndex('number','key',{unique:true});db.createObjectStore('settings')}}]}""",("connect-src https://cdn.jsdelivr.net","connect-src https://cdn.jsdelivr.net "+G)),
'yakkuk/index.html':("""{app:'yakkuk',title:'약국이',slot:'.wrap>header .top-actions',bar:'.wrap>header',
 ls:['yakkuk.members.v1','yakkuk.wrong.v1','yakkuk.members.v1.backup'],minor:['yakkuk.members.v1.backup'],
 blank:(k,v)=>{if(k.endsWith('.backup'))return !v;try{return !JSON.parse(v).list.length}catch(e){return false}},
 idb:[{name:'yakkuk-photos',version:1,stores:['p'],up:db=>{db.createObjectStore('p')}}]}""",None),
'yakkuk/board/index.html':("""{app:'yakkuk-board',title:'약국이 현황판',slot:'.wrap>header .top-actions',bar:'.wrap>header',
 ls:['yakkuk.board.v1'],
 blank:(k,v)=>{try{const x=JSON.parse(v);return !x.members.length&&!Object.keys(x.logs||{}).length}catch(e){return false}}}""",None)}
for f,(cfg,csp) in APPS.items():
    s=open(H+f,encoding='utf-8',newline='').read()
    s=re.sub(r'<!-- websave-begin -->.*?<!-- websave-end -->\n?','',s,flags=re.S)
    if csp and csp[1] not in s:
        assert s.count(csp[0])==1,(f,s.count(csp[0])); s=s.replace(*csp)
    i=s.index('</head>')
    s=s[:i]+'<!-- websave-begin --><script>\nwindow.WEBSAVE_CONFIG='+cfg+';\n'+js+'</script><!-- websave-end -->\n'+s[i:]
    open(H+f,'w',encoding='utf-8',newline='').write(s);print(f,len(s))
