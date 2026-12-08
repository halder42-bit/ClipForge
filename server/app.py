"""Servidor privado de un usuario. Un worker; archivos y estado persistentes."""
import hashlib,hmac,json,os,re,secrets,threading,time,traceback,subprocess,zipfile,shutil
from concurrent.futures import ThreadPoolExecutor
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse,parse_qs
from pipeline import process, ai_provider, ai_ready, fallback_ready, provider_chain, provider_ready, provider_model, DEFAULT_MODELS, error_message, safe_detail, usage_snapshot, processing_range

from storage import linked_versions, remove_versions
from ai_selection import options as ai_options, health_snapshot as ai_health, clear_job_cache, prepare_retry, SelectionPaused
from pipeline import ProcessingError
from editing import Editor
from imports import canonical_url, download_video, run_bounded, Cancelled

VERSION=(Path(__file__).resolve().parent.parent/'VERSION').read_text(encoding='utf8').strip()

ROOT=Path(os.environ.get('DATA_DIR','/data')); ROOT.mkdir(parents=True,exist_ok=True)
PREVIEW_ROOT=ROOT/'previews'; PREVIEW_ROOT.mkdir(parents=True,exist_ok=True)
TOKEN=os.environ.get('APP_TOKEN','')
if len(TOKEN)<24: raise RuntimeError('Define APP_TOKEN con al menos 24 caracteres aleatorios.')
ORIGINS=[s.strip() for s in os.environ.get('ALLOWED_ORIGINS','http://localhost:8000').split(',')]
LOCK=threading.RLock(); POOL=ThreadPoolExecutor(max_workers=1); PREVIEW_POOL=ThreadPoolExecutor(max_workers=1)
PREVIEW_CANCEL={}
EDITING=Editor(ROOT,LOCK,POOL,TOKEN)
MAX_BYTES=int(os.environ.get('MAX_UPLOAD_GB','20'))*1024**3


def save_preview(folder, **changes):
    with LOCK:
        path=folder/'preview.json'
        data=json.loads(path.read_text(encoding='utf8')) if path.exists() else {}
        data.update(changes)
        tmp=folder/'preview.tmp'
        tmp.write_text(json.dumps(data,ensure_ascii=False),encoding='utf8')
        tmp.replace(path)
        return data


def prepare_preview(folder, cancel=None):
    """Detect the real duration and create a browser-compatible seekable proxy."""
    cancel=cancel or PREVIEW_CANCEL.setdefault(folder.name,threading.Event())
    try:
        if cancel.is_set():raise Cancelled()
        save_preview(folder,status='probing',message='Detectando la duración real del archivo…',progress=5)
        source=folder/'source.video'
        probe=subprocess.run([
            'ffprobe','-v','error','-show_entries','format=duration:stream=codec_type,codec_name,duration',
            '-of','json',str(source)
        ],check=True,capture_output=True,text=True,timeout=180)
        media=json.loads(probe.stdout or '{}')
        streams=media.get('streams',[])
        if not any(s.get('codec_type')=='video' for s in streams):
            raise ValueError('El archivo no contiene una pista de video reconocible.')
        duration_value=None
        try:duration_value=float(media.get('format',{}).get('duration'))
        except (TypeError,ValueError):pass
        if not duration_value or duration_value<=0:
            durations=[]
            for stream in streams:
                try:durations.append(float(stream.get('duration')))
                except (TypeError,ValueError):pass
            durations=[d for d in durations if d>0]
            duration_value=max(durations) if durations else None
        if not duration_value:raise ValueError('FFprobe no pudo determinar la duración del video.')
        duration=int(duration_value)
        if not 1<=duration<=43200:raise ValueError('La duración del archivo debe ser de hasta 12 horas.')
        save_preview(folder,status='converting',duration=duration,message='Preparando una vista previa compatible para reproducir y buscar en la línea de tiempo…',progress=10)
        target=folder/'preview.part.mp4'
        video=next(s for s in streams if s.get('codec_type')=='video')
        audio=[s for s in streams if s.get('codec_type')=='audio']
        compatible=video.get('codec_name')=='h264' and all(s.get('codec_name')=='aac' for s in audio)
        encoding=['-c','copy'] if compatible else ['-vf',"scale=w='min(960,iw)':h=-2",'-c:v','libx264','-preset','ultrafast','-crf','30','-pix_fmt','yuv420p','-c:a','aac','-b:a','96k','-ac','2']
        run_bounded(['ffmpeg','-nostdin','-hide_banner','-loglevel','error','-y','-i',str(source),
            '-map','0:v:0','-map','0:a:0?',*encoding,'-movflags','+faststart','-f','mp4',str(target)],
            folder,cancel,21600,MAX_BYTES*2+64*1024**2)
        target.replace(folder/'preview.mp4')
        save_preview(folder,status='ready',duration=duration,message='Vista previa lista. La duración se detectó automáticamente.',progress=100)
    except Cancelled:
        return
    except Exception as exc:
        (folder/'preview.part.mp4').unlink(missing_ok=True)
        detail=str(exc)
        if isinstance(exc,subprocess.CalledProcessError):
            detail=(exc.stderr or str(exc))[-1200:]
        if folder.exists() and not cancel.is_set():save_preview(folder,status='failed',message='No se pudo preparar la vista previa. '+detail[:1200],progress=0)
    finally:
        with LOCK:
            if cancel.is_set():shutil.rmtree(folder,ignore_errors=True)
            PREVIEW_CANCEL.pop(folder.name,None)


def import_work(folder,url,cancel):
    try:
        download_video(url,folder,cancel,MAX_BYTES,lambda **kw:save_preview(folder,**kw))
        prepare_preview(folder,cancel)
    except Cancelled:pass
    except Exception as exc:
        if folder.exists() and not cancel.is_set():
            for p in folder.glob('download.*'):p.unlink(missing_ok=True)
            save_preview(folder,status='failed',progress=0,message=safe_detail(exc)[:1200])
    finally:
        with LOCK:
            if cancel.is_set():shutil.rmtree(folder,ignore_errors=True)
            PREVIEW_CANCEL.pop(folder.name,None)


def save(folder, **changes):
    with LOCK:
        path=folder/'job.json'; data=json.loads(path.read_text()) if path.exists() else {}
        data.update(changes); tmp=folder/'job.tmp'; tmp.write_text(json.dumps(data,ensure_ascii=False)); tmp.replace(path)
        return data

for path in ROOT.glob('*/job.json'):
    state=json.loads(path.read_text())
    if state['status'] in ('running','queued','uploading'):
        if state.get('pause_requested'):
            save(path.parent,status='paused',pause_requested=False,message='Análisis pausado por ti. Los bloques completados se conservan.')
        else:
            save(path.parent,status='failed',message='El servidor se reinició. Pulsa Reintentar si el video terminó de subir.')

for meta in PREVIEW_ROOT.glob('*/preview.json'):
    try:
        state=json.loads(meta.read_text(encoding='utf8'))
        if state.get('status') in ('uploading','downloading','probing','converting'):
            save_preview(meta.parent,status='failed',message='El motor se reinició mientras preparaba la vista previa. Abre Editar para volver a intentarlo.',progress=0)
    except (OSError,ValueError):
        shutil.rmtree(meta.parent,ignore_errors=True)

def work(folder,config):
    def update(**changes):
        with LOCK:
            # Serialize the last selection -> export transition with /pause.
            if changes.get('stage') and json.loads((folder/'job.json').read_text()).get('pause_requested'):
                raise SelectionPaused('Análisis pausado por ti. Los bloques completados se conservan.')
            return save(folder,**changes)
    try:
        save(folder,status='running')
        process(folder,config,update)
    except SelectionPaused as exc:
        save(folder,status='paused',pause_requested=False,message=str(exc),error_detail='')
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
        pm=re.fullmatch(r'/previews/([a-f0-9]{32})/files/preview\.mp4',path)
        em=re.fullmatch(r'/editing/files/([a-f0-9]{32})/output\.mp4',path)
        mm=re.fullmatch(r'/editing/media-files/([a-f0-9]{32})/(source\.mp4|source\.m4a)',path)
        if m or pm or em or mm:
            try:
                exp=int(q.get('expires',['0'])[0]); signature=q.get('signature',[''])[0]
                valid=hmac.new(TOKEN.encode(),f'{path}:{exp}'.encode(),hashlib.sha256).hexdigest()
                if exp<time.time() or not hmac.compare_digest(signature,valid): return self.reply({'error':'Enlace caducado.'},403)
                file=(EDITING.media.home/mm[1]/mm[2]) if mm else (EDITING.home/'tasks'/em[1]/'output.mp4') if em else (PREVIEW_ROOT/pm[1]/'preview.mp4') if pm else (ROOT/m[1]/m[2])
                if not file.is_file(): return self.reply({'error':'Archivo no encontrado.'},404)
                size=file.stat().st_size; begin=0; end=size-1; status=200
                r=self.headers.get('Range','')
                if r:
                    match=re.fullmatch(r'bytes=(\d+)-(\d*)',r)
                    if not match: return self.reply({'error':'Rango inválido'},416)
                    begin=int(match[1]); end=min(int(match[2]) if match[2] else end,end); status=206
                    if begin>end: return self.reply({'error':'Rango inválido'},416)
                self.send_response(status); self.cors(); self.send_header('Content-Type',{'.mp4':'video/mp4','.m4a':'audio/mp4','.jpg':'image/jpeg','.zip':'application/zip'}[file.suffix])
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
        if path=='/' or path in ('/app.js','/ai-status.js','/template-library.js','/studio.js','/timeline-model.js','/studio.css','/theme.js','/editing.js','/storage.js','/style.css','/template-vertical.svg','/fuego-b23.png','/clipforge-source.zip'):
            file=Path(__file__).parent.parent/'dist'/('index.html' if path=='/' else path[1:])
            body=file.read_bytes(); self.send_response(200); self.send_header('Content-Type',{'/':'text/html','/app.js':'text/javascript','/ai-status.js':'text/javascript','/template-library.js':'text/javascript','/studio.js':'text/javascript','/timeline-model.js':'text/javascript','/studio.css':'text/css','/theme.js':'text/javascript','/editing.js':'text/javascript','/storage.js':'text/javascript','/style.css':'text/css','/template-vertical.svg':'image/svg+xml','/fuego-b23.png':'image/png','/clipforge-source.zip':'application/zip'}[path]); self.send_header('Content-Length',str(len(body))); self.end_headers(); self.wfile.write(body); return
        if not self.authorized(): return
        if EDITING.handle(self,'GET',path,q):return
        if path=='/health':return self.reply({'ok':True,'version':VERSION,'individual_editing':True,'range_selection':True,'semantic':ai_ready(),'provider':next(iter(provider_chain()),ai_provider()),'fallback':','.join(provider_chain()[1:]) or None,'fallbacks':provider_chain()[1:],'url_import':True,'providers':{p:{'configured':provider_ready(p),'model':provider_model(p)} for p in DEFAULT_MODELS},'max_bytes':MAX_BYTES})
        if path=='/usage':return self.reply(usage_snapshot())
        if path=='/ai/status':
            try:return self.reply(ai_health())
            except (ValueError,ProcessingError) as exc:return self.reply({'error':str(exc)},400)
        pm=re.fullmatch(r'/previews/([a-f0-9]{32})',path)
        if pm:
            folder=PREVIEW_ROOT/pm[1]; meta=folder/'preview.json'
            if not meta.is_file():return self.reply({'error':'Vista previa no encontrada.'},404)
            state=json.loads(meta.read_text(encoding='utf8'))
            if state.get('status')=='ready':
                target=f'/previews/{pm[1]}/files/preview.mp4'; exp=int(time.time())+3600
                state['preview_url']=target+'?expires='+str(exp)+'&signature='+hmac.new(TOKEN.encode(),f'{target}:{exp}'.encode(),hashlib.sha256).hexdigest()
            return self.reply({k:v for k,v in state.items() if k not in ('path','source_path')})
        if path=='/jobs':
            with LOCK: jobs=[json.loads(f.read_text()) for f in ROOT.glob('*/job.json')]
            return self.reply(sorted(jobs,key=lambda x:x['created'],reverse=True))
        m=re.fullmatch(r'/jobs/([a-f0-9]{32})',path)
        if m and (ROOT/m[1]/'job.json').exists():
            job=json.loads((ROOT/m[1]/'job.json').read_text())
            usage_path=ROOT/m[1]/'ai-usage.json'
            if usage_path.exists():job['ai_usage']=json.loads(usage_path.read_text(encoding='utf8'))
            diagnostics=ROOT/m[1]/'ai-diagnostics.json'
            if diagnostics.exists():job['ai_diagnostics']=json.loads(diagnostics.read_text(encoding='utf8'))
            return self.reply(job)
        self.reply({'error':'No encontrado'},404)
    def do_POST(self):
        ep,eq=self.route()
        if EDITING.handle(self,'POST',ep,eq):return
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
        pause=re.fullmatch(r'/jobs/([a-f0-9]{32})/pause',path)
        if pause:
            with LOCK:
                folder=ROOT/pause[1]
                if not (folder/'job.json').exists():return self.reply({'error':'Trabajo no encontrado.'},404)
                job=json.loads((folder/'job.json').read_text())
                if job['status']!='running' or job.get('stage')!='select' or job['config']['mode']!='semantic':
                    return self.reply({'error':'Solo se puede pausar la selección de momentos con IA.'},409)
                # Remains active until the worker has cancelled requests and released slots.
                save(folder,pause_requested=True)
            return self.reply({'ok':True})
        retry=re.fullmatch(r'/jobs/([a-f0-9]{32})/retry',path)
        if retry:
            with LOCK:
                folder=ROOT/retry[1]
                if not (folder/'job.json').exists():return self.reply({'error':'Trabajo no encontrado.'},404)
                job=json.loads((folder/'job.json').read_text())
                if job['status'] not in ('failed','paused'):return self.reply({'error':'Solo se pueden reanudar trabajos pausados o fallidos.'},409)
                if not (folder/'source.video').exists():return self.reply({'error':'La subida no se completó. Elimina este trabajo y vuelve a subir el video.'},400)
                if any(json.loads(f.read_text())['status'] in ('uploading','queued','running') for f in ROOT.glob('*/job.json')):
                    return self.reply({'error':'Ya hay un trabajo activo. Espera a que termine.'},409)
                if any(json.loads(f.read_text()).get('status') in ('downloading','probing','converting') for f in PREVIEW_ROOT.glob('*/preview.json')):
                    return self.reply({'error':'Espera a que termine la importación.'},409)
                if job['config']['mode']=='semantic' and not ai_ready():return self.reply({'error':'Configura la clave de IA en .env y reinicia el motor.'},400)
                if job['config']['mode']=='semantic' and job['status']=='failed':
                    try:prepare_retry()
                    except (OSError,ValueError,ProcessingError) as exc:return self.reply({'error':safe_detail(exc)},400)
                save(folder,status='queued',pause_requested=False,message='Continuando desde el avance guardado',error_detail='',progress=0)
                POOL.submit(work,folder,job['config'])
            return self.reply({'ok':True})
        if path in ('/previews','/imports'):
            try:
                length=int(self.headers.get('Content-Length','0'))
                if not 0<length<=16000:raise ValueError('Solicitud inválida.')
                payload=json.loads(self.rfile.read(length))
                url=canonical_url(payload.get('url')) if path=='/imports' else None
                name=str(payload.get('name','Stream'))[:200]
                if any(json.loads(f.read_text())['status'] in ('uploading','queued','running') for f in ROOT.glob('*/job.json')):
                    raise ValueError('Espera a que termine el procesamiento activo antes de preparar otra vista previa.')
                with LOCK:
                    if any(json.loads(f.read_text())['status'] in ('uploading','queued','running') for f in ROOT.glob('*/job.json')):
                        raise ValueError('Espera a que termine el trabajo activo.')
                    now=time.time()
                    for old in PREVIEW_ROOT.iterdir():
                        meta=old/'preview.json'
                        try:created=float(json.loads(meta.read_text(encoding='utf8')).get('created',0))
                        except Exception:created=0
                        if now-created>43200 and old.name not in PREVIEW_CANCEL:shutil.rmtree(old,ignore_errors=True)
                    if any(json.loads(f.read_text(encoding='utf8')).get('status') in ('uploading','downloading','probing','converting') for f in PREVIEW_ROOT.glob('*/preview.json')):
                        raise ValueError('Ya hay una vista previa preparándose. Espera a que termine.')
                    ident=secrets.token_hex(16); folder=PREVIEW_ROOT/ident; folder.mkdir()
                    state=save_preview(folder,id=ident,name=name,created=now,status='downloading' if url else 'uploading',progress=0,message='Consultando enlace…' if url else 'Esperando el archivo de video.')
                    if url:
                        cancel=threading.Event();PREVIEW_CANCEL[ident]=cancel
                        PREVIEW_POOL.submit(import_work,folder,url,cancel)
                return self.reply(state,201)
            except (ValueError,KeyError,TypeError) as e:return self.reply({'error':str(e)},400)
        if path!='/jobs':return self.reply({'error':'No encontrado'},404)
        try:
            length=int(self.headers.get('Content-Length','0'))
            if not 0<length<=16000:raise ValueError('Solicitud inválida.')
            c=json.loads(self.rfile.read(length)); c['criterion']=str(c['criterion']).strip()
            if c.get('mode')=='semantic':c['ai_options']=ai_options(c.get('ai_options'))
            if c['mode'] not in ('keywords','semantic') or not 1<=len(c['criterion'])<=2000:raise ValueError('Criterio inválido.')
            for key in ('minimum','maximum','context'):c[key]=float(c[key])
            if not (5<=c['minimum']<=c['maximum']<=300 and 0<=c['context']<=30):raise ValueError('Duraciones inválidas.')
            c['range_start'],c['range_end']=processing_range(c)
            if c.get('language') not in ('es','en','',None):raise ValueError('Idioma inválido.')
            if c['mode']=='semantic' and not ai_ready():raise ValueError('Configura al menos una clave de un proveedor de la cadena en .env y reinicia el motor para usar criterios con IA.')
            # One active upload/analysis to protect the private server from disk exhaustion.
            with LOCK:
                if any(json.loads(f.read_text())['status'] in ('uploading','queued','running') for f in ROOT.glob('*/job.json')):
                    raise ValueError('Ya hay un stream en proceso. Espera a que termine.')
                if any(json.loads(f.read_text()).get('status') in ('downloading','probing','converting') for f in PREVIEW_ROOT.glob('*/preview.json')):
                    raise ValueError('Espera a que termine la importación o cancélala antes de analizar.')
                preview_id=str(c.get('preview_id','')).strip()
                preview_folder=PREVIEW_ROOT/preview_id if re.fullmatch(r'[a-f0-9]{32}',preview_id) else None
                preview_state=None
                if c.get('preview_id') and preview_folder is None:raise ValueError('Identificador de vista previa inválido.')
                if preview_folder:
                    meta=preview_folder/'preview.json'
                    if not meta.is_file():raise ValueError('La vista previa caducó. Vuelve a abrir Editar para prepararla otra vez.')
                    preview_state=json.loads(meta.read_text(encoding='utf8'))
                    if preview_state.get('status')!='ready' or not (preview_folder/'source.video').is_file():
                        raise ValueError('La vista previa aún no está lista. Espera a que termine de prepararse.')
                    c['range_start'],c['range_end']=processing_range(c,duration=float(preview_state['duration']))
                ident=secrets.token_hex(16); folder=ROOT/ident; folder.mkdir()
                if preview_folder:
                    try:(preview_folder/'source.video').replace(folder/'source.video')
                    except OSError:
                        shutil.rmtree(folder,ignore_errors=True)
                        raise ValueError('No se pudo transferir el video preparado al trabajo. Inténtalo de nuevo.')
                    job=save(folder,id=ident,name=str(c.get('name','Stream'))[:200],created=time.time(),status='queued',progress=0,message='Video preparado; en cola para analizar',clips=[],config=c)
                    shutil.rmtree(preview_folder,ignore_errors=True)
                    POOL.submit(work,folder,c)
                else:
                    job=save(folder,id=ident,name=str(c.get('name','Stream'))[:200],created=time.time(),status='uploading',progress=0,message='Esperando el archivo',clips=[],config=c)
            self.reply(job,201)
        except (ValueError,KeyError,TypeError,ProcessingError) as e:self.reply({'error':str(e)},400)
    def do_PUT(self):
        ep,eq=self.route()
        if EDITING.handle(self,'PUT',ep,eq):return
        if not self.authorized():return
        path,_=self.route()
        pm=re.fullmatch(r'/previews/([a-f0-9]{32})/source',path)
        if pm:
            folder=PREVIEW_ROOT/pm[1]; meta=folder/'preview.json'
            if not meta.is_file():return self.reply({'error':'Vista previa no encontrada.'},404)
            with LOCK:
                state=json.loads(meta.read_text(encoding='utf8'))
                if state.get('status')!='uploading':return self.reply({'error':'Esta vista previa ya recibió el archivo.'},409)
                save_preview(folder,status='uploading',message='Recibiendo video para preparar la vista previa.')
            try:
                size=int(self.headers.get('Content-Length','0'))
                if not 0<size<=MAX_BYTES:raise ValueError('El archivo está vacío o supera el límite del servidor.')
                remaining=size
                with (folder/'source.part').open('wb') as f:
                    while remaining:
                        chunk=self.rfile.read(min(8*1024*1024,remaining))
                        if not chunk:raise ValueError('Subida interrumpida.')
                        f.write(chunk);remaining-=len(chunk)
                (folder/'source.part').replace(folder/'source.video')
                save_preview(folder,status='probing',message='Video recibido. Detectando la duración real y preparando la vista previa…',progress=1)
                cancel=threading.Event();PREVIEW_CANCEL[folder.name]=cancel
                PREVIEW_POOL.submit(prepare_preview,folder,cancel)
                return self.reply({'ok':True,'status':'probing'},202)
            except Exception as e:
                (folder/'source.part').unlink(missing_ok=True)
                save_preview(folder,status='failed',message=str(e),progress=0)
                return self.reply({'error':str(e)},400)
        m=re.fullmatch(r'/jobs/([a-f0-9]{32})/source',path)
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
        ep,eq=self.route()
        if EDITING.handle(self,'DELETE',ep,eq):return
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
                try:versions=linked_versions(EDITING,clip[1],clip[2])
                except ValueError as e:return self.reply({'error':str(e)},409)
                temp=folder/'clips-delete.tmp'
                backup=folder/'clips-delete.bak'
                archive=folder/'clips.zip'
                try:
                    # Build before changing the job: a failed export leaves its clips intact.
                    if remaining:
                        with zipfile.ZipFile(temp,'w',compression=zipfile.ZIP_STORED,allowZip64=True) as z:
                            for c in remaining:z.write(folder/c['file'],c['file'])
                    remove_versions(versions)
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
                    return self.reply({'error':'No se pudo completar el borrado o actualizar el ZIP. Algunas versiones pueden haberse eliminado; revisa el espacio y los permisos y reintenta.'},500)
                for file in (folder/clip[2],folder/Path(clip[2]).with_suffix('.jpg'),backup):
                    file.unlink(missing_ok=True)
            return self.reply(job)
        pm=re.fullmatch(r'/previews/([a-f0-9]{32})',path)
        if pm:
            folder=PREVIEW_ROOT/pm[1]
            if not folder.is_dir():return self.reply({'error':'Vista previa no encontrada.'},404)
            with LOCK:
                cancel=PREVIEW_CANCEL.get(folder.name)
                if cancel:
                    cancel.set()
                    save_preview(folder,status='cancelled',message='Importación cancelada.')
                else:shutil.rmtree(folder,ignore_errors=True)
            return self.reply({'ok':True})
        m=re.fullmatch(r'/jobs/([a-f0-9]{32})',path)
        if not m or not (ROOT/m[1]/'job.json').exists():return self.reply({'error':'No encontrado'},404)
        with LOCK:
            folder=ROOT/m[1]; state=json.loads((folder/'job.json').read_text())
            if state['status'] in ('queued','running'):return self.reply({'error':'Espera a que finalice el procesamiento.'},409)
            try:
                versions=linked_versions(EDITING,m[1])
                remove_versions(versions)
                clear_job_cache(folder)
                shutil.rmtree(folder)
            except ValueError as e:return self.reply({'error':str(e)},409)
            except OSError:return self.reply({'error':'No se pudo completar el borrado. Algunas versiones pueden haberse eliminado; revisa los permisos y reintenta.'},500)
        self.reply({'ok':True})

if __name__=='__main__':ThreadingHTTPServer(('0.0.0.0',int(os.environ.get('PORT','8000'))),Handler).serve_forever()




