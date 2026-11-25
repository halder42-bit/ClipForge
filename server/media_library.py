"""Local, bounded uploads for the editing timeline. Never fetch remote media URLs."""
import hashlib
import hmac
import json
import math
import re
import secrets
import shutil
import subprocess
import time
from pathlib import Path


class MediaLibrary:
    def __init__(self, editor):
        self.editor = editor
        self.home = editor.home / 'media'
        self.home.mkdir(exist_ok=True)
        for path in self.home.glob('*/state.json'):
            try:
                item = json.loads(path.read_text())
                if item['status'] in ('uploading', 'processing'):
                    self.save(path.parent, status='failed', message='La importación se interrumpió al reiniciar. Elimina el recurso e impórtalo de nuevo.')
                    (path.parent / 'upload.part').unlink(missing_ok=True)
            except (ValueError, OSError, KeyError):
                pass

    def save(self, folder, **changes):
        with self.editor.lock:
            path = folder / 'state.json'
            state = json.loads(path.read_text()) if path.exists() else {}
            state.update(changes)
            temporary = folder / 'state.tmp'
            temporary.write_text(json.dumps(state, ensure_ascii=False), encoding='utf8')
            temporary.replace(path)
            return state

    def get(self, ident):
        if not isinstance(ident, str) or not re.fullmatch('[a-f0-9]{32}', ident):
            return None
        path = self.home / ident / 'state.json'
        return json.loads(path.read_text()) if path.is_file() else None

    def path(self, item):
        return self.home / item['id'] / ('source.mp4' if item['kind'] == 'video' else 'source.m4a')

    def public(self, item):
        item = dict(item)
        if item['status'] == 'ready':
            path = '/editing/media-files/' + item['id'] + '/' + self.path(item).name
            expiry = int(time.time()) + 3600
            signature = hmac.new(self.editor.token.encode(), f'{path}:{expiry}'.encode(), hashlib.sha256).hexdigest()
            item['url'] = f'{path}?expires={expiry}&signature={signature}'
        return item

    def referenced(self, ident, image=False):
        key = 'image_id' if image else 'media_id'
        for template in self.editor.library('templates'):
            if (image and template.get('settings', {}).get('logo_id') == ident) or any(
                    layer.get(key) == ident for layer in template.get('composition', {}).get('layers', [])):
                return 'La plantilla «' + template['name'] + '» utiliza este recurso. Retíralo de esa plantilla primero.'
        for path in (self.editor.home / 'tasks').glob('*/state.json'):
            item = json.loads(path.read_text())
            if item.get('status') in ('running', 'queued'):
                config = item.get('config', {})
                if (image and config.get('settings', {}).get('logo_id') == ident) or any(
                        layer.get(key) == ident for layer in config.get('timeline', {}).get('layers', [])):
                    return 'Una edición en curso utiliza este recurso. Espera a que termine.'
        return ''

    def import_file(self, folder):
        item = self.get(folder.name)
        try:
            raw = folder / 'upload.part'
            probe = subprocess.run(['ffprobe', '-v', 'error', '-protocol_whitelist', 'file,pipe',
                '-show_entries', 'format=duration:stream=codec_type,width,height', '-of', 'json', str(raw)],
                check=True, capture_output=True, text=True, timeout=45)
            info = json.loads(probe.stdout)
            duration = float(info['format']['duration'])
            if not math.isfinite(duration) or not .1 <= duration <= 600:
                raise ValueError('El recurso debe durar entre 0,1 segundos y 10 minutos.')
            streams = info.get('streams', [])
            video = next((s for s in streams if s['codec_type'] == 'video'), None)
            audio = any(s['codec_type'] == 'audio' for s in streams)
            if item['kind'] == 'video' and not video:
                raise ValueError('El archivo no contiene video.')
            if item['kind'] == 'audio' and not audio:
                raise ValueError('El archivo no contiene audio.')
            if video and (video['width'] > 7680 or video['height'] > 7680):
                raise ValueError('El recurso supera la resolución admitida.')
            target = self.path(item)
            args = ['ffmpeg', '-nostdin', '-v', 'error', '-y', '-protocol_whitelist', 'file,pipe', '-i', str(raw)]
            if item['kind'] == 'video':
                args += ['-map', '0:v:0', '-map', '0:a:0?', '-vf',
                    "scale=w='min(1920,iw)':h='min(1920,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2,setsar=1",
                    '-c:v', 'libx264', '-threads', '2', '-preset', 'veryfast', '-crf', '18', '-pix_fmt', 'yuv420p']
            else:
                args += ['-vn', '-map', '0:a:0']
            args += ['-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart',
                     '-progress', 'pipe:1', '-nostats', str(target)]
            self.save(folder, progress=5, message='Preparando el recurso para reproducir y exportar…')
            def progress(line):
                if line.startswith('out_time_us='):
                    try:
                        self.save(folder, progress=min(99, 5 + int(float(line.split('=')[1]) / 1e6 / duration * 94)))
                    except ValueError:
                        pass
            self.editor.command(folder, args, timeout=900, on_line=progress)
            self.save(folder, status='ready', duration=duration, audio=audio,
                      width=video['width'] if video else 0, height=video['height'] if video else 0,
                      progress=100, message='Recurso listo.')
        except Exception as exc:
            self.path(item).unlink(missing_ok=True)
            self.save(folder, status='failed', progress=0, message=self.editor_error(exc))
        finally:
            (folder / 'upload.part').unlink(missing_ok=True)

    @staticmethod
    def editor_error(exc):
        # No provider secrets or uploaded filenames in subprocess diagnostics.
        from pipeline import safe_detail
        return safe_detail(exc)[:1000]

    def snapshot(self, folder, layers):
        for ident in {x['media_id'] for x in layers if x['type'] in ('audio', 'video')}:
            item = self.get(ident)
            if not item or item['status'] != 'ready':
                raise ValueError('Un recurso ya no está disponible.')
            source = self.path(item)
            target = folder / ('media-' + ident + source.suffix)
            try:
                target.hardlink_to(source)
            except OSError:
                shutil.copyfile(source, target)

    def handle(self, h, method, path):
        match = re.fullmatch(r'/editing/media/([a-f0-9]{32})(/source)?', path)
        if path != '/editing/media' and not match:
            return False
        if method == 'GET':
            if match:
                item = self.get(match[1])
                if not item:
                    h.reply({'error': 'Recurso no encontrado.'}, 404)
                else:
                    h.reply(self.public(item))
            else:
                h.reply({'items': [self.public(json.loads(p.read_text())) for p in sorted(self.home.glob('*/state.json'))]})
            return True
        if method == 'POST' and not match:
            n = int(h.headers.get('Content-Length', '0'))
            if not 0 < n <= 2048:
                raise ValueError('Datos de importación inválidos.')
            data = json.loads(h.rfile.read(n))
            if data.get('kind') not in ('audio', 'video'):
                raise ValueError('Selecciona un archivo de video o audio.')
            with self.editor.lock:
                existing = [json.loads(p.read_text()) for p in self.home.glob('*/state.json')]
                if len(existing) >= 100:
                    raise ValueError('Máximo 100 recursos. Elimina los que ya no necesites.')
                if sum(x['status'] in ('processing', 'uploading') and time.time()-x['created'] < 900 for x in existing) >= 2:
                    raise ValueError('Espera a que termine una de las importaciones.')
                if shutil.disk_usage(self.home).free < 1024**3:
                    raise ValueError('Necesitas al menos 1 GB libre para importar.')
                ident = secrets.token_hex(16)
                folder = self.home / ident
                folder.mkdir()
                item = self.save(folder, id=ident, kind=data['kind'], name=str(data.get('name', 'Recurso'))[:100],
                                 status='uploading', created=time.time(), progress=0, message='Esperando archivo…')
            h.reply(item, 201)
            return True
        if method == 'PUT' and match and match[2]:
            with self.editor.lock:
                item = self.get(match[1])
                if not item or item['status'] != 'uploading':
                    raise ValueError('Esta importación ya recibió un archivo.')
                folder = self.home / item['id']
                self.save(folder, status='processing', message='Recibiendo archivo…')
            try:
                size = int(h.headers.get('Content-Length', '0'))
                maximum = (200 if item['kind'] == 'video' else 50) * 1024**2
                if not 0 < size <= maximum:
                    raise ValueError('Máximo 200 MB para video o 50 MB para audio.')
                h.connection.settimeout(120)
                with (folder / 'upload.part').open('wb') as target:
                    while size:
                        chunk = h.rfile.read(min(size, 1024**2))
                        if not chunk:
                            raise ValueError('La subida se interrumpió.')
                        target.write(chunk)
                        size -= len(chunk)
                self.editor.pool.submit(self.import_file, folder)
                h.reply({'id': item['id']}, 202)
            except Exception as exc:
                (folder / 'upload.part').unlink(missing_ok=True)
                self.save(folder, status='failed', message=str(exc))
                raise
            return True
        if method == 'DELETE' and match and not match[2]:
            with self.editor.lock:
                item = self.get(match[1])
                if not item:
                    h.reply({'ok': True})
                    return True
                if item['status'] == 'processing':
                    raise ValueError('Espera a que termine la importación.')
                reason = self.referenced(match[1])
                if reason:
                    raise ValueError(reason)
                shutil.rmtree(self.home / match[1])
            h.reply({'ok': True})
            return True
        h.reply({'error': 'Método no admitido.'}, 405)
        return True
