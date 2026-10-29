"""Bounded, cancellable public VOD imports. Never accepts arbitrary download URLs."""
import json, math, os, re, signal, subprocess, sys, time
from urllib.parse import urlsplit, parse_qs

class ImportFailure(ValueError): pass
class Cancelled(ImportFailure): pass

def canonical_url(value):
    if not isinstance(value,str) or len(value)>2048:raise ImportFailure('Enlace inválido.')
    try:
        u=urlsplit(value.strip()); host=(u.hostname or '').lower()
        if u.scheme not in ('https','http') or u.username or u.password or u.port:raise ValueError()
    except ValueError:raise ImportFailure('Usa un enlace público de YouTube, Twitch o Kick.') from None
    if host in ('youtube.com','www.youtube.com','m.youtube.com','youtu.be'):
        ident=u.path.strip('/') if host=='youtu.be' else parse_qs(u.query).get('v',[''])[0] if u.path=='/watch' else u.path.strip('/').split('/')[-1] if re.fullmatch(r'/(live|shorts)/[^/]+/?',u.path) else ''
        if re.fullmatch(r'[A-Za-z0-9_-]{11}',ident):return 'https://www.youtube.com/watch?v='+ident
    if host in ('twitch.tv','www.twitch.tv','m.twitch.tv'):
        if re.fullmatch(r'/videos/\d+/?',u.path):return 'https://www.twitch.tv'+u.path.rstrip('/')
    if host in ('kick.com','www.kick.com'):
        if re.fullmatch(r'/[A-Za-z0-9_-]+/videos/[a-fA-F0-9]{8}(?:-[a-fA-F0-9]{4}){3}-[a-fA-F0-9]{12}/?',u.path):return 'https://kick.com'+u.path.rstrip('/').lower()
    raise ImportFailure('Pega el enlace de un video guardado: YouTube, Twitch /videos/ID o Kick /canal/videos/ID. No se admiten canales ni directos en curso.')

def run_bounded(args, folder, cancel, timeout, max_bytes=None, on_line=None):
    """No shell; bound disk/time and terminate ffmpeg children on cancellation."""
    out=folder/'command.out'; err=folder/'command.err'
    with out.open('wb') as stdout, err.open('wb') as stderr:
        proc=subprocess.Popen(args,stdout=stdout,stderr=stderr,start_new_session=(os.name=='posix'))
        started=time.monotonic()
        offsets={out:0,err:0}; pending={out:b'',err:b''}
        try:
            while True:
                if cancel.is_set():raise Cancelled('Importación cancelada.')
                if time.monotonic()-started>timeout:raise ImportFailure('Se agotó el tiempo de importación. Inténtalo de nuevo o sube el archivo.')
                size=0
                for p in folder.iterdir():
                    try:
                        if p.is_file():size+=p.stat().st_size
                    except FileNotFoundError:pass # yt-dlp atomically renames completed fragments.
                if max_bytes and size>max_bytes:raise ImportFailure('El video supera el límite de espacio configurado. Usa un archivo más pequeño.')
                if out.stat().st_size>8*1024**2 or err.stat().st_size>8*1024**2:raise ImportFailure('La plataforma devolvió una respuesta demasiado grande.')
                finished=proc.poll() is not None
                if on_line:
                    for path in (out,err):
                        with path.open('rb') as reader:
                            reader.seek(offsets[path]); chunk=reader.read(); offsets[path]=reader.tell()
                        lines=(pending[path]+chunk).split(b'\n'); pending[path]=lines.pop()
                        for line in lines:on_line(line.decode('utf8',errors='replace'))
                if finished:break
                cancel.wait(.25)
            if proc.returncode:
                raise ImportFailure('No se pudo obtener el video. Puede estar borrado, ser privado, requerir inicio de sesión o estar bloqueado por la plataforma. Comprueba el enlace o sube el archivo.')
        finally:
            if proc.poll() is None:
                if os.name=='posix':
                    try:os.killpg(proc.pid,signal.SIGKILL)
                    except ProcessLookupError:pass
                else:proc.kill()
            proc.wait()
    return out.read_text(encoding='utf8',errors='replace')

def download_progress(line, update):
    if not line.startswith('CF_PROGRESS '):return
    try:
        status,done,total,estimate=json.loads(line[len('CF_PROGRESS '):])
        def positive(value):
            return isinstance(value,(int,float)) and not isinstance(value,bool) and math.isfinite(value) and value>0
        if status=='finished':
            update(download_percent=None,message='Pista descargada. Completando descarga y uniendo audio y video…')
            return
        if status!='downloading':return
        size=total if positive(total) else estimate if positive(estimate) else None
        percent=min(100,max(0,done/size*100)) if size and positive(done) else 0 if size and done==0 else None
        update(download_percent=percent,download_estimated=not positive(total),
               message='Descargando pista de video o audio…')
    except (ValueError,TypeError):return

def download_video(url, folder, cancel, max_bytes, update):
    url=canonical_url(url)
    common=[sys.executable,'-m','yt_dlp','--ignore-config','--no-playlist','--no-warnings',
            '--no-progress','--no-cache-dir','--socket-timeout','30','--retries','2',
            '--fragment-retries','2','--abort-on-unavailable-fragments','--js-runtimes','node',
            '--use-extractors','youtube,twitch:vod,kick:vod']
    update(status='downloading',message='Consultando el video guardado…',progress=0)
    raw=run_bounded(common+['--dump-single-json','--skip-download',url],folder,cancel,180,max_bytes)
    try:info=json.loads(raw)
    except ValueError:raise ImportFailure('No se pudo leer la información del video.') from None
    duration=info.get('duration')
    if info.get('_type','video')!='video' or info.get('is_live') or info.get('live_status') in ('is_live','is_upcoming','post_live'):
        raise ImportFailure('Espera a que termine el directo y esté disponible su grabación (VOD).')
    if not isinstance(duration,(int,float)) or not math.isfinite(duration) or not 1<=duration<=43200:
        raise ImportFailure('El enlace debe ser un video guardado de hasta 12 horas con duración conocida.')
    name=str(info.get('title') or 'Stream importado')[:200]
    update(name=name,duration=int(duration),message='Descargando '+name+'… El tiempo depende del tamaño y de la plataforma.',progress=5)
    # Prefer H.264/AAC for fast browser preview. Other codecs are converted later.
    args=common+['--progress','--newline','--progress-delta','1',
        '--progress-template','download:CF_PROGRESS [%(progress.status)j,%(progress.downloaded_bytes|null)j,%(progress.total_bytes|null)j,%(progress.total_bytes_estimate|null)j]',
        '--match-filter','!is_live & duration <= 43200','--max-filesize',str(max_bytes),
        '-f','bv*[height<=1080][vcodec^=avc1]+ba[acodec^=mp4a]/b[height<=1080][ext=mp4]/bv*[height<=1080]+ba/b[height<=1080]',
        '--merge-output-format','mp4','--remux-video','mp4','--restrict-filenames',
        '-o',str(folder/'download.%(ext)s'),'--print','after_move:filepath',url]
    run_bounded(args,folder,cancel,21600,max_bytes,on_line=lambda line:download_progress(line,update))
    target=folder/'download.mp4'
    if not target.is_file() or target.stat().st_size<1:raise ImportFailure('La descarga no produjo un video completo. Comprueba el tamaño o sube el archivo.')
    if cancel.is_set():raise Cancelled('Importación cancelada.')
    target.replace(folder/'source.video')
    for p in folder.glob('download.*'):p.unlink(missing_ok=True)
    return name
