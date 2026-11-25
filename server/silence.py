"""Silence edit decisions and duration-preserving audio joins.

All intervals use seconds on the original clip. No media or model calls here.
"""
import math

MAX_SEGMENTS = 500
CROSSFADE_SECONDS = .020
SILENCE_KEYS = ('silence_db', 'silence_min', 'silence_padding')


def validate_segments(rows, start, end):
    if not isinstance(rows, list) or not 1 <= len(rows) <= MAX_SEGMENTS:
        raise ValueError(f'La línea de tiempo admite de 1 a {MAX_SEGMENTS} segmentos.')
    result = []
    previous = start
    for row in rows:
        if not isinstance(row, dict):
            raise ValueError('Segmento de video inválido.')
        a, b = float(row.get('start')), float(row.get('end'))
        if (not all(math.isfinite(t) for t in (a, b)) or a < start - 1e-6
                or b > end + 1e-6 or b - a < .039999 or a < previous - 1e-6):
            raise ValueError('Los segmentos deben estar ordenados, sin solaparse y dentro del clip.')
        result.append((max(start, a), min(end, b)))
        previous = b
    return result


def merge(intervals):
    result = []
    for a, b in sorted(intervals):
        if b <= a:
            continue
        if result and a <= result[-1][1] + 1e-6:
            result[-1] = (result[-1][0], max(b, result[-1][1]))
        else:
            result.append((a, b))
    return result


def intersect(left, right):
    return merge((max(a, x), min(b, y)) for a, b in left for x, y in right
                 if min(b, y) > max(a, x))


def subtract(intervals, removals):
    """Keep the boundaries of original edit segments, including manual splits."""
    result = []
    cuts = merge(removals)
    for a, b in intervals:
        cursor = a
        for x, y in cuts:
            if y <= cursor or x >= b:
                continue
            if x > cursor:
                result.append((cursor, min(x, b)))
            cursor = max(cursor, y)
            if cursor >= b:
                break
        if cursor < b:
            result.append((cursor, b))
    return result


def combine_pauses(vad_pauses, volume_pauses, cues, padding, length):
    """Use either detector, protecting words when the detectors disagree.

    Subtitle *segment* spans are never treated as speech: a segment can include
    an entire pause. Agreement of both acoustic detectors can correct a word
    timestamp stretched over a real silence.
    """
    words = [(max(0, float(w['start']) - padding),
              min(length, float(w['end']) + padding))
             for cue in cues for w in cue.get('words', [])
             if float(w['end']) > float(w['start'])]
    candidates = merge(vad_pauses + volume_pauses)
    agreed = intersect(vad_pauses, volume_pauses)
    protected = subtract(candidates, merge(words))
    return [(a, b) for a, b in merge(agreed + protected) if b - a >= .02 - 1e-6]


def make_plan(base_segments, pauses, offset=0):
    removals = [(a + offset, b + offset) for a, b in pauses]
    keeps = subtract(base_segments, removals)
    # Very short isolated remnants cannot be edited or reliably encoded.
    keeps = [(a, b) for a, b in keeps if b - a >= .04 - 1e-6]
    if not keeps or sum(b - a for a, b in keeps) < .25:
        raise ValueError('No queda voz suficiente después del corte. Baja el umbral o aumenta el respiro.')
    if len(keeps) > MAX_SEGMENTS:
        raise ValueError(f'Hay más de {MAX_SEGMENTS} segmentos. Aumenta la pausa mínima o recorta la selección.')
    return keeps


def cut_graph(segments, audio=True, preview=False):
    """Join video by cuts and audio with 20 ms overlapping handles.

    Borrow half of each fade from each adjacent discarded gap. Acrossfade then
    consumes precisely those handles: audio, video, captions and layers keep the
    same output clock even after hundreds of cuts. Continuous splits need no fade.
    """
    if any(segments[i+1][0] < b-1e-6 for i, (_, b) in enumerate(segments[:-1])):
        return sequence_graph(segments, audio, preview)
    fades = [min(CROSSFADE_SECONDS, max(0, segments[i + 1][0] - b))
             for i, (_, b) in enumerate(segments[:-1])]
    # Preserve the source clock between cuts. Resetting each video's STARTPTS
    # independently rounds every segment to a frame boundary and accumulates drift.
    duration = sum(b - a for a, b in segments)
    selection = '+'.join(f'gte(t,{a:.6f})*lt(t,{b:.6f})' for a, b in segments)
    clock = f'PTS-{segments[0][0]:.6f}/TB'
    for (_, end), (start, _) in zip(segments, segments[1:]):
        if start > end:
            clock += f'-{start-end:.6f}/TB*gte(PTS*TB,{start:.6f})'
    filters = [f"[0:v]select='{selection}',setpts='{clock}',"
               f"tpad=stop_mode=clone:stop_duration={duration:.6f},fps=60:start_time=0,"
               f"trim=duration={duration:.6f},"
               + ("scale=w='min(640,iw)':h=-2," if preview else '') + 'setsar=1[v]']
    for i, (a, b) in enumerate(segments):
        if audio:
            left = fades[i - 1] / 2 if i else 0
            right = fades[i] / 2 if i < len(fades) else 0
            span = b - a + left + right
            filters.append(f'[0:a]atrim=start={a-left:.6f}:end={b+right:.6f},'
                           f'asetpts=PTS-STARTPTS,aresample=48000,apad,atrim=duration={span:.6f}[a{i}]')
    if audio:
        previous = 'a0'
        for i, fade in enumerate(fades, 1):
            join = (f'acrossfade=d={fade:.6f}:c1=tri:c2=tri'
                    if fade > 1e-6 else 'concat=n=2:v=0:a=1')
            filters.append(f'[{previous}][a{i}]{join}[join{i}]')
            previous = f'join{i}'
        filters.append(f'[{previous}]apad,atrim=duration={duration:.6f}[a]')
    return ';'.join(filters)

def sequence_graph(segments, audio=True, preview=False):
    """Reordered/duplicated segments need independent video inputs, not select()."""
    filters, outputs, corrections = [], [], []
    frame_offset=0
    duration = sum(b-a for a,b in segments)
    for i,(a,b) in enumerate(segments):
        length=b-a
        frames=max(1,math.ceil(length*60-1e-7))
        corrections.append(f'+({length-frames/60:.9f})*clip((N-{frame_offset})/{frames},0,1)')
        frame_offset+=frames
        filters.append(f'[0:v]trim=start={a:.6f}:end={b:.6f},setpts=PTS-STARTPTS,'
                       f'fps=60,tpad=stop_mode=clone:stop_duration={length:.6f},trim=end_frame={frames},'
                       + ("scale=w='min(640,iw)':h=-2," if preview else '') + f'setsar=1[v{i}]')
        outputs.append(f'[v{i}]')
        if audio:
            left=CROSSFADE_SECONDS/2 if i else 0
            right=CROSSFADE_SECONDS/2 if i<len(segments)-1 else 0
            filters.append(f'[0:a]atrim=start={a:.6f}:end={b:.6f},asetpts=PTS-STARTPTS,aresample=48000,'
                           f'adelay={round(left*1000)}:all=1,apad,atrim=duration={length+left+right:.6f}[a{i}]')
    # Correct frame rounding on one global clock, so hundreds of reordered cuts
    # do not accumulate a frame of drift at every boundary.
    clock='N/60'+''.join(corrections)
    filters.append(''.join(outputs)+f"concat=n={len(segments)}:v=1:a=0,settb=AVTB,setpts='({clock})/TB',"
                   f'fps=60:start_time=0,tpad=stop_mode=clone:stop_duration={duration:.6f},trim=duration={duration:.6f}[v]')
    if audio:
        previous='a0'
        for i in range(1,len(segments)):
            filters.append(f'[{previous}][a{i}]acrossfade=d={CROSSFADE_SECONDS}:c1=tri:c2=tri[join{i}]')
            previous=f'join{i}'
        filters.append(f'[{previous}]apad,atrim=duration={duration:.6f}[a]')
    return ';'.join(filters)
