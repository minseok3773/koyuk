"""가짜 Firebase(로그인·표 새로 받기·Firestore REST)와 정적 파일 서버. 규칙: 자기 uid 아래만."""
import json,re,threading,time,os,sys
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
DB={};USERS={};L=threading.Lock();CT={'mode':'ok','writes':0,'t':0,'losecommit':0}
def ut():
    CT['t']+=1;return '2026-12-24T01:00:00.%06dZ'%CT['t']
class H(SimpleHTTPRequestHandler):
    protocol_version='HTTP/1.1'
    def __init__(s,*a,**k):super().__init__(*a,directory='/home/claude',**k)
    def log_message(s,*a):pass
    def out(s,c,o):
        b=json.dumps(o).encode();s.send_response(c);s.send_header('content-type','application/json');s.send_header('access-control-allow-origin','*');s.send_header('content-length',str(len(b)));s.end_headers();s.wfile.write(b)
    def do_OPTIONS(s):
        s.send_response(200);[s.send_header(*h) for h in [('access-control-allow-origin','*'),('access-control-allow-headers','*, authorization, content-type'),('access-control-allow-methods','*'),('content-length','0')]];s.end_headers()
    def err(s,c,st,m=''):s.out(c,{'error':{'code':c,'status':st,'message':m or st}})
    def uid(s):
        a=s.headers.get('authorization','');return a[7:].split('.')[0] if a.startswith('Bearer ') else None
    def gate(s,path):
        if CT['mode']=='busy':s.err(429,'RESOURCE_EXHAUSTED');return False
        u=s.uid()
        if not u:s.err(401,'UNAUTHENTICATED');return False
        if '/documents/users/%s/'%u not in path:s.err(403,'PERMISSION_DENIED');return False
        return True
    def do_GET(s):
        if not s.path.startswith('/v1/'):return super().do_GET()
        p=s.path[4:].split('?')[0]
        if not s.gate(p):return
        with L:d=DB.get(p)
        if not d:return s.err(404,'NOT_FOUND')
        s.out(200,{'name':p,'updateTime':d['u'],**({} if 'mask.' in s.path else {'fields':d['f']})})
    def do_POST(s):
        b=s.rfile.read(int(s.headers['content-length']))
        if s.path.startswith('/ctl'):
            CT.update(json.loads(b));return s.out(200,CT)
        if s.path.startswith('/dump'):return s.out(200,{'w':CT['writes'],'docs':{k:v['f'] for k,v in DB.items()}})
        if 'signInWithPassword' in s.path:
            j=json.loads(b);e=j['email']
            if e not in USERS:USERS[e]=(j['password'],'u%d'%len(USERS))
            if USERS[e][0]!=j['password']:return s.err(400,'X','INVALID_LOGIN_CREDENTIALS')
            u=USERS[e][1];return s.out(200,{'localId':u,'idToken':u+'.x','refreshToken':'r-'+u,'expiresIn':'3600'})
        if s.path.startswith('/v1/token'):
            u=re.search(rb'r-(u\d+)',b).group(1).decode();return s.out(200,{'id_token':u+'.y','refresh_token':'r-'+u,'expires_in':'3600','user_id':u})
        W=json.loads(b)['writes']
        for w in W:
            n=w.get('delete') or w['update']['name']
            if not s.gate(n):return
        with L:
            for w in W:
                n=w.get('delete') or w['update']['name'];c=w.get('currentDocument')
                if c and c.get('exists') is False and n in DB:return s.err(409,'ALREADY_EXISTS')
                if c and 'updateTime' in c and (n not in DB or DB[n]['u']!=c['updateTime']):return s.err(400,'FAILED_PRECONDITION')
                if 'update' in w and len(json.dumps(w))>1048576*4/3:return s.err(400,'INVALID_ARGUMENT')
            t=ut();r=[]
            for w in W:
                CT['writes']+=1
                if 'delete' in w:DB.pop(w['delete'],None);r.append({})
                else:DB[w['update']['name']]={'f':w['update']['fields'],'u':t};r.append({'updateTime':t})
        if CT['losecommit'] and re.search(r'/apps/[^/]+$',W[0].get('update',{}).get('name','')):
            CT['losecommit']-=1;s.close_connection=True;s.connection.close();return
        s.out(200,{'writeResults':r,'commitTime':t})
ThreadingHTTPServer(('127.0.0.1',8765),H).serve_forever()
