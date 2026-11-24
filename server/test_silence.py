import hashlib
import importlib.util
import json
import os
import subprocess
import tempfile
import threading
import time
import unittest
from concurrent.futures import ThreadPoolExecutor
from http.server import ThreadingHTTPServer
from pathlib import Path
from unittest.mock import patch
from urllib.error import HTTPError
from urllib.request import Request, urlopen

import editing
from silence import combine_pauses, cut_graph, make_plan, validate_segments


class SilenceTests(unittest.TestCase):
    def test_word_protection_acoustic_agreement_and_original_clock(self):
        cues=[{'words':[{'word':'voz','start':.9,'end':1.2}]}]
        # A lone detector must not clip a word. Agreement can reject a stretched
        # transcript timestamp, without treating entire subtitle cues as words.
        self.assertEqual(combine_pauses([(1,2)],[],cues,.1,3),[(1.3,2)])
        self.assertEqual(combine_pauses([(1,2)],[(1.1,1.8)],cues,.1,3),[(1.1,2)])
        self.assertEqual(make_plan([(10,13),(14,16)],[(1,2)],10),[(10,11),(12,13),(14,16)])
        with self.assertRaises(ValueError):make_plan([(0,3)],[(0,3)])
        with self.assertRaises(ValueError):validate_segments([{'start':0,'end':float('nan')}],0,3)
        with self.assertRaises(ValueError):validate_segments([{'start':1,'end':2},{'start':1.5,'end':3}],0,3)

    def test_crossfade_preserves_audio_duration_and_removes_the_boundary_click(self):
        import numpy as np
        with tempfile.TemporaryDirectory() as temp:
            root=Path(temp);source=root/'source.mkv';out=root/'joined.mkv'
            # Opposite constant levels expose a click at a hard edit. PCM avoids
            # an AAC encoder hiding the defect before we measure the join.
            subprocess.run(['ffmpeg','-v','error','-y','-f','lavfi','-i','color=black:s=64x64:r=50:d=3',
                '-f','lavfi','-i',r'aevalsrc=if(lt(t\,1)\,0.5\,-0.5):s=48000:d=3',
                '-c:v','libx264','-c:a','pcm_s16le',str(source)],check=True,capture_output=True)
            graph=cut_graph([(0,.8),(1.5,2.3)])
            subprocess.run(['ffmpeg','-v','error','-y','-i',str(source),'-filter_complex_threads','1',
                '-filter_complex',graph,'-map','[v]','-map','[a]','-c:v','libx264','-c:a','pcm_s16le',str(out)],check=True,capture_output=True)
            samples=np.frombuffer(subprocess.check_output(['ffmpeg','-v','error','-i',str(out),'-vn','-ac','1','-ar','48000','-f','f32le','-']),dtype='<f4')
            self.assertAlmostEqual(len(samples)/48000,1.6,delta=1/48000)
            junction=samples[round(.78*48000):round(.82*48000)]
            self.assertLess(np.max(np.abs(np.diff(junction))),.005)
            self.assertGreater(samples[round(.77*48000)],.45)
            self.assertLess(samples[round(.83*48000)],-.45)

    def test_many_cuts_do_not_accumulate_audio_video_drift(self):
        with tempfile.TemporaryDirectory() as temp,ThreadPoolExecutor(1) as pool:
            root=Path(temp);editor=editing.Editor(root,threading.RLock(),pool,'x'*24)
            folder,_=editor.task('render');source=folder/'source.mp4';output=folder/'output.mp4'
            subprocess.run(['ffmpeg','-v','error','-y','-f','lavfi','-i','testsrc2=size=160x90:rate=50',
                '-f','lavfi','-i','sine=frequency=480:sample_rate=48000','-t','14','-c:v','libx264','-c:a','aac',str(source)],check=True,capture_output=True)
            segments=[(i*.67+.013,i*.67+.286) for i in range(20)]
            editor.cut_segments(folder,source,segments,output)
            data=json.loads(subprocess.check_output(['ffprobe','-v','error','-show_streams','-of','json',str(output)]))
            durations=[float(row['duration']) for row in data['streams']]
            self.assertLess(max(durations)-min(durations),.04)
            for duration in durations:self.assertAlmostEqual(duration,5.46,delta=.04)

    def test_command_error_retains_real_ffmpeg_diagnostic(self):
        with tempfile.TemporaryDirectory() as temp,ThreadPoolExecutor(1) as pool:
            editor=editing.Editor(Path(temp),threading.RLock(),pool,'x'*24);folder,_=editor.task('silence')
            with self.assertRaisesRegex(RuntimeError,'ffmpeg'):
                editor.command(folder,['ffmpeg','-v','error','-f','lavfi','-i','this_filter_does_not_exist','-f','null','-'])
            self.assertIn('this_filter_does_not_exist',(folder/'command.err').read_text())

    def test_analysis_preview_cache_restoration_export_and_visible_failure(self):
        with tempfile.TemporaryDirectory() as temp,patch.dict(os.environ,{'DATA_DIR':temp,'APP_TOKEN':'silence-test-token-at-least-24-characters','GEMINI_API_KEY':''}):
            spec=importlib.util.spec_from_file_location('silence_test_app',Path(__file__).with_name('app.py'))
            app=importlib.util.module_from_spec(spec);spec.loader.exec_module(app)
            parent=Path(temp)/('a'*32);parent.mkdir();source=parent/'clip-001.mp4'
            subprocess.run(['ffmpeg','-v','error','-y','-f','lavfi','-i','testsrc2=size=160x90:rate=50',
                '-f','lavfi','-i','sine=frequency=480:sample_rate=48000',
                '-af',"volume=enable='lt(t,0.3)+between(t,1,2)+gt(t,2.6)':volume=0",
                '-t','3','-c:v','libx264','-c:a','aac',str(source)],check=True,capture_output=True)
            original=hashlib.sha256(source.read_bytes()).hexdigest()
            app.save(parent,id=parent.name,status='complete',created=time.time(),config={'language':'es'},
                     clips=[{'file':source.name,'start':0,'end':3,'title':'Prueba'}])
            server=ThreadingHTTPServer(('127.0.0.1',0),app.Handler)
            threading.Thread(target=server.serve_forever,daemon=True).start()
            base='http://127.0.0.1:'+str(server.server_port)
            def req(path,data=None,auth=True,method=None):
                headers={'Content-Type':'application/json'}
                if auth:headers['Authorization']='Bearer '+app.TOKEN
                return urlopen(Request(base+path,data=json.dumps(data).encode() if data is not None else None,headers=headers,method=method),timeout=20)
            def done(ident):
                for _ in range(400):
                    result=json.load(req('/editing/tasks/'+ident))
                    if result['status'] in ('complete','failed'):return result
                    time.sleep(.05)
                self.fail('Analysis did not finish')
            words=[{'word':'hola','start':.32,'end':.94},{'word':'mundo','start':2.04,'end':2.55}]
            cues=[{'start':.32,'end':2.55,'text':'hola mundo','words':words}]
            payload={'job_id':parent.name,'clip':source.name,'start':0,'end':3,
                     'settings':{'silence_db':-35,'silence_min':.35,'silence_padding':.1}}
            try:
                with self.assertRaises(HTTPError) as err:req('/editing/silences',payload,False)
                self.assertEqual(err.exception.code,401)
                with patch.object(editing,'detect_voice_intervals',return_value=[{'start':.3,'end':1},{'start':2,'end':2.6}]) as detector,patch.object(app.EDITING,'transcribe',return_value=cues) as transcribe:
                    state=done(json.load(req('/editing/silences',payload))['id'])
                    self.assertEqual(state['status'],'complete',state)
                    result=state['result'];self.assertEqual(len(result['segments']),2)
                    self.assertGreater(result['removed_duration'],1)
                    self.assertEqual(req(state['url'],auth=False).status,200)
                    with self.assertRaises(HTTPError):req('/editing/files/'+state['id']+'/output.mp4',auth=False)
                    preview=app.EDITING.home/'tasks'/state['id']/'output.mp4'
                    self.assertAlmostEqual(editing.probe(preview)[0],result['final_duration'],delta=.08)
                    # Changing sensitivity uses the same local words, never a cloud provider.
                    again=done(json.load(req('/editing/silences',{**payload,'settings':{**payload['settings'],'silence_db':-40}}))['id'])
                    self.assertEqual(again['status'],'complete',again)
                    self.assertEqual(detector.call_count,1);self.assertEqual(transcribe.call_count,1)
                    # Restore the internal pause, retaining the head/tail cuts.
                    segments=[{'start':result['segments'][0]['start'],'end':result['segments'][-1]['end']}]
                    revised=done(json.load(req('/editing/silences',{**payload,'analysis_id':state['id'],'preview_only':True,'segments':segments}))['id'])
                    self.assertEqual(revised['status'],'complete',revised)
                    self.assertGreater(revised['result']['final_duration'],result['final_duration']+.5)
                    template=json.load(req('/editing/templates',{'name':'Sin recortes declarados','settings':{'caption':'none','remove_silence':False}}))
                    render=done(json.load(req('/editing/renders',{'job_id':parent.name,'clip':source.name,'start':0,'end':3,
                        'edit_mode':'template','template_id':template['id'],'silence_analysis_id':revised['id'],
                        'silence_settings':payload['settings'],'timeline':{'segments':segments}}))['id'])
                    self.assertEqual(render['status'],'complete',render)
                    self.assertTrue(render['settings']['remove_silence'])
                    self.assertAlmostEqual(render['duration'],revised['result']['final_duration'],delta=.08)
                    self.assertEqual(detector.call_count,1);self.assertEqual(transcribe.call_count,1)
                    with self.assertRaises(HTTPError) as err:req('/editing/renders',{'job_id':parent.name,'clip':source.name,
                        'start':.1,'end':3,'edit_mode':'manual','silence_analysis_id':state['id']})
                    self.assertIn('no corresponde',err.exception.read().decode())
                    with patch.object(app.EDITING,'volume_pauses',side_effect=RuntimeError('fallo real del detector FFmpeg')):
                        failure=done(json.load(req('/editing/silences',payload))['id'])
                    self.assertEqual(failure['status'],'failed')
                    self.assertIn('fallo real del detector FFmpeg',failure['message'])
                    self.assertNotIn('url',failure)
                self.assertEqual(hashlib.sha256(source.read_bytes()).hexdigest(),original)
                from storage import linked_versions
                linked=linked_versions(app.EDITING,parent.name,source.name)
                self.assertIn(app.EDITING.home/'tasks'/state['id'],linked)
            finally:
                server.shutdown();server.server_close();app.POOL.shutdown();app.PREVIEW_POOL.shutdown()


if __name__=='__main__':unittest.main()
