"""Portable template layers. Times are fractions of the selected source range."""
import base64
import io
import math
import re
from PIL import Image


def layers(rows, start, end, image_exists):
    if not isinstance(rows, list) or len(rows) > 50:
        raise ValueError('La línea de tiempo admite hasta 50 capas de texto o imagen.')
    result = []
    for row in rows:
        if not isinstance(row, dict) or row.get('type') not in ('text', 'image'):
            raise ValueError('Tipo de capa inválido.')
        a, b = float(row.get('start')), float(row.get('end'))
        x, y, width = (float(row.get(k, v)) for k, v in (('x', 50), ('y', 50), ('width', 40)))
        if (not all(math.isfinite(v) for v in (a, b, x, y, width)) or not start <= a < b <= end
                or not 0 <= x <= 100 or not 0 <= y <= 100 or not 1 <= width <= 100):
            raise ValueError('Tiempo, posición o tamaño de capa inválido.')
        layer = dict(id=str(row.get('id', ''))[:64], type=row['type'], start=a, end=b, x=x, y=y, width=width)
        if row['type'] == 'text':
            text, color, size = str(row.get('text', '')).strip(), str(row.get('color', '#ffffff')), float(row.get('size', 48))
            if not text or len(text) > 300 or not re.fullmatch(r'#[a-fA-F0-9]{6}', color) or not math.isfinite(size) or not 12 <= size <= 180:
                raise ValueError('Texto, color o tamaño de capa inválido.')
            layer.update(text=text, color=color, size=size)
        else:
            ident = str(row.get('image_id', ''))
            if not re.fullmatch('[a-f0-9]{32}', ident) or not image_exists(ident):
                raise ValueError('Selecciona una imagen PNG guardada.')
            layer['image_id'] = ident
        result.append(layer)
    return result


def composition(value, image_exists):
    if not isinstance(value, dict) or value.get('version') != 1 or set(value) - {'version', 'layers'}:
        raise ValueError('Composición de plantilla inválida.')
    return {'version': 1, 'layers': layers(value.get('layers', []), 0, 1, image_exists)}


def instantiate(value, start, end):
    return [{**row, 'start': start + row['start'] * (end-start),
             'end': start + row['end'] * (end-start)} for row in (value or {}).get('layers', [])]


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
