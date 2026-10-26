"""Servidor privado de un usuario. Un worker; archivos y estado persistentes."""
import hashlib,hmac,json,os,re,secrets,threading,time,traceback,subprocess,zipfile
from concurrent.futures import ThreadPoolExecutor
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse,parse_qs
from pipeline import process, ai_provider, ai_ready, fallback_ready, error_message, safe_detail, usage_snapshot, processing_range

ROOT=Path(os.environ.get('DATA_DIR','/data')); ROOT.mkdir(parents=True,exist_ok=True)
TOKEN=os.environ.get('APP_TOKEN','')
if len(TOKEN)<24: raise RuntimeError('Define APP_TOKEN con al menos 24 caracteres aleatorios.')
ORIGINS=[s.strip() for s in os.environ.get('ALLOWED_ORIGINS','http://localhost:8000').split(',')]
LOCK=threading.RLock(); POOL=ThreadPoolExecutor(max_workers=1)
MAX_BYTES=int(os.environ.get('MAX_UPLOAD_GB','20'))*1024**3

def save(folder, **changes):
    with LOCK:
        path=folder/'job.json'; data=json.loads(path.read_text()) if path.exists() else {}
        data.update(changes); tmp=folder/'job.tmp'; tmp.write_text(json.dumps(data,ensure_ascii=False)); tmp.replace(path)
        return data

for path in ROOT.glob('*/job.json'):
    state=json.loads(path.read_text())
    if state['status'] in ('running','queued','uploading'):
        save(path.parent,status='failed',message='El servidor se reinició. Pulsa Reintentar si el video terminó de subir.')

def work(folder,config):
    try:
        save(folder,status='running')
        process(folder,config,lambda **kw:save(folder,**kw))
    except Exception as exc:
        state=json.loads((folder/'job.json').read_text())
        detail=safe_detail(exc)
        print(f"Trabajo {folder.name}, etapa {state.get('stage', 'desconocida')}: {detail}", flush=True)
        save(folder,status='failed',message=error_message(exc,state.get('stage')),error_detail=detail)
    finally:
        (folder/'working.wav').unlink(missing_ok=True)

class Handler(BaseHTTPRequestHandler):
    def log_message(self,fmt,*args): pass # No signed download URLs in access logs.
    def cors(self):
        origin=self.headers.get('Origin')
        if origin in ORIGINS: self.send_header('Access-Control-Allow-Origin',origin)
        self.send_header('Vary','Origin')
    def reply(self,data,code=200):
        body=json.dumps(data,ensure_ascii=False).encode(); self.send_response(code); self.cors()
        self.send_header('Content-Type','application/json'); self.send_header('Content-Length',str(len(body))); self.end_headers(); self.wfile.write(body)
    def authorized(self):
        if not hmac.compare_digest(self.headers.get('Authorization',''),'Bearer '+TOKEN):
            self.reply({'error':'Clave de conexión incorrecta.'},401); return False
        return True
    def do_OPTIONS(self):
        self.send_response(204); self.cors(); self.send_header('Access-Control-Allow-Headers','Authorization,Content-Type'); self.send_header('Access-Control-Allow-Methods','GET,POST,PUT,DELETE,OPTIONS'); self.end_headers()
    def route(self):
        p=urlparse(self.path); return p.path,parse_qs(p.query)
    def do_GET(self):
        path,q=self.route()
        m=re.fullmatch(r'/jobs/([a-f0-9]{32})/files/(clip-\d+\.mp4|clip-\d+\.jpg|clips\.zip)',path)
        if m:
            try:
                exp=int(q.get('expires',['0'])[0]); signature=q.get('signature',[''])[0]
                valid=hmac.new(TOKEN.encode(),f'{path}:{exp}'.encode(),hashlib.sha256).hexdigest()
                if exp<time.time() or not hmac.compare_digest(signature,valid): return self.reply({'error':'Enlace caducado.'},403)
                file=ROOT/m[1]/m[2]
                if not file.is_file(): return self.reply({'error':'Archivo no encontrado.'},404)
                size=file.stat().st_size; begin=0; end=size-1; status=200
                r=self.headers.get('Range','')
                if r:
                    match=re.fullmatch(r'bytes=(\d+)-(\d*)',r)
                    if not match: return self.reply({'error':'Rango inválido'},416)
                    begin=int(match[1]); end=min(int(match[2]) if match[2] else end,end); status=206
                    if begin>end: return self.reply({'error':'Rango inválido'},416)
                self.send_response(status); self.cors(); self.send_header('Content-Type',{'.mp4':'video/mp4','.jpg':'image/jpeg','.zip':'application/zip'}[file.suffix])
                self.send_header('Accept-Ranges','bytes'); self.send_header('Content-Length',str(end-begin+1)); self.send_header('Cache-Control','private, no-store')
                if status==206:self.send_header('Content-Range',f'bytes {begin}-{end}/{size}')
                if q.get('download')==['1']:self.send_header('Content-Disposition',f'attachment; filename="{file.name}"')
                self.end_headers()
                with file.open('rb') as f:
                    f.seek(begin); remaining=end-begin+1
                    while remaining:
                        chunk=f.read(min(1024*1024,remaining))
                        if not chunk:break
                        self.wfile.write(chunk); remaining-=len(chunk)
                return
            except (BrokenPipeError,ConnectionResetError): return
        if path=='/' or path in ('/app.js','/style.css','/clipforge-source.zip'):
            file=Path(__file__).parent.parent/'dist'/('index.html' if path=='/' else path[1:])
            body=file.read_bytes(); self.send_response(200); self.send_header('Content-Type',{'/':'text/html','/app.js':'text/javascript','/style.css':'text/css','/clipforge-source.zip':'application/zip'}[path]); self.send_header('Content-Length',str(len(body))); self.end_headers(); self.wfile.write(body); return
        if not self.authorized(): return
        if path=='/health':return self.reply({'ok':True,'version':'0.3.2','range_selection':True,'semantic':ai_ready(),'provider':ai_provider(),'fallback':'groq' if fallback_ready() else None,'max_bytes':MAX_BYTES})
        if path=='/usage':return self.reply(usage_snapshot())
        if path=='/jobs':
            with LOCK: jobs=[json.loads(f.read_text()) for f in ROOT.glob('*/job.json')]
            return self.reply(sorted(jobs,key=lambda x:x['created'],reverse=True))
        m=re.fullmatch(r'/jobs/([a-f0-9]{32})',path)
        if m and (ROOT/m[1]/'job.json').exists():
            job=json.loads((ROOT/m[1]/'job.json').read_text())
            usage_path=ROOT/m[1]/'ai-usage.json'
            if usage_path.exists():job['ai_usage']=json.loads(usage_path.read_text(encoding='utf8'))
            return self.reply(job)
        self.reply({'error':'No encontrado'},404)
    def do_POST(self):
        if not self.authorized():return
        path,_=self.route()
        m=re.fullmatch(r'/jobs/([a-f0-9]{32})/ticket/(clip-\d+\.mp4|clip-\d+\.jpg|clips\.zip)',path)
        if m:
            with LOCK:
                folder=ROOT/m[1]
                if m[2].endswith('.jpg'):
                    if not (folder/'job.json').is_file():return self.reply({'error':'Trabajo no encontrado'},404)
                    job=json.loads((folder/'job.json').read_text())
                    video=Path(m[2]).with_suffix('.mp4').name
                    if job['status']!='complete' or not any(c['file']==video for c in job.get('clips',[])):
                        return self.reply({'error':'Clip no disponible'},404)
                    if not (folder/m[2]).is_file():
                        try:
                            subprocess.run(['ffmpeg','-nostdin','-v','error','-y','-i',str(folder/video),
                                '-vf','thumbnail=30,scale=640:-2','-frames:v','1','-threads','1',
                                '-q:v','4',str(folder/m[2])],check=True,capture_output=True,timeout=30)
                        except (OSError,subprocess.SubprocessError):
                            (folder/m[2]).unlink(missing_ok=True)
                            return self.reply({'error':'No se pudo crear la miniatura. Puedes reproducir el clip.'},503)
                if not (folder/m[2]).is_file():return self.reply({'error':'Archivo no encontrado'},404)
            target=f'/jobs/{m[1]}/files/{m[2]}'; exp=int(time.time())+3600
            sig=hmac.new(TOKEN.encode(),f'{target}:{exp}'.encode(),hashlib.sha256).hexdigest()
            return self.reply({'url':f'{target}?expires={exp}&signature={sig}'})
        retry=re.fullmatch(r'/jobs/([a-f0-9]{32})/retry',path)
        if retry:
            with LOCK:
                folder=ROOT/retry[1]
                if not (folder/'job.json').exists():return self.reply({'error':'Trabajo no encontrado.'},404)
                job=json.loads((folder/'job.json').read_text())
                if job['status']!='failed':return self.reply({'error':'Solo se pueden reintentar trabajos fallidos.'},409)
                if not (folder/'source.video').exists():return self.reply({'error':'La subida no se completó. Elimina este trabajo y vuelve a subir el video.'},400)
                if any(json.loads(f.read_text())['status'] in ('uploading','queued','running') for f in ROOT.glob('*/job.json')):
                    return self.reply({'error':'Ya hay un trabajo activo. Espera a que termine.'},409)
                if job['config']['mode']=='semantic' and not ai_ready():return self.reply({'error':'Configura la clave de IA en .env y reinicia el motor.'},400)
                save(folder,status='queued',message='Reintentando desde el avance guardado',error_detail='',progress=0)
                POOL.submit(work,folder,job['config'])
            return self.reply({'ok':True})
        if path!='/jobs':return self.reply({'error':'No encontrado'},404)
        try:
            length=int(self.headers.get('Content-Length','0'))
            if not 0<length<=16000:raise ValueError('Solicitud inválida.')
            c=json.loads(self.rfile.read(length)); c['criterion']=str(c['criterion']).strip()
            if c['mode'] not in ('keywords','semantic') or not 1<=len(c['criterion'])<=2000:raise ValueError('Criterio inválido.')
            for key in ('minimum','maximum','context'):c[key]=float(c[key])
            if not (5<=c['minimum']<=c['maximum']<=300 and 0<=c['context']<=30):raise ValueError('Duraciones inválidas.')
            c['range_start'],c['range_end']=processing_range(c)
            if c.get('language') not in ('es','en','',None):raise ValueError('Idioma inválido.')
            if c['mode']=='semantic' and not ai_ready():raise ValueError('Configura AI_PROVIDER=gemini y GEMINI_API_KEY en .env y reinicia el motor para usar criterios con IA.')
            # One active upload/analysis to protect the private server from disk exhaustion.
            with LOCK:
                if any(json.loads(f.read_text())['status'] in ('uploading','queued','running') for f in ROOT.glob('*/job.json')):
                    raise ValueError('Ya hay un stream en proceso. Espera a que termine.')
                ident=secrets.token_hex(16); folder=ROOT/ident; folder.mkdir()
                job=save(folder,id=ident,name=str(c.get('name','Stream'))[:200],created=time.time(),status='uploading',progress=0,message='Esperando el archivo',clips=[],config=c)
            self.reply(job,201)
        except (ValueError,KeyError,TypeError) as e:self.reply({'error':str(e)},400)
    def do_PUT(self):
        if not self.authorized():return
        path,_=self.route(); m=re.fullmatch(r'/jobs/([a-f0-9]{32})/source',path)
        if not m or not (ROOT/m[1]/'job.json').exists():return self.reply({'error':'No encontrado'},404)
        folder=ROOT/m[1]
        with LOCK:
            job=json.loads((folder/'job.json').read_text())
            if job['status']!='uploading':return self.reply({'error':'Este trabajo ya recibió un archivo.'},409)
            save(folder,status='queued',message='Recibiendo archivo')
        try:
            size=int(self.headers.get('Content-Length','0'))
            if not 0<size<=MAX_BYTES:raise ValueError('El archivo está vacío o supera el límite del servidor.')
            remaining=size
            with (folder/'source.part').open('wb') as f:
                while remaining:
                    chunk=self.rfile.read(min(8*1024*1024,remaining))
                    if not chunk:raise ValueError('Subida interrumpida.')
                    f.write(chunk); remaining-=len(chunk)
            (folder/'source.part').rename(folder/'source.video')
            save(folder,message='En cola para analizar'); POOL.submit(work,folder,job['config']); self.reply({'ok':True})
        except Exception as e:
            (folder/'source.part').unlink(missing_ok=True);save(folder,status='failed',message=str(e));self.reply({'error':str(e)},400)
    def do_DELETE(self):
        if not self.authorized():return
        path,_=self.route()
        clip=re.fullmatch(r'/jobs/([a-f0-9]{32})/clips/(clip-\d+\.mp4)',path)
        if clip:
            with LOCK:
                folder=ROOT/clip[1]
                if not (folder/'job.json').is_file():return self.reply({'error':'Trabajo no encontrado'},404)
                job=json.loads((folder/'job.json').read_text())
                if job['status']!='complete':return self.reply({'error':'Espera a que termine el procesamiento.'},409)
                remaining=[c for c in job.get('clips',[]) if c['file']!=clip[2]]
                if len(remaining)==len(job.get('clips',[])):return self.reply({'error':'Clip no encontrado'},404)
                temp=folder/'clips-delete.tmp'
                backup=folder/'clips-delete.bak'
                archive=folder/'clips.zip'
                try:
                    # Build before changing the job: a failed export leaves its clips intact.
                    if remaining:
                        with zipfile.ZipFile(temp,'w',compression=zipfile.ZIP_STORED,allowZip64=True) as z:
                            for c in remaining:z.write(folder/c['file'],c['file'])
                    if archive.exists():archive.replace(backup)
                    try:
                        if remaining:temp.replace(archive)
                        job=save(folder,clips=remaining,message='Clips listos' if remaining else 'Todos los clips fueron eliminados.')
                    except OSError:
                        archive.unlink(missing_ok=True)
                        if backup.exists():backup.replace(archive)
                        raise
                except OSError:
                    temp.unlink(missing_ok=True)
                    return self.reply({'error':'No se pudo actualizar el ZIP. Revisa el espacio disponible y reintenta.'},500)
                for file in (folder/clip[2],folder/Path(clip[2]).with_suffix('.jpg'),backup):
                    file.unlink(missing_ok=True)
            return self.reply(job)
        m=re.fullmatch(r'/jobs/([a-f0-9]{32})',path)
        if not m or not (ROOT/m[1]/'job.json').exists():return self.reply({'error':'No encontrado'},404)
        import shutil
        with LOCK:
            folder=ROOT/m[1]; state=json.loads((folder/'job.json').read_text())
            if state['status'] in ('queued','running'):return self.reply({'error':'Espera a que finalice el procesamiento.'},409)
            shutil.rmtree(folder)
        self.reply({'ok':True})

if __name__=='__main__':ThreadingHTTPServer(('0.0.0.0',int(os.environ.get('PORT','8000'))),Handler).serve_forever()


