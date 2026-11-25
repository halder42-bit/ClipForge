"""Validated portable layers; v1 uses source time, v2 uses the edited timeline."""
import base64
import io
import math
import re
from PIL import Image


def number(value, low, high, label):
    if isinstance(value, bool):
        raise ValueError(label)
    result = float(value)
    if not math.isfinite(result) or not low <= result <= high:
        raise ValueError(label)
    return result


def sequence(rows, start, end):
    if not isinstance(rows, list) or not 1 <= len(rows) <= 500:
        raise ValueError('La timeline admite de 1 a 500 segmentos de video.')
    result = []
    for row in rows:
        if not isinstance(row, dict):
            raise ValueError('Segmento inválido.')
        a = number(row.get('start'), start, end, 'Inicio fuera del clip.')
        b = number(row.get('end'), start, end, 'Final fuera del clip.')
        if b - a < .039999:
            raise ValueError('Cada segmento debe durar al menos 0,04 s.')
        result.append((a, b))
    if not .25 <= sum(b-a for a, b in result) <= 600:
        raise ValueError('La edición debe durar entre 0,25 s y 10 minutos.')
    return result


def layers(rows, start, end, image_exists, media_lookup=None, version=1):
    if not isinstance(rows, list) or len(rows) > (550 if version == 2 else 50):
        raise ValueError('Máximo 50 capas y 500 bloques de subtítulos.')
    result = []
    allowed = ('text', 'image', 'video', 'audio', 'shape', 'caption') if version == 2 else ('text', 'image')
    if sum(isinstance(row, dict) and row.get('type') != 'caption' for row in rows) > 50:
        raise ValueError('Máximo 50 capas de texto, objetos o medios.')
    if sum(isinstance(row, dict) and row.get('type') == 'caption' for row in rows) > 500:
        raise ValueError('Máximo 500 bloques de subtítulos.')
    for row in rows:
        if not isinstance(row, dict) or row.get('type') not in allowed:
            raise ValueError('Tipo de capa inválido.')
        a = number(row.get('start'), start, end, 'Inicio de capa inválido.')
        b = number(row.get('end'), start, end, 'Final de capa inválido.')
        if b <= a:
            raise ValueError('La capa necesita una duración positiva.')
        x, y, width = (number(row.get(k, default), lo, 100, 'Posición o tamaño inválido.')
                       for k, default, lo in (('x', 50, 0), ('y', 50, 0), ('width', 40, 1)))
        layer = dict(id=str(row.get('id', ''))[:64], type=row['type'], start=a, end=b, x=x, y=y, width=width)
        if version == 2:
            layer.update(timebase='output', name=str(row.get('name', ''))[:100],
                         opacity=number(row.get('opacity', 100), 0, 100, 'Opacidad: 0 a 100.'),
                         track=int(number(row.get('track', 0), 0, 20, 'Pista: 0 a 20.')))
        if row['type'] in ('text', 'caption'):
            text, color = str(row.get('text', '')).strip(), str(row.get('color', '#ffffff'))
            size = number(row.get('size', 48), 12, 180, 'Tamaño de texto: 12 a 180.')
            if not text or len(text) > 300 or not re.fullmatch(r'#[a-fA-F0-9]{6}', color):
                raise ValueError('Texto o color de capa inválido.')
            layer.update(text=text, color=color, size=size)
            if row['type'] == 'caption':
                layer['generated'] = bool(row.get('generated', False))
        elif row['type'] == 'image':
            ident = str(row.get('image_id', ''))
            if not re.fullmatch('[a-f0-9]{32}', ident) or not image_exists(ident):
                raise ValueError('Selecciona una imagen PNG guardada.')
            layer['image_id'] = ident
        elif row['type'] in ('video', 'audio'):
            ident = str(row.get('media_id', ''))
            media = media_lookup(ident) if media_lookup and re.fullmatch('[a-f0-9]{32}', ident) else None
            if not media or media.get('status') != 'ready' or media.get('kind') != row['type']:
                raise ValueError('El recurso de video o audio no está disponible.')
            layer.update(media_id=ident, source_in=number(row.get('source_in', 0), 0, media['duration'], 'Recorte del recurso inválido.'),
                         volume=number(row.get('volume', 0 if row['type'] == 'video' else 100), 0, 200, 'Volumen: 0 a 200.'))
            # Template durations are proportional; media limits are enforced on export.
            if end != 1 and layer['source_in'] + b - a > media['duration'] + .05:
                raise ValueError('La capa dura más que el recurso. Recorta su borde final.')
        elif row['type'] == 'shape':
            shape, color = row.get('shape', 'rectangle'), str(row.get('color', '#ffffff'))
            if shape not in ('rectangle', 'rounded', 'ellipse') or not re.fullmatch(r'#[a-fA-F0-9]{6}', color):
                raise ValueError('Forma o color inválido.')
            layer.update(shape=shape, color=color, height=number(row.get('height', 15), 1, 100, 'Altura: 1 a 100.'))
        result.append(layer)
    return result


def composition(value, image_exists, media_lookup=None):
    if not isinstance(value, dict) or value.get('version') not in (1, 2) or set(value) - {'version', 'layers', 'audio_volume'}:
        raise ValueError('Composición de plantilla inválida.')
    version = value['version']
    return {'version': version, 'audio_volume': number(value.get('audio_volume', 100), 0, 200, 'Volumen: 0 a 200.'), 'layers': layers(value.get('layers', []), 0, 1, image_exists, media_lookup, version)}


def instantiate(value, start, end, media_lookup=None):
    output = (value or {}).get('version') == 2
    result = []
    for row in (value or {}).get('layers', []):
        a = (0 if output else start) + row['start'] * (end-start)
        b = (0 if output else start) + row['end'] * (end-start)
        if output and row['type'] in ('video', 'audio') and media_lookup:
            media = media_lookup(row['media_id'])
            if media:
                b = min(b, a + max(0, media['duration'] - row.get('source_in', 0)))
        if b > a:
            result.append({**row, 'start': a, 'end': b})
    return result


def thumbnail(value):
    if not value:
        return ''
    prefix = 'data:image/png;base64,'
    if not isinstance(value, str) or not value.startswith(prefix) or len(value) > 180000:
        raise ValueError('La miniatura debe ser un PNG de hasta 120 KB.')
    try:
        raw = base64.b64decode(value[len(prefix):], validate=True)
        if len(raw) > 120000:
            raise ValueError()
        with Image.open(io.BytesIO(raw)) as img:
            if img.format != 'PNG' or not 1 <= img.width <= 640 or not 1 <= img.height <= 640:
                raise ValueError()
            img.verify()
    except Exception as exc:
        raise ValueError('La miniatura PNG está dañada o supera 640×640.') from exc
    return value
