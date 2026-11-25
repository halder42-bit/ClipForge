"""Compose explicit timeline layers on the final output clock."""
import math
from PIL import Image, ImageDraw, ImageFont


def ass_time(seconds):
    centis = round(max(0, seconds) * 100)
    hours, centis = divmod(centis, 360000)
    minutes, centis = divmod(centis, 6000)
    whole, fraction = divmod(centis, 100)
    return f'{hours}:{minutes:02d}:{whole:02d}.{fraction:02d}'


def captions_file(path, layers, width, height):
    header = f"""[Script Info]
ScriptType: v4.00+
PlayResX: {width}
PlayResY: {height}
WrapStyle: 0
[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,DejaVu Sans,48,&H00FFFFFF,&H00FFFFFF,&H00101010,&H00000000,-1,0,0,0,100,100,0,0,1,2,0,5,20,20,20,1
[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
"""
    lines = [header]
    for layer in layers:
        size = max(8, round(layer['size']*width/540))
        try:
            font = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', size)
        except OSError:
            font = ImageFont.load_default()
        rows, current = [], ''
        for word in layer['text'].split():
            candidate = (current + ' ' + word).strip()
            if current and font.getlength(candidate) > width*layer['width']/100:
                rows.append(current)
                current = word
            else:
                current = candidate
        if current:
            rows.append(current)
        # Backslashes and braces are text, never user-supplied ASS instructions.
        text = '\n'.join(rows).replace('\\', '＼').replace('{', '｛').replace('}', '｝').replace('\n', r'\N')
        color = layer['color'].lstrip('#')
        bgr = color[4:6] + color[2:4] + color[:2]
        alpha = round(255 * (1-layer.get('opacity', 100)/100))
        tags = (r'{\an5\pos(' + f"{width*layer['x']/100:.2f},{height*layer['y']/100:.2f}" +
                r')\q2\fs' + str(size) +
                r'\c&H' + bgr + r'&\alpha&H' + f'{alpha:02X}' + '&}')
        for a, b in layer.get('ranges', [(layer['start'], layer['end'])]):
            lines.append(f"Dialogue: {layer.get('track', 0)},{ass_time(a)},{ass_time(b)},Default,,0,0,0,,{tags}{text}\n")
    path.write_text(''.join(lines), encoding='utf8')


def shape_file(path, layer, width, height):
    canvas = Image.new('RGBA', (width, height))
    draw = ImageDraw.Draw(canvas)
    w, h = width*layer['width']/100, height*layer['height']/100
    x, y = (width-w)*layer['x']/100, (height-h)*layer['y']/100
    box = (round(x), round(y), round(x+w), round(y+h))
    if layer['shape'] == 'ellipse':
        draw.ellipse(box, fill=layer['color'])
    elif layer['shape'] == 'rounded':
        draw.rounded_rectangle(box, radius=max(1, round(min(w, h)*.15)), fill=layer['color'])
    else:
        draw.rectangle(box, fill=layer['color'])
    canvas.save(path)


def compose(editor, folder, layers, width, height, length, args, graph, last, input_index,
            audio, normalize, base_volume=100):
    audio_inputs = []
    has_mixed_audio = any(x['type'] in ('audio', 'video') and x.get('volume', 0) > 0 for x in layers)
    mix = has_mixed_audio or base_volume != 100
    if mix and audio:
        graph += f';[0:a]volume={base_volume/100},aresample=48000,apad,atrim=duration={length}[originalaudio]'
        audio_inputs.append('originalaudio')
    manual_captions = []
    caption_group = 0
    def flush_captions():
        nonlocal graph, last, caption_group
        if not manual_captions:
            return
        path = folder / f'timeline-captions-{caption_group}.ass'
        captions_file(path, manual_captions, width, height)
        escaped = str(path.resolve()).replace('\\', '/').replace(':', r'\:').replace("'", r"\'")
        label = f'manualcaptions{caption_group}'
        graph += f";[{last}]ass='{escaped}'[{label}]"
        last = label
        caption_group += 1
        manual_captions.clear()
    for index, layer in enumerate(sorted(layers, key=lambda row: row.get('track', 0))):
        intervals = layer.get('ranges', [])
        if not intervals:
            continue
        if layer['type'] == 'caption':
            manual_captions.append(layer)
            continue
        flush_captions()
        start, end = intervals[0][0], intervals[-1][1]
        span = end-start
        if span <= 0:
            continue
        enable = '+'.join(f'gte(t,{a:.6f})*lt(t,{b:.6f})' for a, b in intervals)
        opacity = layer.get('opacity', 100)/100
        kind = layer['type']
        if kind in ('video', 'audio'):
            item = editor.media.get(layer['media_id'])
            if not item:
                raise ValueError('Un recurso de la timeline ya no existe.')
            suffix = '.mp4' if kind == 'video' else '.m4a'
            source = folder / ('media-' + layer['media_id'] + suffix)
            args += ['-ss', str(layer.get('source_in', 0)), '-t', str(span), '-i', str(source)]
            if layer.get('volume', 0) > 0 and item.get('audio'):
                graph += (f';[{input_index}:a]atrim=duration={span},asetpts=PTS-STARTPTS,'
                          f'aresample=48000,volume={layer["volume"]/100},'
                          f'adelay={round(start*1000)}:all=1,apad,atrim=duration={length}[music{index}]')
                audio_inputs.append('music'+str(index))
            if kind == 'video':
                w = max(2, round(width*layer['width']/100)//2*2)
                graph += (f';[{input_index}:v]trim=duration={span},setpts=PTS-STARTPTS+{start}/TB,'
                          f'scale={w}:-2,setsar=1,format=rgba,colorchannelmixer=aa={opacity}[layer{index}];'
                          f'[{last}][layer{index}]overlay=x=(W-w)*{layer["x"]/100}:y=(H-h)*{layer["y"]/100}:'
                          f"enable='{enable}':eof_action=pass[timeline{index}]")
                last = 'timeline'+str(index)
            input_index += 1
            continue
        if kind == 'text':
            from editing import write_text_layer
            overlay = folder / f'timeline-text-{index}.png'
            write_text_layer(overlay, layer, width, height)
        elif kind == 'shape':
            overlay = folder / f'timeline-shape-{index}.png'
            shape_file(overlay, layer, width, height)
        else:
            overlay = editor.logo_path(layer['image_id'])
            if not overlay.is_file():
                raise ValueError('Una imagen de la timeline ya no existe.')
        args += ['-loop', '1', '-t', str(length), '-i', str(overlay)]
        prefix = f'scale={max(2, round(width*layer["width"]/100))}:-1,' if kind == 'image' else ''
        x = f'(W-w)*{layer["x"]/100}' if kind == 'image' else '0'
        y = f'(H-h)*{layer["y"]/100}' if kind == 'image' else '0'
        graph += (f';[{input_index}:v]{prefix}format=rgba,colorchannelmixer=aa={opacity}[layer{index}];'
                  f"[{last}][layer{index}]overlay=x={x}:y={y}:enable='{enable}':eof_action=repeat[timeline{index}]")
        last = 'timeline'+str(index)
        input_index += 1
    flush_captions()
    audio_label = None
    if mix:
        if not audio_inputs:
            graph += f';anullsrc=r=48000:cl=stereo,atrim=duration={length}[silentmix]'
            audio_inputs = ['silentmix']
        labels = ''.join('['+x+']' for x in audio_inputs)
        graph += f';{labels}amix=inputs={len(audio_inputs)}:duration=longest:dropout_transition=0:normalize=0'
        if normalize:
            graph += ',loudnorm=I=-16:TP=-1.5:LRA=11'
        graph += f',alimiter=limit=0.98:level=false,apad,atrim=duration={length}[mixedaudio]'
        audio_label = '[mixedaudio]'
    return graph, last, input_index, audio_label
