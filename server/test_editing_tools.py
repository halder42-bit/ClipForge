import json, subprocess, tempfile, threading, unittest
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
from unittest.mock import patch
import editing
from editing_tools import local_recipe, caption_recipe, keep_intervals, remap_cues, filler_intervals

class EditingToolsTests(unittest.TestCase):
    def test_markdown_is_local_and_rejects_unrecognized_or_invalid_settings(self):
        result=local_recipe('# Mi estilo\nformato: 9:16\nzoom: 316%\nsubtitulos: pop\neliminar silencios: si\nAñadir música épica',editing.style)
        self.assertEqual(result['settings']['zoom'],316)
        real_skill='''- **Formato:** Original · hasta 1920 px
- **Encuadre:** Conservar todo, con bandas negras.
- **Subtítulos:** Animados · pop
- **Posición:** Abajo
- **Color de texto:** #ffffff
- **Normalizar volumen:** No
- Se preservan los logos existentes y no se insertan marcas inventadas.
- Eliminación inteligente de silencios, claridad de voz y sincronía.
'''
        imported=local_recipe(real_skill,editing.style)['settings']
        self.assertEqual(imported['fit'],'contain')
        self.assertEqual(imported['caption'],'pop')
        self.assertFalse(imported['normalize'])
        self.assertTrue(result['settings']['remove_silence'])
        self.assertTrue(result['unsupported'])
        for text in ['foo bar', 'zoom: 9999%', '{"settings":{"filter":"movie=/secret"}}']:
            with self.assertRaises(ValueError):local_recipe(text,editing.style)
        self.assertEqual(local_recipe('```json\n{"settings":{"title":"Mi clip"}}\n```',editing.style)['settings']['title'],'Mi clip')
    def test_validation_blocks_filter_paths_nan_and_invalid_booleans(self):
        for item in [{'logo_id':'../../secret'}, {'logo_placement':'unknown'}, {'zoom':float('nan')},{'remove_fillers':'yes'},{'fps':59},{'caption_words':0}]:
            with self.assertRaises(ValueError):editing.style(item)

    def test_fuego_template_places_full_width_logo_below_the_complete_video(self):
        import re

        logo = Path(__file__).parent.parent/'dist'/'fuego-b23.png'
        template = next(item for item in editing.TEMPLATES if item['id']=='vertical')
        settings = template['settings']
        self.assertEqual(settings['logo_width'], 100)
        self.assertEqual(settings['logo_placement'], 'below_video')
        self.assertTrue(logo.is_file())

        video_filter, logo_y, logo_width, logo_height = editing.below_video_layout(1080, 1920, 1080, 1920, logo)
        match = re.search(r'scale=(\d+):(\d+),pad=1080:1920:\(ow-iw\)/2:(\d+):color=black', video_filter)
        self.assertIsNotNone(match)
        _, video_height, video_y = map(int, match.groups())
        self.assertLessEqual(video_height, 1920)
        self.assertEqual(logo_width, 1080)
        self.assertEqual(logo_y, video_y + video_height + round(video_height*.1))
        self.assertLess(logo_y + logo_height, 1920)
    def test_overlapping_cuts_and_word_timing_remap(self):
        keeps=keep_intervals(5,[(1,2),(1.5,3)])
        self.assertEqual(keeps,[(0,1),(3,5)])
        cues=[dict(start=0,end=5,text='hola eh mundo',words=[dict(word='hola',start=.1,end=.8),dict(word='eh',start=1.2,end=2),dict(word='mundo',start=3.2,end=4)])]
        result=remap_cues(cues,keeps)
        self.assertEqual([w['word'] for c in result for w in c['words']],['hola','mundo'])
        self.assertAlmostEqual(result[1]['words'][0]['start'],1.2)
        self.assertEqual(len(filler_intervals(cues,'eh, o sea')),1)
        with self.assertRaises(ValueError):keep_intervals(5,[(0,5)])
    def test_ass_style_import_is_data_only_and_warns_about_approximation(self):
        text='''[Script Info]
PlayResX: 1080
[V4+ Styles]
Format: Name, Fontsize, PrimaryColour, SecondaryColour, Alignment, Outline, Shadow
Style: Default,63,&H00FFFFFF,&H0000FFFF,2,2,1
[Events]
Dialogue: {\\t(0,100,\\fscx100)}secret
'''
        r=caption_recipe(text,editing.style)
        self.assertEqual(r['settings']['font_size'],42)
        self.assertEqual(r['settings']['caption'],'pop')
        self.assertTrue(r['unsupported'])
        self.assertNotIn('secret',json.dumps(r))
        with self.assertRaises(ValueError):caption_recipe('{"settings":{"logo_id":""}}',editing.style)
    def test_local_compilation_completes_without_provider(self):
        with tempfile.TemporaryDirectory() as d, ThreadPoolExecutor(1) as pool:
            e=editing.Editor(Path(d),threading.RLock(),pool,'x'*24);folder,_=e.task('skill')
            with patch('editing.ask_recipe',side_effect=AssertionError('network')):
                e.compile_skill(folder,dict(name='MD',instructions='formato: 9:16\nzoom: 316%'))
            state=json.loads((folder/'state.json').read_text());self.assertEqual(state['progress'],100)
            self.assertEqual(state['status'],'complete')
    def test_1080p60_logo_title_silence_and_subtitle_remap(self):
        with tempfile.TemporaryDirectory() as d,ThreadPoolExecutor(1) as pool:
            e=editing.Editor(Path(d),threading.RLock(),pool,'x'*24);folder,_=e.task('render')
            subprocess.run(['ffmpeg','-v','error','-f','lavfi','-i','testsrc=size=160x90:rate=30','-f','lavfi','-i','sine=frequency=440:duration=2',
                '-af',"volume=enable='between(t,0.6,1.4)':volume=0",'-t','2','-c:v','libx264','-pix_fmt','yuv420p','-c:a','aac','-y',str(folder/'source.mp4')],check=True,capture_output=True)
            ident='c'*32
            subprocess.run(['ffmpeg','-v','error','-f','lavfi','-i','color=c=red:s=40x20','-frames:v','1','-y',str(e.home/'logos'/(ident+'.png'))],check=True,capture_output=True)
            settings=editing.style(dict(aspect='vertical',fit='cover',zoom=110,title='Mi {titulo}',logo_id=ident,caption='slide',remove_silence=True,silence_min=.3,silence_padding=.05))
            e.render(folder,dict(start=0,end=2,settings=settings,subtitles='1\n00:00:00,000 --> 00:00:02,000\nHola ClipForge\n'))
            state=json.loads((folder/'state.json').read_text());self.assertEqual(state['status'],'complete')
            self.assertLess(state['duration'],1.6);self.assertGreater(state['duration'],1)
            meta=json.loads(subprocess.run(['ffprobe','-v','error','-show_streams','-of','json',str(folder/'output.mp4')],capture_output=True,text=True,check=True).stdout)
            video=next(x for x in meta['streams'] if x['codec_type']=='video')
            self.assertEqual((video['width'],video['height']),(1080,1920));self.assertEqual(video['avg_frame_rate'],'60/1')
            starts=[float(x.get('start_time',0)) for x in meta['streams']];self.assertLess(max(starts)-min(starts),.1)
            ass=(folder/'captions.ass').read_text();self.assertIn('Mi titulo',ass);self.assertIn('\\move',ass)
            caption_line=next(line for line in ass.splitlines() if line.startswith('Dialogue: 0,'))
            self.assertNotIn('\\pos',caption_line)  # ASS pos overrides move: never combine them.
            self.assertTrue((folder/'source.mp4').exists())
    def test_filler_removal_uses_word_times_even_without_captions(self):
        from test_editing import EditingTests
        with tempfile.TemporaryDirectory() as d,ThreadPoolExecutor(1) as pool:
            e=editing.Editor(Path(d),threading.RLock(),pool,'x'*24);folder,_=e.task('render');EditingTests.fixture(folder/'source.mp4')
            words=[dict(word='eh',start=.5,end=1),dict(word='hola',start=1.1,end=2)]
            with patch.object(e,'transcribe',return_value=[dict(start=.5,end=2,text='eh hola',words=words)]):
                e.render(folder,dict(start=0,end=3,settings=editing.style(dict(caption='none',remove_fillers=True,filler_words='eh'))))
            state=json.loads((folder/'state.json').read_text());self.assertAlmostEqual(state['duration'],2.47,delta=.15)

    def test_template_cuts_an_internal_pause_over_room_tone_before_captioning(self):
        import numpy as np

        rate = 16000
        voice_bytes = subprocess.check_output([
            'ffmpeg', '-v', 'error', '-f', 'lavfi', '-i', 'flite=text=We are ready:voice=slt',
            '-ar', str(rate), '-ac', '1', '-f', 'f32le', '-',
        ])
        voice = np.frombuffer(voice_bytes, dtype='<f4')
        active = np.flatnonzero(np.abs(voice) > .02)
        voice = voice[active[0]:active[-1]+1]
        pause_length = 1.4
        first_onset = .7
        first_end = first_onset + len(voice)/rate
        second_onset = first_end + pause_length
        second_end = second_onset + len(voice)/rate
        signal = np.concatenate([np.zeros(round(first_onset*rate)), voice,
                                 np.zeros(round(pause_length*rate)), voice, np.zeros(round(.7*rate))])
        # This bed remains above the old -35 dB threshold in the pause.
        signal += .045 * np.sin(2*np.pi*180*np.arange(len(signal))/rate)
        duration = len(signal)/rate
        # A red flash only during the pause lets us inspect the exported picture too.
        flash = f"drawbox=color=red:t=fill:enable='between(t,{first_end+.35},{second_onset-.35})'"
        with tempfile.TemporaryDirectory() as tmp, ThreadPoolExecutor(1) as pool:
            editor = editing.Editor(Path(tmp), threading.RLock(), pool, 'x'*24)
            folder, _ = editor.task('render')
            subprocess.run([
                'ffmpeg', '-v', 'error', '-f', 'lavfi', '-i', 'color=black:s=160x90:r=30,'+flash,
                '-f', 'f32le', '-ar', str(rate), '-ac', '1', '-i', '-',
                '-t', str(duration), '-c:v', 'libx264', '-threads', '2', '-c:a', 'aac', str(folder/'source.mp4'),
            ], input=signal.astype('<f4').tobytes(), check=True, capture_output=True)
            transcribed = []
            def one_caption(folder, path, length, language, update, **kwargs):
                transcribed.append(editing.probe(path)[0])
                return [dict(start=0, end=length, text='hola mundo')]
            template = editor.item('templates', 'vertical')
            with patch.object(editor, 'transcribe', side_effect=one_caption):
                editor.render(folder, dict(start=0, end=duration, settings=template['settings'], language='es'))
            state = json.loads((folder/'state.json').read_text())
            keeps = state['kept_intervals']
            for point in ((first_onset+first_end)/2, (second_onset+second_end)/2):
                self.assertTrue(any(a <= point <= b for a,b in keeps), 'Each spoken passage must survive')
            for point in (.2, (first_end+second_onset)/2, duration-.2):
                self.assertFalse(any(a <= point <= b for a,b in keeps), 'Unvoiced head, middle and tail must be cut')
            self.assertEqual(len(transcribed), 1)
            self.assertAlmostEqual(transcribed[0], state['duration'], delta=.10)
            self.assertIn('HOLA MUNDO', (folder/'captions.ass').read_text())
            output = folder/'output.mp4'
            self.assertLess(editing.probe(output)[0], duration-1.7)
            colors = subprocess.check_output([
                'ffmpeg', '-v', 'error', '-i', str(output), '-an', '-vf', 'crop=8:8,scale=1:1',
                '-pix_fmt', 'rgb24', '-f', 'rawvideo', '-',
            ])
            self.assertTrue(colors)
            self.assertLess(max(colors[::3]), 80, 'Red frames from the pause must be absent in the MP4')

    def test_short_breath_and_continuous_voice_are_kept(self):
        regions = [dict(start=0,end=1), dict(start=1.2,end=2)]
        self.assertEqual(editing.speech_gap_removals(2, regions, .35, .08), [])
        self.assertEqual(editing.speech_gap_removals(2, [dict(start=0,end=2)], .35, .08), [])

    def test_slide_animation_moves_text_in_real_frames(self):
        with tempfile.TemporaryDirectory() as d:
            ass=Path(d)/'animation.ass';out=Path(d)/'animation.mp4'
            editing.write_ass(ass,[dict(start=0,end=1,text='ClipForge')],editing.style({'caption':'slide'}),320,568)
            subprocess.run(['ffmpeg','-v','error','-f','lavfi','-i','color=c=black:s=320x568:r=60','-vf','ass='+str(ass),'-t','0.5','-c:v','libx264','-y',str(out)],check=True,capture_output=True)
            def center(t):
                frame=subprocess.run(['ffmpeg','-v','error','-ss',str(t),'-i',str(out),'-frames:v','1','-pix_fmt','gray','-f','rawvideo','-'],capture_output=True,check=True).stdout
                rows=[sum(frame[i*320:(i+1)*320]) for i in range(568)]
                self.assertGreater(sum(rows),0)
                return sum(i*v for i,v in enumerate(rows))/sum(rows)
            self.assertGreater(center(.035)-center(.15),8)
