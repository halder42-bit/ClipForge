"""Local, data-only editing recipes and shared timeline/geometry helpers."""
import json, math, re, unicodedata

EXTRA_DEFAULTS = dict(zoom=100, focus_x=50, focus_y=50, title='', title_y=12,
    title_size=48, title_color='#ffffff', title_bg_enabled=False, title_bg_color='#ffffff',
    title_bg_shape='rounded', title_bg_fit='fit', title_bg_opacity=100, title_bg_padding=18,
    logo_id='', logo_x=88, logo_y=12, logo_width=16, logo_placement='overlay',
    remove_silence=False, silence_db=-35, silence_min=.5, silence_padding=.12,
    remove_fillers=False, filler_words='eh, em, este, o sea', fps=60,
    caption_words=4, caption_y=84, caption_outline=2, caption_shadow=1, caption_case='title')
BOUNDS = dict(zoom=(100,400), focus_x=(0,100), focus_y=(0,100), title_y=(5,95),
    title_size=(20,100), title_bg_opacity=(0,100), title_bg_padding=(0,60),
    logo_x=(0,100), logo_y=(0,100), logo_width=(3,100),
    silence_db=(-60,-15), silence_min=(.2,3), silence_padding=(0,.5),
    caption_words=(1,8), caption_y=(5,95), caption_outline=(0,8), caption_shadow=(0,8))
CAPTION_KEYS = ('caption','font_size','color','highlight','position','caption_words','caption_y','caption_outline','caption_shadow','caption_case')

def extra_value(key, value):
    if key in BOUNDS:
        lo,hi=BOUNDS[key]
        if isinstance(value,bool) or not isinstance(value,(int,float)) or not math.isfinite(value) or not lo<=value<=hi:
            raise ValueError(f'{key}: usa un número entre {lo} y {hi}.')
        return int(value) if key=='caption_words' else value
    if key in ('remove_silence','remove_fillers','title_bg_enabled'):
        if not isinstance(value,bool):raise ValueError(key+': usa verdadero o falso.')
    elif key=='fps':
        if isinstance(value,bool) or value not in (30,60):raise ValueError('FPS debe ser 30 o 60.')
    elif key in ('title','filler_words'):
        if not isinstance(value,str) or len(value)>(140 if key=='title' else 200):raise ValueError('Texto demasiado largo: '+key)
        value=value.replace('\n',' ').replace('\r',' ')
    elif key in ('title_color','title_bg_color'):
        if not isinstance(value,str) or not re.fullmatch('#[a-fA-F0-9]{6}',value):raise ValueError('Color de título inválido.')
    elif key=='caption_case':
        if value not in ('upper','lower','title'):raise ValueError('Formato de mayúsculas de subtítulos inválido.')
    elif key=='title_bg_shape':
        if value not in ('square','rounded'):raise ValueError('Forma de fondo del título inválida.')
    elif key=='title_bg_fit':
        if value not in ('fit','wide'):raise ValueError('Ancho de fondo del título inválido.')
    elif key=='logo_id':
        if not isinstance(value,str) or (value and not re.fullmatch('[a-f0-9]{32}',value)):raise ValueError('Logo inválido.')
    elif key=='logo_placement':
        if value not in ('overlay','below_video'):raise ValueError('Ubicación del logo inválida.')
    else:raise ValueError('Ajuste no admitido: '+key)
    return value

def plain(text):
    return ''.join(c for c in unicodedata.normalize('NFD',text.lower()) if unicodedata.category(c)!='Mn')

def local_recipe(text, validate):
    if not isinstance(text,str) or not 1<=len(text)<=20000:raise ValueError('Usa instrucciones de hasta 20.000 caracteres.')
    block=re.search(r'```(?:json)?\s*(\{.*?\})\s*```',text,re.S)
    raw=block.group(1) if block else text.strip()
    if raw.startswith('{'):
        data=json.loads(raw)
        if not isinstance(data,dict):raise ValueError('La receta debe ser un objeto.')
        source=data.get('settings',data)
        if not isinstance(source,dict):raise ValueError('Los ajustes de la receta deben ser un objeto.')
        unsupported=[]
        if isinstance(source.get('fit'),str) and source['fit'] not in ('contain','cover'):
            unsupported.append(f'Encuadre no reconocido: «{source["fit"]}»; revísalo en la interfaz.')
            source={k:v for k,v in source.items() if k!='fit'}
        settings=validate(source,True)
        return dict(settings=settings,description='Receta estructurada importada sin IA.',unsupported=unsupported,provider='local')
    result={};unknown=[]
    aliases={'formato':'aspect','encuadre':'fit','escala':'zoom','zoom':'zoom','titulo':'title','texto superior':'title',
        'subtitulos':'caption','tamano de letra':'font_size','color':'color','posicion':'position','normalizar':'normalize',
        'fondo del titulo':'title_bg_enabled','color de fondo del titulo':'title_bg_color','forma del fondo':'title_bg_shape',
        'ancho del fondo':'title_bg_fit','mayusculas':'caption_case','capitalizacion':'caption_case',
        'eliminar silencios':'remove_silence','eliminar espacios mudos':'remove_silence','espacios mudos':'remove_silence','eliminar muletillas':'remove_fillers','muletillas':'filler_words','normalizar volumen':'normalize','posicion de subtitulos':'position'}
    values={'9:16':'vertical','16:9':'landscape','1:1':'square','original':'original','centrado':'cover','llenar':'cover',
        'conservar':'contain','conservar todo':'contain','original limpio':'original','original hasta 1920 px':'original','bandas negras':'contain','mantener todo':'contain','recortar al centro':'cover','llenar recortando':'cover','rellenar':'cover','zoom al centro':'cover','pop':'pop','animados':'pop','palabra destacada':'karaoke','sin subtitulos':'none',
        'clasicos':'plain','animados pop':'pop','subtitulos animados':'pop','arriba':'top','abajo':'bottom','centro':'center','centrado':'center',
        'redondeado':'rounded','esquinas redondeadas':'rounded','cuadrado':'square','acompañar el texto':'fit','ajustado al texto':'fit','ancho fijo':'wide',
        'tt mayusculas':'upper','mayusculas':'upper','tt minusculas':'lower','minusculas':'lower','titulo':'title','tt':'title','si':True,'true':True,'no':False,'false':False}
    for line in text.splitlines():
        line=re.sub(r'\*{1,2}|__|`','',line.strip().lstrip('-* ')).strip()
        if not line or line.startswith('#'):continue
        match=re.match(r'([^:]+):\s*(.+)',line)
        if match:
            key=plain(match[1].strip());key=aliases.get(key,key);v=match[2].strip().strip('"')
            if key in EXTRA_DEFAULTS or key in ('aspect','fit','caption','font_size','color','highlight','position','normalize'):
                if key not in ('title','filler_words','logo_id'):
                    normalized=plain(v);v=values.get(normalized,v)
                    if key=='fit' and any(x in normalized for x in ('conservar todo','conservar el cuadro','sin recortar','mantener el video completo','bandas negras')):v='contain'
                    if key=='fit' and any(x in normalized for x in ('centrar al hablante','centrar persona','recorte central','recortar al centro','rellenar','llenar el cuadro')):v='cover'
                    if key=='aspect':
                        normalized=plain(v)
                        v='vertical' if '9:16' in normalized or normalized in ('vertical','portrait') else 'landscape' if '16:9' in normalized or normalized in ('horizontal','landscape') else 'square' if '1:1' in normalized or normalized in ('cuadrado','square') else 'original' if normalized.startswith('original') or normalized in ('auto','automatico') else v
                    if key=='caption':
                        normalized=plain(v)
                        v='none' if normalized.startswith(('ninguno','sin subtitulo','desactivado')) else 'karaoke' if 'karaoke' in normalized or 'palabra destacada' in normalized else 'pop' if 'pop' in normalized or 'animad' in normalized else 'plain' if normalized in ('clasico','clasicos','normal','blanco') else v
                    if isinstance(v,str) and re.fullmatch(r'-?\d+(?:[.,]\d+)?%?(?:px)?',v):v=float(re.sub(r'(?i)(%|px)$','',v).replace(',','.'))
                try:validate({key:v},True)
                except (ValueError,TypeError):
                    unknown.append(f'Ajuste no reconocido en «{line[:180]}»; no se aplicó automáticamente.')
                    continue
                result[key]=v;continue
        t=plain(line);found=False
        for ratio,aspect in [('9:16','vertical'),('16:9','landscape'),('1:1','square')]:
            if ratio in t:result['aspect']=aspect;found=True
        m=re.search(r'(?:zoom|escala)\D{0,15}(\d+(?:[.,]\d+)?)\s*%',t)
        if m:result['zoom']=float(m[1].replace(',','.'));found=True
        if re.search(r'(?:eliminar|quitar|cortar|sin) (?:los )?(?:silencios|espacios mudos|espacios muertos)',t) or re.search(r'eliminacion(?: inteligente)? de (?:los )?(?:silencios|espacios mudos)',t):result['remove_silence']=True;found=True
        if re.search(r'(?:eliminar|quitar|sin) (?:las )?muletillas',t):result['remove_fillers']=True;found=True
        if 'subtitulo' in t:
            result['caption']='none' if 'sin subtitulo' in t else 'karaoke' if 'destacad' in t else 'pop' if 'pop' in t or 'animad' in t else 'plain';found=True
        # Natural language is not silently treated as an exact recipe.
        if line and not found:unknown.append(('Revisar interpretación: ' if found else 'No interpretado: ')+line[:250])
    if not result:raise ValueError('No se reconocieron ajustes. Usa líneas como «formato: 9:16», «zoom: 316%», «subtitulos: pop» o importa un JSON exportado por ClipForge.')
    return dict(settings=validate(result,True),description='Interpretación local: revisa los ajustes antes de guardar.',unsupported=unknown[:30],provider='local')

def geometry(settings, width, height, out_w, out_h):
    factor=(max if settings['fit']=='cover' else min)(out_w/width,out_h/height)*settings['zoom']/100
    sw=max(2,math.ceil(width*factor/2)*2);sh=max(2,math.ceil(height*factor/2)*2)
    pw=max(sw,out_w);ph=max(sh,out_h)
    x=round((pw-out_w)*settings['focus_x']/100);y=round((ph-out_h)*settings['focus_y']/100)
    return f'scale={sw}:{sh},pad={pw}:{ph}:(ow-iw)/2:(oh-ih)/2:color=black,crop={out_w}:{out_h}:{x}:{y},setsar=1'

def content_bounds(settings, source_width, source_height, out_width, out_height):
    """Return the visible vertical source-video area after the same scale/pad/crop as geometry()."""
    factor=(max if settings['fit']=='cover' else min)(out_width/source_width,out_height/source_height)*settings['zoom']/100
    scaled_height=max(2,math.ceil(source_height*factor/2)*2)
    padded_height=max(scaled_height,out_height)
    crop_y=round((padded_height-out_height)*settings['focus_y']/100)
    pad_top=(padded_height-scaled_height)/2
    top=max(0,round(pad_top-crop_y))
    bottom=min(out_height,round(pad_top+scaled_height-crop_y))
    return top,max(top+1,bottom)


def keep_intervals(length, removals):
    merged=[]
    for a,b in sorted((max(0,a),min(length,b)) for a,b in removals):
        if b-a<.02:continue
        if merged and a<=merged[-1][1]+.02:merged[-1]=(merged[-1][0],max(b,merged[-1][1]))
        else:merged.append((a,b))
    keeps=[];pos=0
    for a,b in merged:
        if a-pos>=.04:keeps.append((pos,a))
        pos=max(pos,b)
    if length-pos>=.04:keeps.append((pos,length))
    if not keeps or sum(b-a for a,b in keeps)<.25:raise ValueError('La limpieza quitaría todo el clip. Reduce la sensibilidad o desactívala.')
    if len(keeps)>120:raise ValueError('Hay más de 120 cortes. Usa un tramo más corto o aumenta la duración mínima del silencio.')
    return keeps

def speech_gap_removals(length, speech, min_silence, padding):
    """Cut gaps between locally detected speech intervals while preserving a voice margin."""
    if not math.isfinite(length) or length<=0:return []
    min_silence=max(0,float(min_silence));padding=max(0,float(padding))
    intervals=[]
    for region in speech:
        try:start,end=float(region['start']),float(region['end'])
        except (KeyError,TypeError,ValueError):continue
        if not math.isfinite(start) or not math.isfinite(end):continue
        start=max(0,min(length,start));end=max(0,min(length,end))
        if end>start:intervals.append((start,end))
    if not intervals:return []
    intervals.sort()
    merged=[]
    for start,end in intervals:
        if merged and start-merged[-1][1]<min_silence:
            merged[-1]=(merged[-1][0],max(merged[-1][1],end))
        else:merged.append((start,end))
    removals=[]
    first=merged[0][0]
    if first>=min_silence:
        end=max(0,first-padding)
        if end>=.02:removals.append((0,end))
    for (_,previous_end),(next_start,_) in zip(merged,merged[1:]):
        if next_start-previous_end>=min_silence:
            start=min(next_start,previous_end+padding);end=max(previous_end,next_start-padding)
            if end-start>=.02:removals.append((start,end))
    last=merged[-1][1]
    if length-last>=min_silence:
        start=min(length,last+padding)
        if length-start>=.02:removals.append((start,length))
    return removals


def filler_intervals(cues, phrases):
    words=[w for c in cues for w in c.get('words',[])]
    normalize=lambda s:re.sub(r'[^\w\s]','',plain(s)).strip()
    tokens=[normalize(w['word']) for w in words];cuts=[]
    for phrase in phrases.split(','):
        target=normalize(phrase).split()
        if not target:continue
        for i in range(len(words)-len(target)+1):
            if tokens[i:i+len(target)]==target:
                cuts.append((max(0,words[i]['start']-.015),words[i+len(target)-1]['end']+.015))
    return cuts

def remap_cues(cues, keeps):
    out=[];offset=0
    for a,b in keeps:
        for c in cues:
            x,y=max(a,c['start']),min(b,c['end'])
            if y<=x:continue
            words=[]
            for w in c.get('words',[]):
                u,v=max(a,w['start']),min(b,w['end'])
                if v>u:words.append({**w,'start':offset+u-a,'end':offset+v-a})
            out.append(dict(start=offset+x-a,end=offset+y-a,text=' '.join(w['word'] for w in words) if c.get('words') else c['text'],words=words))
        offset+=b-a
    return out

def caption_recipe(text, validate):
    """Import supported ASS appearance, never execute user ASS drawing/filter commands."""
    if len(text)>200000:raise ValueError('Estilo: máximo 200 KB.')
    if text.lstrip().startswith('{'):
        data=json.loads(text);settings=validate(data.get('settings',data),True)
        if any(k not in CAPTION_KEYS for k in settings):raise ValueError('El estilo solo puede contener ajustes de subtítulos.')
        return dict(settings=settings,description='Estilo de subtítulos ClipForge.',unsupported=[])
    match=re.search(r'^Style:\s*([^\n]+)',text,re.M)
    if not match:raise ValueError('Importa JSON de ClipForge o ASS. Los paquetes propietarios de CapCut no son compatibles.')
    header=re.search(r'\[V4\+ Styles\]\s*Format:\s*([^\n]+)',text,re.I)
    if not header:raise ValueError('El archivo ASS no incluye formato de estilos V4+.')
    row=dict(zip([x.strip().lower() for x in header[1].split(',')],[x.strip() for x in match[1].split(',')]))
    res=re.search(r'PlayResX:\s*(\d+)',text);width=int(res[1]) if res else 720
    def rgb(raw):
        raw=raw.strip('&Hh').zfill(8)[-6:]
        if not re.fullmatch('[a-fA-F0-9]{6}',raw):raise ValueError('Color ASS inválido.')
        return '#'+raw[4:6]+raw[2:4]+raw[0:2]
    align=int(row.get('alignment',2))
    settings={'caption':'karaoke' if re.search(r'\\[kK][fo]?\d',text) else 'pop' if '\\t(' in text or '\\fad(' in text else 'plain',
        'font_size':max(20,min(80,round(float(row.get('fontsize',42))*720/max(1,width)))),
        'color':rgb(row.get('primarycolour','&H00FFFFFF')), 'highlight':rgb(row.get('secondarycolour','&H0043DCFF')),
        'position':'top' if align>=7 else 'center' if align>=4 else 'bottom',
        'caption_outline':max(0,min(8,float(row.get('outline',2)))), 'caption_shadow':max(0,min(8,float(row.get('shadow',1))))}
    return dict(settings=validate(settings,True),description='Apariencia ASS adaptada a ClipForge.',unsupported=['Se usa DejaVu Sans. Animaciones, posiciones por evento y dibujos ASS se aproximan a los estilos admitidos; no se importan textos ni código externo.'])
