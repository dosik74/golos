import asyncio, audioop, datetime as dt, io, json, os, secrets, socket, sqlite3, ssl, wave, webbrowser, sys
from pathlib import Path
from aiohttp import web, WSMsgType
import vosk
os.chdir(Path(__file__).parent)
root=Path.home()/'GolosStudio'
root.mkdir(exist_ok=True)
db=sqlite3.connect(root/'archive.db',isolation_level=None)
db.row_factory=sqlite3.Row
db.execute('CREATE TABLE IF NOT EXISTS sessions(id TEXT PRIMARY KEY,title TEXT,stamp TEXT,seconds REAL,body TEXT)')
active=set()
token=secrets.token_urlsafe(32)
phone=None
runner=None
vosk.SetLogLevel(-1)
model=vosk.Model('vosk-model-small-ru-0.22')
from speakers import Speakers
import review
review.init(db)

@web.middleware
async def protect(r,handler):
    local=r.host=='127.0.0.1:8730' and r.remote=='127.0.0.1' and not r.secure
    if not local and (not phone or 'https://'+r.host!=phone or not r.secure): raise web.HTTPForbidden()
    if r.headers.get('Origin',r.scheme+'://'+r.host)!=r.scheme+'://'+r.host: raise web.HTTPForbidden()
    if r.path.startswith('/pair') and not local: raise web.HTTPForbidden()
    if not local and r.path!='/login' and r.cookies.get('voice')!=token: raise web.HTTPUnauthorized(text='Откройте QR-код на компьютере ещё раз.')
    res=await handler(r)
    res.headers.update({'Cache-Control':'no-store','X-Frame-Options':'DENY','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'})
    return res

async def login(r):
    if not r.secure or r.query.get('key')!=token: raise web.HTTPForbidden()
    res=web.HTTPFound('/')
    res.set_cookie('voice',token,secure=True,httponly=True,samesite='Strict')
    return res

async def pair(r):
    global phone,runner,token
    if r.method=='GET': return web.json_response(bool(phone))
    if r.method=='DELETE':
        phone=None
        token=secrets.token_urlsafe(32)
        if runner: await runner.cleanup()
        runner=None
        return web.Response()
    if not phone:
        from cryptography import x509
        from cryptography.hazmat.primitives import hashes,serialization as s
        from cryptography.hazmat.primitives.asymmetric import rsa
        import ipaddress
        with socket.socket(socket.AF_INET,socket.SOCK_DGRAM) as sock:
            sock.connect(('8.8.8.8',53))
            ip=sock.getsockname()[0]
        key=rsa.generate_private_key(public_exponent=65537,key_size=2048)
        name=x509.Name([x509.NameAttribute(x509.NameOID.COMMON_NAME,ip)])
        now=dt.datetime.now(dt.timezone.utc)
        cert=(x509.CertificateBuilder().subject_name(name).issuer_name(name).public_key(key.public_key())
              .serial_number(x509.random_serial_number()).not_valid_before(now-dt.timedelta(minutes=5))
              .not_valid_after(now+dt.timedelta(days=30)).add_extension(x509.SubjectAlternativeName([x509.IPAddress(ipaddress.ip_address(ip))]),False).sign(key,hashes.SHA256()))
        pem=root/'phone.pem'
        pem.write_bytes(key.private_bytes(s.Encoding.PEM,s.PrivateFormat.PKCS8,s.NoEncryption())+cert.public_bytes(s.Encoding.PEM))
        ctx=ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        ctx.load_cert_chain(pem)
        pem.unlink()
        runner=web.AppRunner(make_app(),access_log=None,shutdown_timeout=2)
        await runner.setup()
        await web.TCPSite(runner,ip,8731,ssl_context=ctx).start()
        phone='https://'+ip+':8731'
    return web.json_response(phone+'/login?key='+token)

async def qr(r):
    import qrcode,qrcode.image.svg
    buf=io.BytesIO()
    qrcode.make(phone+'/login?key='+token,image_factory=qrcode.image.svg.SvgPathImage).save(buf)
    return web.Response(body=buf.getvalue(),content_type='image/svg+xml')

async def archive(r):
    return web.json_response([dict(row) for row in db.execute('SELECT * FROM sessions ORDER BY stamp DESC,rowid DESC') if row['id'] not in active])

async def item(r):
    uid=r.match_info['id']
    if uid in active or not db.execute('SELECT 1 FROM sessions WHERE id=?',(uid,)).fetchone(): raise web.HTTPNotFound()
    path=root/(uid+'.wav')
    if r.method=='GET': return web.FileResponse(path)
    if r.method=='DELETE':
        if uid in review.jobs:
            review.jobs[uid].cancel()
            await asyncio.gather(review.jobs[uid], return_exceptions=True)
        path.unlink(missing_ok=True)
        db.execute('DELETE FROM reviews WHERE id=?',(uid,))
        db.execute('DELETE FROM sessions WHERE id=?',(uid,))
    else:
        obj=await r.json()
        for field in ['title','body']:
            if field in obj:
                val=str(obj[field]).strip()
                if field=='title' and not 0<len(val)<=120: raise web.HTTPBadRequest()
                db.execute('UPDATE sessions SET '+field+'=? WHERE id=?',(val,uid))
    return web.Response()

class Transcript:
    def __init__(self, distinguish):
        self.rec=vosk.KaldiRecognizer(model,16000)
        self.tracker=Speakers() if distinguish else None
        self.rec.SetWords(distinguish)
        self.words=[]
        self.text=''
        self.partial=''
        self.next_check=2
        self.elapsed=0
        self.state=None

    def accept(self,data,rate):
        pcm,self.state=audioop.ratecv(data,2,1,rate,16000,self.state)
        self.elapsed+=len(pcm)/32000
        if self.tracker:self.tracker.feed(pcm)
        if self.rec.AcceptWaveform(pcm):
            return self.resolve(self.rec.Result())
        value=json.loads(self.rec.PartialResult())['partial']
        if value!=self.partial:
            self.partial=value
            return dict(partial=value)

    def resolve(self,result,final=False):
        obj=json.loads(result)
        value=obj['text'] or (self.partial if final else '')
        self.partial=''
        if self.tracker:
            self.words.extend(obj.get('result',[]))
            if final or self.elapsed>=self.next_check:
                self.tracker.finish()
                self.next_check=self.elapsed+1.5
            self.text=self.tracker.format(self.words)
            if value and not obj.get('result'):
                self.text=(self.text+' '+value).strip()
        else:
            self.text=(self.text+' '+value).strip()
        return dict(resolved=self.text)

    def finish(self):
        self.resolve(self.rec.FinalResult(),True)
        return self.text

async def review_state(r):
    uid=r.match_info['id']
    if uid in active or not db.execute('SELECT 1 FROM sessions WHERE id=?',(uid,)).fetchone():
        raise web.HTTPNotFound()
    return web.json_response(review.status(db,uid))


async def analyze(r):
    uid=r.match_info['id']
    if uid in active or uid in review.jobs or not db.execute('SELECT 1 FROM sessions WHERE id=?',(uid,)).fetchone():
        raise web.HTTPConflict()
    try:
        text,checks=await review.run(root/(uid+'.wav'),r.query.get('speakers')!='off')
    except (ValueError,RuntimeError):
        raise web.HTTPServiceUnavailable()
    return web.json_response(dict(refined=text,checks=checks))


async def record(r):
    ws=web.WebSocketResponse(max_msg_size=65536,heartbeat=25)
    await ws.prepare(r)
    info=await ws.receive_json(timeout=12)
    rate=int(info['rate'])
    if not 8000<=rate<=96000: return ws
    transcript=await asyncio.to_thread(Transcript,info.get('speakers',True) is not False)
    uid=secrets.token_hex(16)
    stamp=dt.datetime.now().isoformat(timespec='seconds')
    title=str(info['title']).strip()[:120] or 'Сессия '+stamp[11:16]
    path=root/(uid+'.wav')
    count=last=0
    def save():
        db.execute('UPDATE sessions SET seconds=?,body=? WHERE id=?',(count/rate,(transcript.text+' '+transcript.partial).strip(),uid))
    with wave.open(str(path),'wb') as out:
        out.setparams((1,2,rate,0,'NONE','NONE'))
        db.execute('INSERT INTO sessions VALUES(?,?,?,?,?)',(uid,title,stamp,0,''))
        active.add(uid)
        try:
            await ws.send_json(dict(ready=True,id=uid))
            async for msg in ws:
                if msg.type!=WSMsgType.BINARY: break
                data=msg.data
                out.writeframes(data)
                count+=len(data)//2
                update=await asyncio.to_thread(transcript.accept,data,rate)
                if update is not None: await ws.send_json(update)
                if count-last>=rate*2:
                    save()
                    last=count
        finally:
            if count:
                try:
                    await asyncio.to_thread(transcript.finish)
                finally:
                    save()
                    active.discard(uid)
            else:
                active.discard(uid)
                db.execute('DELETE FROM sessions WHERE id=?',(uid,))
    if not count: path.unlink(missing_ok=True)
    elif info.get('refine',True):
        review.schedule(db,uid,path,transcript.tracker)
    if not ws.closed: await ws.send_json(dict(done=uid if count else ''))
    return ws

def make_app():
    app=web.Application(middlewares=[protect])
    app.router.add_get('/',lambda r:web.FileResponse('public/index.html'))
    app.router.add_get('/login',login)
    app.router.add_route('*','/pair',pair)
    app.router.add_get('/pair/qr',qr)
    app.router.add_get('/sessions',archive)
    app.router.add_route('*','/sessions/{id}',item)
    app.router.add_get('/sessions/{id}/review',review_state)
    app.router.add_post('/sessions/{id}/refine',analyze)
    app.router.add_get('/record',record)
    app.router.add_static('/assets','public')
    return app

if __name__=='__main__':
    if '--open' in sys.argv:
        import threading
        threading.Timer(1,webbrowser.open,args=['http://127.0.0.1:8730']).start()
    web.run_app(make_app(),host='127.0.0.1',port=8730,access_log=None)
