import hashlib, importlib.util, json, os, shutil, subprocess, tempfile, threading, time, unittest
from pathlib import Path
from unittest.mock import patch
from urllib.request import Request,urlopen
from urllib.error import HTTPError
from http.server import ThreadingHTTPServer
from concurrent.futures import ThreadPoolExecutor
import editing

class EditingTests(unittest.TestCase):
    def test_recipe_validation_rejects_commands_paths_and_nonfinite_values(self):
        for data in [{'filter':'movie=/etc/passwd'},{'font_size':float('nan')},{'font_size':True},{'aspect':'../file'},{'color':'red;cmd'},{'normalize':'false'}]:
            with self.assertRaises(ValueError):editing.style(data)
        self.assertEqual(editing.style({'caption':'karaoke'})['caption'],'karaoke')
    def test_subtitle_timebase_and_ass_escape(self):
        cues=editing.parse_subtitles('WEBVTT\n\n00:01.000 --> 00:03.000\nHola <b>mundo</b>\n')
        self.assertEqual(cues[0],{'start':1.,'end':3.,'text':'Hola mundo'})
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/'s.ass';editing.write_ass(p,[{'start':0,'end':1,'text':r'{\p1}hello'}],editing.style({'caption':'pop'}),720,1280)
            self.assertNotIn(r'\p1',p.read_text());self.assertIn(r'\t(',p.read_text())
        with self.assertRaises(ValueError):editing.parse_subtitles('bad content')
    def test_skill_fallback_only_configured_free_providers(self):
        with patch.object(editing.pipeline,'provider_chain',return_value=['gemini','groq','openai']),patch.object(editing.pipeline,'provider_ready',return_value=True),patch.object(editing.pipeline,'gemini_response',side_effect=editing.pipeline.QuotaError('quota')),patch.object(editing.pipeline,'groq_response',return_value='{"settings":{"caption":"pop"},"unsupported":["música"]}') as call:
            result=editing.ask_recipe('skill',lambda **k:None)
            self.assertEqual(result['provider'],'groq');self.assertIn('instructions',call.call_args.kwargs)
    def test_restart_recovers_active_tasks_and_preserves_library(self):
        with tempfile.TemporaryDirectory() as d,ThreadPoolExecutor(max_workers=1) as pool:
            root=Path(d);engine=editing.Editor(root,threading.RLock(),pool,'x'*24)
            record=engine.store_item('skills',{'name':'Personal','instructions':'Texto','settings':{}})
            folder,state=engine.task('render');engine.save(folder,status='running')
            again=editing.Editor(root,threading.RLock(),pool,'x'*24)
            self.assertEqual(json.loads((folder/'state.json').read_text())['status'],'failed')
            self.assertEqual(again.item('skills',record['id'])['name'],'Personal')
    def test_reference_analysis_is_local_and_returns_reviewable_draft(self):
        with tempfile.TemporaryDirectory() as d,ThreadPoolExecutor(max_workers=1) as pool:
            e=editing.Editor(Path(d),threading.RLock(),pool,'x'*24);folder,state=e.task('reference')
            self.fixture(folder/'reference.video')
            with patch('editing.ask_recipe',return_value={'settings':{'aspect':'vertical'},'description':'Estilo','unsupported':['zoom'],'provider':'gemini'}) as ask:
                e.analyze_reference(folder,'Ejemplo')
                ask.assert_not_called()
                self.assertEqual(json.loads((folder/'state.json').read_text())['result']['provider'],'local')
                data=json.loads((folder/'state.json').read_text());self.assertEqual(data['result']['reference_id'],folder.name)
                self.assertIsNone(e.item('templates',folder.name)) # Must be explicitly reviewed/saved.
    @staticmethod
    def fixture(p):
        subprocess.run(['ffmpeg','-v','error','-f','lavfi','-i','testsrc=size=160x90:rate=24','-f','lavfi','-i','sine=frequency=440','-t','3','-c:v','libx264','-pix_fmt','yuv420p','-c:a','aac','-f','mp4','-y',str(p)],check=True,capture_output=True)
    def test_http_render_trim_captions_signed_output_and_original_unchanged(self):
        with tempfile.TemporaryDirectory() as d,patch.dict(os.environ,{'DATA_DIR':d,'APP_TOKEN':'test-token-at-least-24-characters','GEMINI_API_KEY':''}):
            spec=importlib.util.spec_from_file_location('editing_test_app',Path(__file__).with_name('app.py'));app=importlib.util.module_from_spec(spec);spec.loader.exec_module(app)
            job=Path(d)/('a'*32);job.mkdir();source=job/'clip-001.mp4';self.fixture(source);digest=hashlib.sha256(source.read_bytes()).hexdigest()
            app.save(job,id=job.name,status='complete',created=time.time(),config={'language':'es'},clips=[{'file':source.name,'start':0,'end':3,'title':'Clip'}])
            server=ThreadingHTTPServer(('127.0.0.1',0),app.Handler);threading.Thread(target=server.serve_forever,daemon=True).start();base='http://127.0.0.1:'+str(server.server_port)
            def req(path,method='GET',data=None,auth=True):
                headers={'Content-Type':'application/json'}
                if auth:headers['Authorization']='Bearer '+app.TOKEN
                return urlopen(Request(base+path,data=json.dumps(data).encode() if data is not None else None,method=method,headers=headers),timeout=30)
            try:
                with self.assertRaises(HTTPError) as err:req('/editing/library',auth=False)
                self.assertEqual(err.exception.code,401)
                library=json.load(req('/editing/library'));self.assertEqual(len(library['templates']),2)
                skill=json.load(req('/editing/skills','POST',{'name':'Test','instructions':'Subtítulos dinámicos','settings':{'caption':'karaoke'}}))
                data={'job_id':job.name,'clip':source.name,'start':.5,'end':2.5,'skill_id':skill['id'],'template_id':'original','overrides':{'aspect':'original'},'subtitles':'1\n00:00:00,750 --> 00:00:02,250\nHola mundo dinámico\n'}
                task=json.load(req('/editing/renders','POST',data));ident=task['id']
                for _ in range(200):
                    state=json.load(req('/editing/tasks/'+ident))
                    if state['status'] in ('complete','failed'):break
                    time.sleep(.1)
                self.assertEqual(state['status'],'complete',state)
                output=app.EDITING.home/'tasks'/ident/'output.mp4';duration,video,audio=editing.probe(output)
                self.assertAlmostEqual(duration,2,delta=.15);self.assertTrue(audio);self.assertEqual(video['width'],160)
                media=json.loads(subprocess.run(['ffprobe','-v','error','-show_streams','-of','json',str(output)],capture_output=True,text=True,check=True).stdout)
                starts=[float(s.get('start_time',0)) for s in media['streams']];self.assertLess(max(starts)-min(starts),.1)
                self.assertEqual(hashlib.sha256(source.read_bytes()).hexdigest(),digest)
                self.assertEqual(req(state['url'],auth=False).status,200)
                with self.assertRaises(HTTPError):req('/editing/files/'+ident+'/output.mp4',auth=False)
                self.assertEqual(len(json.load(req('/editing/renders?job='+job.name+'&clip='+source.name))),1)
                with self.assertRaises(HTTPError):req('/editing/renders','POST',{**data,'clip':'../../secret'})
                with self.assertRaises(HTTPError):req('/editing/renders','POST',{**data,'end':float('nan')})
                with self.assertRaises(HTTPError):req('/editing/templates','POST',{'name':'bad','settings':{'font_size':-1}})
                recipe=json.load(req('/editing/templates','POST',{'name':'Mía','settings':{'caption':'plain'}}))
                self.assertEqual(recipe['settings']['caption'],'plain')
                # Local Markdown compilation has a terminal state without provider keys.
                task=json.load(req('/editing/compile-skill','POST',{'name':'MD','instructions':'formato: 9:16\nzoom: 316%'}))
                for _ in range(100):
                    parsed=json.load(req('/editing/tasks/'+task['id']))
                    if parsed['status'] in ('complete','failed'):break
                    time.sleep(.02)
                self.assertEqual(parsed['status'],'complete',parsed)
                self.assertEqual(parsed['result']['settings']['zoom'],316)
                look=json.load(req('/editing/parse-caption-style','POST',{'text':'{"settings":{"caption":"fade","color":"#abcdef"}}'}))
                saved=json.load(req('/editing/caption_styles','POST',{'name':'Mi animación','settings':look['settings']}))
                self.assertEqual(json.load(req('/editing/library'))['caption_styles'][0]['id'],saved['id'])
                with self.assertRaises(HTTPError):req('/editing/logos','POST',{'data':'not-base64'})
                import base64
                png=Path(d)/'logo.png'
                subprocess.run(['ffmpeg','-v','error','-f','lavfi','-i','color=c=red:s=40x20','-frames:v','1','-y',str(png)],check=True,capture_output=True)
                logo=json.load(req('/editing/logos','POST',{'name':'Mi logo','data':base64.b64encode(png.read_bytes()).decode()}))
                self.assertTrue(json.load(req('/editing/logos/'+logo['id']))['data'].startswith('data:image/png;base64,'))
                saved=json.load(req('/editing/templates','POST',{'name':'Plantilla completa','settings':{'zoom':316,'title':'Mi título','logo_id':logo['id'],'remove_silence':True,'fps':60}}))
                self.assertEqual(saved['settings']['logo_id'],logo['id'])
                self.assertEqual(saved['settings']['zoom'],316)
                reference=json.load(req('/editing/references','POST',{'name':'Sin IA','mode':'local'}))
                self.assertEqual(reference['status'],'uploading')
                req('/editing/tasks/'+reference['id'],'DELETE')

            finally:server.shutdown();server.server_close();app.POOL.shutdown();app.PREVIEW_POOL.shutdown()

if __name__=='__main__':unittest.main()
