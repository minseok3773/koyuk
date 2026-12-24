/* 웹 저장(websave) 1.0 — 2026-12-24 사용자 요청: "웹에 영구적으로 저장되도록 만들어줘", "당번노트처럼 하면 좋을거같아"
   - 기록이 바뀌면 저절로 잠가서(AES-GCM) 사용자의 Firebase(bok-mu, 복무상황부·당번노트와 같은 아이디)에 저장한다.
   - 프로그램 코드는 그대로 두고, 프로그램이 쓰는 localStorage 열쇠와 IndexedDB 저장소의 바뀐 것만 따라가며 옮긴다.
   - 자리: users/<uid>/apps/websave = 비밀번호로 감싼 기록 열쇠(모든 프로그램 공용)
           users/<uid>/apps/<app> = 지금 기록 번호(gen)와 지난 기록 목록, 그 아래 b/<gen>-<조각> 기록, f/<내용표>-<조각> 파일
   - 지키는 것: 사람이 지운 기록(지움이 적힌 것)만 웹에서도 뺀다. 저절로 사라진 기록은 웹에서 되살린다.
     빈 브라우저는 웹 기록을 덮지 않는다. 두 컴퓨터가 따로 고쳤으면 덮지 않고 묻고, 고르지 않은 쪽도 지난 기록에 남긴다.
     날마다 처음 고치기 전 기록을 14일치 남긴다.
   - 로그인 방법(아이디→메일 꼴, 비밀번호 섞기)은 복무상황부와 글자까지 같아야 한다. 바꾸지 말 것.
   - 원본은 이 파일 하나이고 직원교육관리·재물조사·약국이·약국이 현황판의 html 안에 같은 글로 들어간다. */
(function(){
'use strict';
const CFG=window.WEBSAVE_CONFIG,TEST=window.WEBSAVE_TEST;
if(!CFG||window.claude||!(TEST||location.hostname==='minseok3773.github.io'))return;
const CLOUD=Object.assign({project:'bok-mu',key:'AIzaSyA4LQFEuvTI5kN91dDMBDvy5Hm73IFLekk',auth:'https://identitytoolkit.googleapis.com',token:'https://securetoken.googleapis.com',host:'https://firestore.googleapis.com',wait:3000,gap:10000,retry:20000,iter:600000,part:800*1024},TEST||{});
const APP=CFG.app,ROOT=`projects/${CLOUD.project}/databases/(default)/documents`,DOMAIN='@id.bokmu.invalid';
const LOGIN='websave.login',DIRTY='websave.'+APP+'.dirty',NOTE='websave.'+APP+'.note';
const LS=window.localStorage,sSet=Storage.prototype.setItem,sDel=Storage.prototype.removeItem,sClear=Storage.prototype.clear;
const rawSet=(k,v)=>sSet.call(LS,k,v),rawDel=k=>sDel.call(LS,k);
const fail=(code,why='')=>{throw {code,why}};
const te=new TextEncoder(),td=new TextDecoder();
const b64=a=>{let r='';for(let i=0;i<a.length;i+=32768)r+=String.fromCharCode.apply(null,a.subarray(i,i+32768));return btoa(r)};
const un64=t=>{const s=atob(String(t).replace(/-/g,'+').replace(/_/g,'/')),a=new Uint8Array(s.length);for(let i=0;i<s.length;i++)a[i]=s.charCodeAt(i);return a};
const hex=a=>Array.from(a,x=>x.toString(16).padStart(2,'0')).join('');
const rnd=n=>crypto.getRandomValues(new Uint8Array(n));
const lsJson=k=>{try{return JSON.parse(LS.getItem(k)||'null')}catch(e){return null}};
const isBlank=(k,v)=>v===null||v===undefined||(CFG.blank?!!CFG.blank(k,v):false);
const trackedDb=new Map((CFG.idb||[]).map(d=>[d.name,d]));
const clock=t=>{const d=new Date(t),p=n=>String(n).padStart(2,'0');return (d.getMonth()+1)+'/'+d.getDate()+' '+p(d.getHours())+':'+p(d.getMinutes())};
const dayOf=t=>{const d=new Date(t);return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')};

/* ---------- 바뀐 것 적어 두기 ---------- */
let frozen=false,memDirty=null,seq=0;
const getDirty=()=>memDirty||lsJson(DIRTY)||{};
const putDirty=d=>{try{if(Object.keys(d).length)rawSet(DIRTY,JSON.stringify(d));else rawDel(DIRTY);memDirty=null}catch(e){memDirty=d}};
function mark(id,op){const d=getDirty();d[id]=[op,Date.now()+'.'+(++seq)+'.'+Math.random().toString(36).slice(2,6)];putDirty(d);later()}
Storage.prototype.setItem=function(k,v){
  if(this!==LS||!CFG.ls.includes(String(k)))return sSet.call(this,k,v);
  if(frozen)return;
  const old=LS.getItem(k);sSet.call(this,k,v);
  if(old!==String(v)&&!(isBlank(k,old)&&isBlank(k,String(v))))mark('L|'+k,'put');
};
Storage.prototype.removeItem=function(k){
  if(this!==LS||!CFG.ls.includes(String(k)))return sDel.call(this,k);
  if(frozen)return;
  const had=LS.getItem(k)!==null;sDel.call(this,k);if(had)mark('L|'+k,'del');
};
const oP=IDBObjectStore.prototype,cP=IDBCursor.prototype,orig={put:oP.put,add:oP.add,del:oP.delete,clear:oP.clear,cu:cP.update,cd:cP.delete};
const watch=st=>{const d=trackedDb.get(st.transaction.db.name);return !!d&&d.stores.includes(st.name)};
const idOf=(store,key)=>'D|'+store+'|'+JSON.stringify(key);
const halt=()=>{throw new DOMException('새 기록을 불러오는 중입니다.','AbortError')};
for(const [name,fn] of [['put',orig.put],['add',orig.add]])oP[name]=function(v,...k){
  if(!watch(this))return fn.call(this,v,...k);
  if(frozen)halt();
  const r=fn.call(this,v,...k),s=this.name;
  if(k.length&&k[0]!==undefined)mark(idOf(s,k[0]),'put');else r.addEventListener('success',()=>mark(idOf(s,r.result),'put'));
  return r;
};
oP.delete=function(k){if(watch(this)){if(frozen)halt();if(k instanceof IDBKeyRange)mark('C|'+this.name,'del');else mark(idOf(this.name,k),'del')}return orig.del.call(this,k)};
oP.clear=function(){if(watch(this)){if(frozen)halt();mark('C|'+this.name,'del')}return orig.clear.call(this)};
const curStore=c=>c.source instanceof IDBIndex?c.source.objectStore:c.source;
cP.update=function(v){const s=curStore(this);if(watch(s)){if(frozen)halt();mark(idOf(s.name,this.primaryKey),'put')}return orig.cu.call(this,v)};
cP.delete=function(){const s=curStore(this);if(watch(s)){if(frozen)halt();mark(idOf(s.name,this.primaryKey),'del')}return orig.cd.call(this)};

/* ---------- 이 브라우저의 저장소 ---------- */
const rq=r=>new Promise((ok,no)=>{r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error)});
const txEnd=t=>new Promise((ok,no)=>{t.oncomplete=()=>ok();t.onabort=t.onerror=()=>no(t.error||new Error('저장소 오류'))});
let kvP=null;
const kvDb=()=>kvP||(kvP=new Promise((ok,no)=>{const r=indexedDB.open('websave',1);r.onupgradeneeded=()=>r.result.createObjectStore('kv');r.onsuccess=()=>ok(r.result);r.onerror=()=>{kvP=null;no(r.error)}}));
const kvGet=async k=>rq((await kvDb()).transaction('kv').objectStore('kv').get(k));
const kvSet=async(k,v)=>{const t=(await kvDb()).transaction('kv','readwrite'),s=t.objectStore('kv');if(v===null)s.delete(k);else s.put(v,k);return txEnd(t)};
const appDb=d=>new Promise((ok,no)=>{const r=indexedDB.open(d.name,d.version);r.onupgradeneeded=()=>d.up(r.result);r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error);r.onblocked=()=>no(new Error('blocked'))});
async function withDb(d,fn){const db=await appDb(d);try{return await fn(db)}finally{db.close()}}
async function localIds(){
  const out=new Map();
  for(const d of CFG.idb||[])await withDb(d,async db=>{for(const s of d.stores)for(const k of await rq(db.transaction(s).objectStore(s).getAllKeys()))out.set(idOf(s,k),{d,s,k})});
  return out;
}
const localLs=()=>{const o={};for(const k of CFG.ls){const v=LS.getItem(k);if(v!==null)o[k]=v}return o};
const lsHas=ls=>Object.entries(ls).some(([k,v])=>!isBlank(k,v)&&!(CFG.minor||[]).includes(k));

/* ---------- 묶기·잠그기 ---------- */
async function pack(v){
  const bins=[];
  const w=async x=>{
    if(x===undefined)return {$:'u'};
    if(x===null||typeof x!=='object')return typeof x==='number'&&!Number.isFinite(x)?{$:'n',v:String(x)}:x;
    if(x instanceof ArrayBuffer)return {$:'b',i:bins.push(new Uint8Array(x))-1};
    if(ArrayBuffer.isView(x))return {$:'t',c:x.constructor.name,i:bins.push(new Uint8Array(x.buffer,x.byteOffset,x.byteLength))-1};
    if(x instanceof Blob)return {$:'f',i:bins.push(new Uint8Array(await x.arrayBuffer()))-1,t:x.type,n:x instanceof File?x.name:null};
    if(x instanceof Date)return {$:'d',v:x.getTime()};
    if(Array.isArray(x)){const a=[];for(const y of x)a.push(await w(y));return a}
    if(x instanceof Map||x instanceof Set)fail('type');
    const o={};for(const k of Object.keys(x))o[k]=await w(x[k]);
    return '$' in x?{$:'o',v:o}:o;
  };
  const j=te.encode(JSON.stringify({v:await w(v),z:bins.map(b=>b.length)}));
  const out=new Uint8Array(4+j.length+bins.reduce((n,b)=>n+b.length,0));
  new DataView(out.buffer).setUint32(0,j.length);out.set(j,4);let p=4+j.length;for(const b of bins){out.set(b,p);p+=b.length}
  return out;
}
function unpack(a){
  const n=new DataView(a.buffer,a.byteOffset).getUint32(0),h=JSON.parse(td.decode(a.subarray(4,4+n)));let p=4+n;const bins=h.z.map(l=>{const b=a.slice(p,p+l);p+=l;return b});
  const obj=o=>{const r={};for(const k of Object.keys(o))r[k]=u(o[k]);return r};
  const u=x=>{
    if(x===null||typeof x!=='object')return x;if(Array.isArray(x))return x.map(u);
    if(!('$' in x))return obj(x);
    switch(x.$){case 'u':return undefined;case 'n':return Number(x.v);case 'b':return bins[x.i].buffer;case 't':return x.c==='DataView'?new DataView(bins[x.i].buffer):new window[x.c](bins[x.i].buffer);case 'd':return new Date(x.v);case 'o':return obj(x.v);
      case 'f':return x.n===null?new Blob([bins[x.i]],{type:x.t}):new File([bins[x.i]],x.n,{type:x.t})}
    fail('broken');
  };
  return u(h.v);
}
const pipe=async(a,s)=>new Uint8Array(await new Response(new Blob([a]).stream().pipeThrough(s)).arrayBuffer());
let KEY=null; /* {uid,kid,key} 꺼낼 수 없는 열쇠 */
async function seal(a){
  const z=await pipe(a,new CompressionStream('gzip')),use=z.length<a.length*.97?z:a,iv=rnd(12),plain=new Uint8Array(use.length+1);
  plain[0]=use===z?1:0;plain.set(use,1);
  const c=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv},KEY.key,plain)),out=new Uint8Array(12+c.length);out.set(iv);out.set(c,12);return out;
}
async function open(a){
  let p;try{p=new Uint8Array(await crypto.subtle.decrypt({name:'AES-GCM',iv:a.subarray(0,12)},KEY.key,a.subarray(12)))}catch(e){fail('broken')}
  return p[0]?pipe(p.subarray(1),new DecompressionStream('gzip')):p.slice(1);
}
const hashOf=async a=>{const k=te.encode(KEY.kid+'|'),b=new Uint8Array(k.length+a.length);b.set(k);b.set(a,k.length);return hex(new Uint8Array(await crypto.subtle.digest('SHA-256',b))).slice(0,40)};
const stretch=async(pw,salt,n)=>new Uint8Array(await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt,iterations:n},await crypto.subtle.importKey('raw',te.encode(pw),'PBKDF2',false,['deriveBits']),256));

/* ---------- 로그인·웹 ---------- */
const emailOf=v=>{const s=String(v||'').trim().toLowerCase();return s.includes('@')?(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)?s:''):(/^[a-z0-9][a-z0-9._-]{3,19}$/.test(s)?s+DOMAIN:'')};
const nameOf=e=>String(e||'').endsWith(DOMAIN)?e.slice(0,-DOMAIN.length):String(e||'');
let me=null,tok='',till=0,renewing=null;
async function desk(url,init){
  let r,j;try{r=await fetch(`${url}?key=${CLOUD.key}`,{method:'POST',cache:'no-store',signal:AbortSignal.timeout(20000),...init});j=await r.json()}catch(e){fail('net')}
  if(r.ok)return j;
  const why=(String(j&&j.error&&j.error.message||'').match(/^[A-Z_]+/)||[''])[0];
  fail(/^(INVALID_(LOGIN_CREDENTIALS|PASSWORD|EMAIL|REFRESH_TOKEN|GRANT|ID_TOKEN)|EMAIL_NOT_FOUND|USER_(NOT_FOUND|DISABLED)|TOKEN_EXPIRED|MISSING_REFRESH_TOKEN|TOO_MANY_ATTEMPTS)/.test(why)?'signin':'net',why);
}
const setTok=(t,sec)=>{tok=t;till=Date.now()+(Number(sec)||3600)*1000-300000};
async function signIn(email,pw){
  const ask=password=>desk(CLOUD.auth+'/v1/accounts:signInWithPassword',{headers:{'content-type':'application/json'},body:JSON.stringify({email,password,returnSecureToken:true})});
  let j;try{j=await ask('bk1.'+b64(await stretch(pw,te.encode('bokmu-auth|'+email),100000)).replace(/=+$/,''))}
  catch(e){if(email.endsWith(DOMAIN)||!/^INVALID_(LOGIN|PASS)/.test(e&&e.why))throw e;try{j=await ask(pw)}catch(x){throw e}}
  me={id:nameOf(email),email,uid:j.localId,rt:j.refreshToken};setTok(j.idToken,j.expiresIn);
}
async function renew(){
  const who=me,j=await desk(CLOUD.token+'/v1/token',{body:new URLSearchParams({grant_type:'refresh_token',refresh_token:who.rt})});
  if(me!==who||(j.user_id&&j.user_id!==me.uid))fail('signin');
  setTok(j.id_token,j.expires_in);if(j.refresh_token)me.rt=j.refresh_token;return tok;
}
const idTok=again=>tok&&!again&&Date.now()<till?Promise.resolve(tok):(renewing||(renewing=renew().finally(()=>{renewing=null})));
async function fs(path,body,again){
  let r,j;const t=await idTok(again);
  try{r=await fetch(`${CLOUD.host}/v1/${ROOT}${path}`,{cache:'no-store',signal:AbortSignal.timeout(90000),headers:{authorization:'Bearer '+t,...(body?{'content-type':'application/json'}:{})},...(body?{method:'POST',body:JSON.stringify(body)}:{})});j=await r.json()}catch(e){fail('net')}
  if(r.ok)return j;
  const err=(Array.isArray(j)?j[0]:j)?.error||{};
  if(r.status===401)return again?fail('signin'):fs(path,body,true);
  if(r.status===404&&!body)return null;
  fail(err.status==='ALREADY_EXISTS'||err.status==='FAILED_PRECONDITION'||r.status===409?'conflict':r.status===403?'denied':r.status===429?'busy':'net');
}
const base=()=>`/users/${me.uid}/apps/${APP}`,vault=()=>`/users/${me.uid}/apps/websave`;
const F={s:v=>({stringValue:v}),i:v=>({integerValue:String(v)}),b:v=>({bytesValue:b64(v)})};
const G=f=>f===undefined?undefined:f.stringValue!==undefined?f.stringValue:f.integerValue!==undefined?Number(f.integerValue):f.bytesValue!==undefined?un64(f.bytesValue):undefined;
const wr=(path,fields,cond)=>({update:{name:ROOT+path,fields},...(cond?{currentDocument:cond}:{})});
const commit=writes=>fs(':commit',{writes});
async function each(list,n,fn){let i=0,err=null;await Promise.all(Array.from({length:Math.min(n,list.length)},async()=>{while(i<list.length&&!err){const x=list[i++];try{await fn(x)}catch(e){err=err||e}}}));if(err)throw err}
async function upParts(dir,name,a){const n=Math.max(1,Math.ceil(a.length/CLOUD.part));for(let i=0;i<n;i++)await commit([wr(`${base()}/${dir}/${name}-${i}`,{d:F.b(a.subarray(i*CLOUD.part,(i+1)*CLOUD.part))})]);return n}
async function downParts(dir,name,n){const a=[];let len=0;for(let i=0;i<n;i++){const d=await fs(`${base()}/${dir}/${name}-${i}`);if(!d||!d.fields||!d.fields.d)fail('broken');const p=G(d.fields.d);a.push(p);len+=p.length}const o=new Uint8Array(len);let p=0;for(const x of a){o.set(x,p);p+=x.length}return o}
const delParts=async names=>{for(let i=0;i<names.length;i+=200)await commit(names.slice(i,i+200).map(n=>({delete:ROOT+base()+'/'+n})))};

/* 기록 열쇠: 처음 한 번 만들고 비밀번호로 감싸 웹에 둔다 */
async function wrapDoc(raw,kid,pw,ut){
  const salt=rnd(16),iv=rnd(12),k=await crypto.subtle.importKey('raw',await stretch(pw,salt,CLOUD.iter),'AES-GCM',false,['encrypt']);
  const c=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv},k,raw)),w=new Uint8Array(12+c.length);w.set(iv);w.set(c,12);
  await commit([wr(vault(),{v:F.i(1),kid:F.s(kid),salt:F.b(salt),iter:F.i(CLOUD.iter),wrap:F.b(w),about:F.s('기록을 여는 열쇠예요. 지우면 웹에 저장한 기록을 아무도 열 수 없어요.')},ut?{updateTime:ut}:{exists:false})]);
}
async function unlock(pw,oldPw){
  for(let n=0;n<3;n++){
    const d=await fs(vault());let raw,kid;
    if(!d){raw=rnd(32);kid=hex(rnd(6));try{await wrapDoc(raw,kid,pw)}catch(e){if(e&&e.code==='conflict')continue;throw e}}
    else{
      kid=G(d.fields.kid);const w=G(d.fields.wrap),k=await crypto.subtle.importKey('raw',await stretch(oldPw||pw,G(d.fields.salt),G(d.fields.iter)),'AES-GCM',false,['decrypt']);
      try{raw=new Uint8Array(await crypto.subtle.decrypt({name:'AES-GCM',iv:w.subarray(0,12)},k,w.subarray(12)))}catch(e){fail('locked')}
      if(oldPw)await wrapDoc(raw,kid,pw,d.updateTime);
    }
    KEY={uid:me.uid,kid,key:await crypto.subtle.importKey('raw',raw,'AES-GCM',false,['encrypt','decrypt'])};
    await kvSet('key',KEY);return;
  }
  fail('net');
}

/* ---------- 웹 기록 읽기·쓰기 ---------- */
async function remote(){
  const d=await fs(base());if(!d)return null;
  const f=d.fields;if(G(f.v)!==1||G(f.kid)!==KEY.kid)fail('broken');
  return {ut:d.updateTime,rev:G(f.rev),gen:G(f.gen),np:G(f.np),at:G(f.at),n:G(f.n),hist:JSON.parse(td.decode(await open(G(f.hist))))};
}
const bodyOf=async(gen,np)=>JSON.parse(td.decode(await open(await downParts('b',gen,np))));
async function setMain(cur,hist,ut){
  const j=await commit([wr(base(),{v:F.i(1),kid:F.s(KEY.kid),rev:F.i(cur.rev),gen:F.s(cur.gen),np:F.i(cur.np),at:F.s(cur.at),n:F.i(cur.n),hist:F.b(await seal(te.encode(JSON.stringify(hist)))),about:F.s(CFG.title+' 기록이에요. 지우면 되살릴 수 없어요.')},ut?{updateTime:ut}:{exists:false})]);
  return j.writeResults[0].updateTime||j.commitTime;
}
/* 지난 기록 줄이기: 날마다 하나씩 14일, 고르지 않은 쪽 기록은 따로 5개 */
function trim(hist){const days=hist.filter(h=>!h.why).slice(-14),side=hist.filter(h=>h.why).slice(-5);return hist.filter(h=>days.includes(h)||side.includes(h))}
const filesOf=body=>[...new Map(body.files.map(([,h,p])=>[h,p]))];
async function sweep(before,cur,hist){
  const gens=new Set([cur.gen,...hist.map(h=>h.gen)]),keep=new Set(cur.files.map(x=>x[0]));for(const h of hist)for(const x of h.files)keep.add(x[0]);
  const out=[],seen=new Set();
  for(const h of before){if(!gens.has(h.gen))for(let i=0;i<h.np;i++)out.push(`b/${h.gen}-${i}`);for(const [x,p] of h.files)if(!keep.has(x)&&!seen.has(x)){seen.add(x);for(let i=0;i<p;i++)out.push(`f/${x}-${i}`)}}
  try{await delParts(out)}catch(e){}
  return keep;
}

/* 지금 브라우저 기록을 웹에 올릴 모양으로(파일은 바뀐 것만 올림) */
async function upload(st,dirty,known){
  const ls=localLs(),ids=await localIds(),files=[],todo=[];
  for(const [id,x] of ids){const o=st&&st.files[id];if(o&&!dirty[id]&&known.has(o[0]))files.push([id,o[0],o[1]]);else todo.push([id,x])}
  let done=0;
  await each(todo,3,async([id,x])=>{
    const v=await withDb(x.d,db=>rq(db.transaction(x.s).objectStore(x.s).get(x.k)));
    if(v!==undefined){
      const a=await pack(v),h=await hashOf(a);let p=known.get(h);
      if(!p){p=await upParts('f',h,await seal(a));known.set(h,p);if(todo.length>5)await kvSet('up:'+APP+':'+me.uid,known).catch(()=>{})}
      files.push([id,h,p]);
    }
    done++;if(todo.length>5)paint('saving',`저장하는 중… ${done}/${todo.length}`);
  });
  files.sort((a,b)=>a[0]<b[0]?-1:1);
  const gen=Date.now().toString(36)+hex(rnd(5)),body={ls,files};
  const np=await upParts('b',gen,await seal(te.encode(JSON.stringify(body))));
  return {gen,np,body,n:files.length+Object.keys(ls).length};
}
const knownOf=async(...lists)=>{const m=new Map();for(const l of lists)for(const h of l)for(const [x,p] of h.files)m.set(x,p);return m};
async function resumeUp(known,live){ /* 올리다 끊긴 파일은 다시 올리지 않음. 실제로 있는지 한 번 확인 */
  const m=await kvGet('up:'+APP+':'+me.uid).catch(()=>null);if(!(m instanceof Map)||live)return;
  const l=[...m].filter(([h])=>!known.has(h));await each(l,6,async([h,p])=>{if(await fs(`${base()}/f/${h}-${p-1}?mask.fieldPaths=x`))known.set(h,p)});
}
async function remember(cur,body,ut,cleared){
  await kvSet('st:'+APP,{uid:me.uid,kid:KEY.kid,gen:cur.gen,ut,at:cur.at,files:Object.fromEntries(body.files.map(([id,h,p])=>[id,[h,p]])),ls:Object.keys(body.ls)});
  if(cleared){const d=getDirty();for(const k of Object.keys(cleared))if(d[k]&&d[k][1]===cleared[k][1])delete d[k];putDirty(d)}
  savedAt=cur.at;
}
async function push(st,rem,why){
  paint('saving');
  const dirty=getDirty(),old=rem?rem.hist:[],prev=[];let hist=old.slice();
  if(rem){
    const files=why||!st||st.gen!==rem.gen?filesOf(await bodyOf(rem.gen,rem.np)):[...new Map(Object.values(st.files))];
    const p={gen:rem.gen,np:rem.np,at:rem.at,n:rem.n,files};prev.push(p);
    if(why)hist.push({...p,why});
    else{const today=dayOf(Date.now());if(!hist.some(h=>h.day===today))hist.push({...p,day:today})}
    hist=trim(hist);
  }
  const known=await knownOf(old,prev);await resumeUp(known,!!st);
  const up=await upload(st,dirty,known),cur={rev:(rem?rem.rev:0)+1,gen:up.gen,np:up.np,at:new Date().toISOString(),n:up.n};
  let ut;
  try{ut=await setMain(cur,hist,rem&&rem.ut)}
  catch(e){const g=e&&(e.code==='net'||e.code==='conflict')?await remote().catch(()=>null):null;if(g&&g.gen===up.gen)ut=g.ut;else throw e}
  await remember(cur,up.body,ut,dirty);await kvSet('up:'+APP+':'+me.uid,null).catch(()=>{});
  await sweep([...old,...prev],{gen:up.gen,files:filesOf(up.body)},hist);
}
/* 웹(또는 지난) 기록을 이 브라우저에 넣고 화면을 다시 연다 */
async function apply(rem,src,asNew,note){
  paint('saving','기록 불러오는 중…');
  const seen=JSON.stringify(getDirty()),body=await bodyOf(src.gen,src.np),st=await kvGet('st:'+APP),ids=await localIds(),dirty=getDirty();
  const target=new Map(body.files.map(([id,h,p])=>[id,[h,p]])),need=[];
  for(const [id,[h,p]] of target){const o=st&&st.uid===me.uid&&st.files[id];if(!(o&&o[0]===h&&!dirty[id]&&ids.has(id)))need.push([id,h,p])}
  const got=new Map();let n=0;
  await each(need,4,async([id,h,p])=>{const a=await open(await downParts('f',h,p));if(await hashOf(a)!==h)fail('broken');got.set(id,unpack(a));n++;if(need.length>5)paint('saving',`기록 불러오는 중… ${n}/${need.length}`)});
  if(JSON.stringify(getDirty())!==seen)fail('moved');
  frozen=true;const before=localLs();
  try{
    try{for(const k of CFG.ls){if(body.ls[k]===undefined)rawDel(k);else rawSet(k,body.ls[k])}}
    catch(e){for(const k of CFG.ls)rawDel(k);for(const k of Object.keys(before))rawSet(k,before[k]);fail('full')}
    for(const d of CFG.idb||[])await withDb(d,async db=>{
      const t=db.transaction(d.stores,'readwrite'),end=txEnd(t);
      for(const [id,x] of ids)if(x.d===d&&(!target.has(id)||got.has(id)))orig.del.call(t.objectStore(x.s),x.k);
      for(const [id,v] of got){const m=/^D\|([^|]*)\|([\s\S]*)$/.exec(id);if(d.stores.includes(m[1]))orig.put.call(t.objectStore(m[1]),v,JSON.parse(m[2]))}
      await end;
    });
    if(asNew){const d={},s=()=>Date.now()+'.'+(++seq)+'.r';for(const k of CFG.ls)d['L|'+k]=[body.ls[k]===undefined?'del':'put',s()];for(const id of ids.keys())if(!target.has(id))d[id]=['del',s()];for(const id of got.keys())d[id]=['put',s()];putDirty(d)}
    else{putDirty({});await remember(rem,body,rem.ut)}
    if(note)sessionStorage.setItem(NOTE,note);
  }catch(e){frozen=false;throw e&&e.code?e:{code:'local',why:String(e)}}
  if(chan)chan.postMessage('reload');
  location.reload();await new Promise(()=>{});
}

/* ---------- 맞추기 ---------- */
let timer=0,firstAt=0,lastPush=0,state='off',trouble='',asking=null,savedAt='',busy=false,again=false,booted=false;
const chan=typeof BroadcastChannel==='function'?new BroadcastChannel('websave-'+APP):null;
if(chan)chan.onmessage=e=>{if(e.data==='reload'){frozen=true;location.reload()}else if(e.data==='login'&&!me)start()};
function later(){
  if(!me||!KEY||asking||trouble==='broken'||trouble==='denied')return;
  paint('saving');if(!firstAt)firstAt=Date.now();clearTimeout(timer);
  const quiet=Date.now()-firstAt>60000?0:CLOUD.wait;timer=setTimeout(sync,Math.max(quiet,lastPush+CLOUD.gap-Date.now()));
}
const locked=fn=>navigator.locks?navigator.locks.request('websave-'+APP,fn):fn();
async function sync(choice){
  clearTimeout(timer);if(!me||!KEY||frozen)return;
  if(busy){again=again||choice||true;return}
  busy=true;
  try{await locked(()=>step(typeof choice==='string'?choice:''));trouble='';firstAt=0;
    if(!asking)paint(Object.keys(getDirty()).length?'saving':'saved')}
  catch(e){
    const c=e&&e.code||'local';
    if(c==='moved'){again=true}
    else if(c==='conflict'){trouble='';timer=setTimeout(sync,1500)}
    else{trouble=c;paint('retry');if(c==='signin'){dropLogin();openLogin('로그인이 풀렸습니다. 다시 로그인하면 방금 바꾼 것까지 이어서 저장합니다.')}
      else if(!['broken','denied','full'].includes(c))timer=setTimeout(sync,c==='busy'?600000:CLOUD.retry)}
  }
  busy=false;booted=true;
  if(again){const c=again;again=false;setTimeout(()=>sync(c===true?'':c),300)}else if(state!=='retry'&&!asking&&Object.keys(getDirty()).length)later();
}
async function step(choice){
  const rem=await remote();let st=await kvGet('st:'+APP);if(st&&(st.uid!==me.uid||st.kid!==KEY.kid))st=null;
  const dirty=getDirty(),ls=localLs(),ids=await localIds(),has=lsHas(ls)||ids.size>0,edits=Object.keys(dirty).length>0;
  if(!rem){if(has){lastPush=Date.now();await push(null,null)}else{putDirty({});savedAt=''}asking=null;return}
  if(choice==='web'){
    if(has){const old=rem.hist,b=await bodyOf(rem.gen,rem.np),known=await knownOf(old,[{files:filesOf(b)}]),up=await upload(st,dirty,known),hist=trim([...old,{gen:up.gen,np:up.np,at:new Date().toISOString(),n:up.n,files:filesOf(up.body),why:'고르지 않은 이 컴퓨터 기록'}]);
      rem.ut=await setMain(rem,hist,rem.ut);await sweep(old,{gen:rem.gen,files:filesOf(b)},hist)}
    asking=null;return apply(rem,rem,false,'웹에 저장된 기록을 불러왔습니다.');
  }
  if(choice==='local'){asking=null;lastPush=Date.now();return push(null,rem,'고르지 않은 웹 기록')}
  if(!has&&rem.n>0){if(st&&edits)return ask('empty',rem);return apply(rem,rem,false,'웹에 저장된 기록을 불러왔습니다.')}
  if(!st)return ask('two',rem);
  /* 사람이 지운 적 없는데 사라진 기록 */
  const gone=Object.keys(st.files).some(id=>!ids.has(id)&&!(dirty[id]&&dirty[id][0]==='del')&&!dirty['C|'+id.split('|')[1]])||st.ls.some(k=>ls[k]===undefined&&!(dirty['L|'+k]&&dirty['L|'+k][0]==='del'));
  if(rem.gen!==st.gen)return edits?ask('two',rem):booted?ask('newer',rem):apply(rem,rem,false,'다른 곳에서 바뀐 기록을 불러왔습니다.');
  if(gone)return edits?ask('gone',rem):apply(rem,rem,false,'사라진 기록을 웹에서 되살렸습니다.');
  asking=null;savedAt=rem.at;
  if(edits){lastPush=Date.now();await push(st,rem)}
}
function ask(kind,rem){asking={kind,at:rem.at,n:rem.n};paint('ask')}

/* ---------- 화면 (당번노트와 같은 딱지) ---------- */
const css=`.ws-pill{font-family:inherit;font-size:13px;font-weight:600;line-height:1.45;border-radius:999px;padding:4px 11px;background:#eaf4e9;border:1px solid #cde1c9;color:#2f5a3a;white-space:nowrap;cursor:pointer;width:auto;min-width:0;min-height:0;margin:0;box-shadow:none;display:inline-block}
.ws-pill.saving{background:#f3ecff;border-color:#ddcff7;color:#5f48a8}.ws-pill.off,.ws-pill.retry,.ws-pill.ask{background:#fff3eb;border-color:#ecc9b6;color:#874021}.ws-pill:focus-visible{outline:2px solid #7d63c9;outline-offset:2px}
.ws-float{position:fixed;right:14px;bottom:14px;z-index:9000;box-shadow:0 2px 8px #0002}
.ws-bar{position:relative;box-sizing:border-box;max-width:1100px;margin:10px auto;width:calc(100% - 24px);background:#fff3eb;border:1px solid #ecc9b6;color:#6d3419;border-radius:12px;padding:10px 14px;font-size:14px;line-height:1.6;text-align:left}.ws-bar.good{background:#eaf4e9;border-color:#cde1c9;color:#2f5a3a}.ws-bar[hidden]{display:none}
.ws-b{font-family:inherit;font-size:13px;font-weight:600;line-height:1.4;margin:4px 6px 0 0;padding:6px 12px;border-radius:9px;border:1px solid #cbb9ec;background:#fff;color:#4d3a91;cursor:pointer;width:auto;min-height:0;display:inline-block}.ws-b.main{background:#7d63c9;border-color:#7d63c9;color:#fff}.ws-b:disabled{opacity:.6}
.ws-dlg{border:1px solid #ddcff7;border-radius:16px;padding:20px;width:min(400px,calc(100vw - 32px));max-height:86vh;overflow:auto;box-sizing:border-box;color:#2f2946;background:#fff;font-size:14px;line-height:1.6;text-align:left}.ws-dlg::backdrop{background:#2f294666}.ws-dlg h2{margin:0 0 8px;font-size:18px;color:#2f2946}.ws-dlg p{margin:6px 0}.ws-dlg label{display:block;margin:10px 0 0;font-weight:600}.ws-dlg input{display:block;width:100%;box-sizing:border-box;margin-top:4px;padding:9px 11px;border:1px solid #cbb9ec;border-radius:9px;font-size:15px;background:#fff;color:#2f2946}.ws-dlg .ws-msg{color:#a1331a;min-height:1.4em}.ws-dlg li{margin:6px 0}
@media print{.ws-pill,.ws-bar,.ws-dlg{display:none!important}}`;
const el=(t,p={},...k)=>{const e=document.createElement(t);for(const [a,v] of Object.entries(p)){if(a==='on')e.addEventListener('click',v);else if(a==='class')e.className=v;else if(v===true)e.setAttribute(a,'');else if(v!==false&&v!=null)e.setAttribute(a,v)}e.append(...k.filter(x=>x!=null));return e};
const btn=(t,on,main)=>el('button',{type:'button',class:'ws-b'+(main?' main':''),on},t);
let pill=null,bar=null,dlg=null,label='',hideOff=false,good='';
const WHY={net:'아직 웹에 저장하지 못했습니다. 인터넷 연결을 확인해 주세요. 이 창을 열어 두면 저절로 다시 저장합니다.',busy:'무료 저장 공간의 오늘 사용량을 다 썼습니다. 바꾼 것은 이 브라우저에 있고, 이 창을 열어 두거나 내일 다시 열면 이어서 저장합니다.',denied:'웹 저장 공간이 받아 주지 않습니다. 백업 파일을 받아 두고 알려 주세요.',broken:'웹에 저장된 기록을 읽지 못했습니다. 웹 기록은 건드리지 않았습니다. 백업 파일을 받아 두고 알려 주세요.',full:'이 브라우저의 저장 공간이 가득 차서 웹 기록을 넣지 못했습니다. 웹 기록은 그대로 있습니다.',local:'이 브라우저의 저장소를 읽지 못했습니다. 잠시 뒤 저절로 다시 합니다.',signin:'로그인이 풀렸습니다.',type:'저장할 수 없는 모양의 기록이 있습니다. 백업 파일을 받아 두고 알려 주세요.'};
function paint(s,text){
  if(s){state=s;label=text||''}if(!pill)return;
  pill.className='ws-pill '+state+(pill.dataset.float?' ws-float':'');
  pill.textContent=label||{saved:savedAt?'웹페이지에 저장됨 '+clock(savedAt):'웹페이지에 저장 준비됨',saving:'저장하는 중…',retry:'아직 저장 안 됨',ask:'확인해 주세요',off:'웹 저장 안 됨 · 로그인'}[state];
  bar.replaceChildren();bar.className='ws-bar';
  if(state==='off'&&!hideOff)bar.append('지금은 이 브라우저에만 저장됩니다. 로그인하면 웹페이지에 저절로 저장됩니다. ',btn('로그인',()=>openLogin(),true),btn('나중에',()=>{hideOff=true;paint()}));
  else if(state==='retry')bar.append((WHY[trouble]||WHY.net)+' ',btn('지금 다시 저장',()=>sync()));
  else if(state==='ask'&&asking){
    const t=clock(asking.at),web=btn('웹 기록 불러오기',()=>pick('web'),true),mine=btn(asking.kind==='empty'?'비운 채로 저장':'이 컴퓨터 기록으로 저장',()=>pick('local'));
    if(asking.kind==='two')bar.append(`이 컴퓨터의 기록과 웹에 저장된 기록(${t})이 서로 다릅니다. 어느 것을 쓸까요? 고르지 않은 기록도 ‘지난 기록’에 남습니다. `,el('br'),web,mine);
    else if(asking.kind==='newer')bar.append(`다른 컴퓨터나 창에서 저장한 새 기록(${t})이 있습니다. `,web);
    else if(asking.kind==='gone')bar.append(`이 컴퓨터에서 일부 기록이 사라졌습니다. 웹 기록(${t})을 불러올까요? 지금 기록도 ‘지난 기록’에 남습니다. `,el('br'),web,mine);
    else bar.append(`이 컴퓨터의 기록이 비어 있어 웹 기록(${t})을 덮지 않았습니다. `,web,mine);
  }else if(good){bar.classList.add('good');bar.append(good+' ',btn('확인',()=>{good='';paint()}))}
  bar.hidden=!bar.childNodes.length;
}
function pick(c){for(const b of bar.querySelectorAll('button'))b.disabled=true;asking=null;sync(c)}
function shell(...k){if(dlg)dlg.remove();dlg=el('dialog',{class:'ws-dlg'},...k);document.body.append(dlg);dlg.showModal();return dlg}
const idGuess=()=>{for(const k of [LOGIN,'seokoffice.login','bokmu.cloud','duty-note.login']){const v=lsJson(k);if(v&&(v.id||v.email))return v.id||nameOf(v.email)}return ''};
function openLogin(msg){
  if(dlg&&dlg.open)return;
  const id=el('input',{name:'username',autocomplete:'username',autocapitalize:'none',spellcheck:'false'}),pw=el('input',{type:'password',name:'password',autocomplete:'current-password'}),old=el('input',{type:'password',autocomplete:'off'}),oldL=el('label',{hidden:true},'바꾸기 전 비밀번호',old),say=el('p',{class:'ws-msg',role:'status'},msg||''),go=el('button',{type:'submit',class:'ws-b main'},'로그인');
  id.value=idGuess();
  const form=el('form',{},el('h2',{},'웹 저장 로그인'),el('p',{},'복무상황부·당번노트에서 쓰는 아이디와 비밀번호를 넣어 주세요. 비밀번호를 잊으면 웹 기록을 열 수 없으니 꼭 적어 두세요.'),el('label',{},'아이디',id),el('label',{},'비밀번호',pw),oldL,say,go,btn('닫기',()=>dlg.close()));
  form.addEventListener('submit',async e=>{
    e.preventDefault();const email=emailOf(id.value);
    if(!email||!pw.value){say.textContent='아이디(영어 소문자·숫자 4~20자)와 비밀번호를 넣어 주세요.';return}
    go.disabled=true;say.textContent='로그인하는 중입니다…';
    try{await signIn(email,pw.value);await unlock(pw.value,old.value);rawSet(LOGIN,JSON.stringify(me));pw.value=old.value='';dlg.close();if(chan)chan.postMessage('login');trouble='';booted=false;paint('saving','웹 기록 확인하는 중…');sync()}
    catch(x){const c=x&&x.code;me=null;KEY=null;
      if(c==='locked'){oldL.hidden=false;say.textContent=old.value?'바꾸기 전 비밀번호가 맞지 않습니다.':'비밀번호가 바뀌어 기록이 열리지 않습니다. 바꾸기 전 비밀번호도 한 번만 넣어 주세요.'}
      else say.textContent=c==='signin'?(/TOO_MANY/.test(x.why)?'여러 번 틀려 잠시 막혔습니다. 조금 뒤에 다시 해 주세요.':'아이디나 비밀번호가 맞지 않습니다.'):(WHY[c]&&c!=='net'?WHY[c]:'로그인하지 못했습니다. 인터넷 연결을 확인해 주세요.')}
    go.disabled=false;
  });
  shell(form);(id.value?pw:id).focus();
}
function dropLogin(){me=null;tok='';KEY=null;const v=lsJson(LOGIN);if(v){delete v.rt;try{rawSet(LOGIN,JSON.stringify(v))}catch(e){}}kvSet('key',null).catch(()=>{})}
function openInfo(){
  if(!me)return openLogin();
  const list=el('div',{},btn('지난 기록 보기',showHist)),waiting=()=>Object.keys(getDirty()).length;
  shell(el('h2',{},'웹 저장'),el('p',{},`아이디 ‘${me.id}’로 저장하고 있습니다. 바꿀 때마다 저절로 저장됩니다.`),savedAt?el('p',{},'마지막 저장 '+clock(savedAt)):null,list,btn('지금 저장',()=>{dlg.close();sync()}),btn('로그아웃',()=>{if(waiting()&&!confirm('아직 웹에 저장하지 못한 기록이 있습니다. 그래도 로그아웃할까요?'))return;dlg.close();dropLogin();asking=null;hideOff=false;paint('off')}),btn('닫기',()=>dlg.close(),true));
  async function showHist(){
    list.textContent='불러오는 중…';
    try{const r=await remote(),h=r?r.hist.slice().reverse():[];
      list.replaceChildren(h.length?el('ul',{},...h.map(x=>el('li',{},clock(x.at)+(x.why?' · '+x.why:'')+' ',btn('이 기록으로 되돌리기',async ev=>{
        if(waiting()){alert('지금 바꾼 것을 먼저 저장하고 있습니다. 초록색 ‘웹페이지에 저장됨’이 보인 뒤 다시 해 주세요.');return}
        if(!confirm(clock(x.at)+' 기록으로 되돌릴까요? 지금 기록도 지난 기록에 남습니다.'))return;ev.target.disabled=true;
        try{await locked(async()=>{const now=await remote();if(!now.hist.some(y=>y.gen===x.gen))fail('broken');const b=await bodyOf(now.gen,now.np);now.hist=trim([...now.hist,{gen:now.gen,np:now.np,at:now.at,n:now.n,files:filesOf(b),why:'되돌리기 전 기록'}]);
          /* 되돌릴 기록과 지금 기록을 둘 다 목록에 둔 뒤 넣는다 */
          if(!now.hist.some(y=>y.gen===x.gen))now.hist.unshift(x);
          const ut=await setMain(now,now.hist,now.ut),st=await kvGet('st:'+APP);if(st){st.ut=ut;await kvSet('st:'+APP,st)}
          await apply(now,x,true,clock(x.at)+' 기록으로 되돌렸습니다.')})}catch(e){alert('되돌리지 못했습니다. '+(WHY[e&&e.code]||WHY.net));ev.target.disabled=false}
      })))):'아직 지난 기록이 없습니다.')}
    catch(e){list.textContent=WHY[e&&e.code]||WHY.net}
  }
}
async function start(){
  const l=lsJson(LOGIN);if(!l||!l.uid||!l.rt)return paint('off');
  try{const k=await kvGet('key');if(!k||k.uid!==l.uid)return paint('off');me=l;KEY=k}catch(e){return paint('off')}
  paint('saving','웹 기록 확인하는 중…');sync();
}
function ready(){
  document.head.append(el('style',{},css));
  pill=el('button',{type:'button',class:'ws-pill',title:'웹 저장',id:'wsPill',on:()=>state==='off'?openLogin():openInfo()});bar=el('div',{class:'ws-bar',id:'wsBar',role:'status',hidden:true});
  const slot=CFG.slot&&document.querySelector(CFG.slot);if(slot)slot.append(pill);else{pill.dataset.float='1';document.body.append(pill)}
  const at=CFG.bar&&document.querySelector(CFG.bar);if(at)at.after(bar);else document.body.prepend(bar);
  try{good=sessionStorage.getItem(NOTE)||'';sessionStorage.removeItem(NOTE)}catch(e){}
  start();
}
window.addEventListener('beforeunload',e=>{
  if(frozen){e.stopImmediatePropagation();return}
  if(me&&KEY&&navigator.onLine&&!asking&&state==='saving'&&Object.keys(getDirty()).length){sync();e.preventDefault();e.returnValue=''}
},true);
addEventListener('online',()=>{if(me)sync()});
let hidAt=0;
document.addEventListener('visibilitychange',()=>{
  if(!me||frozen)return;
  if(document.hidden){hidAt=Date.now();setTimeout(()=>{if(Object.keys(getDirty()).length&&!asking)sync()},0)}
  else if(Date.now()-hidAt>60000&&!asking)sync();
});
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',ready);else ready();
window.WebSave={sync,state:()=>({state,trouble,asking,savedAt,dirty:getDirty()})};
})();
