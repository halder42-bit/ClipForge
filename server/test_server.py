"""Real HTTP + FFmpeg recovery; transcript fixture avoids network/model download."""
import io, json, os, shutil, socket, subprocess, sys, tempfile, time, unittest, zipfile
from pathlib import Path
from urllib.request import Request, urlopen
from urllib.error import HTTPError

class ServerRecoveryTests(unittest.TestCase):
    def test_failed_upload_analysis_retry_and_export(self):
        with tempfile.TemporaryDirectory() as d:
            root=Path(d)
            with socket.socket() as sock:
                sock.bind(('127.0.0.1',0)); port=sock.getsockname()[1]
            token='test-token-for-server-at-least-24'
            env={**os.environ,'DATA_DIR':d,'PORT':str(port),'APP_TOKEN':token,'AI_PROVIDER':'gemini','GEMINI_API_KEY':''}
            proc=subprocess.Popen([sys.executable,str(Path(__file__).with_name('app.py'))],env=env,stdout=subprocess.DEVNULL,stderr=subprocess.PIPE)
            base=f'http://127.0.0.1:{port}'
            def api(path,method='GET',body=None,auth=True):
                headers={'Authorization':'Bearer '+token} if auth else {}
                if body is not None and not isinstance(body,bytes):
                    headers['Content-Type']='application/json'; body=json.dumps(body).encode()
                with urlopen(Request(base+path,data=body,headers=headers,method=method),timeout=10) as r:
                    return json.load(r)
            def wait_job(ident):
                for _ in range(100):
                    job=api('/jobs/'+ident)
                    if job['status'] in ('complete','failed'):return job
                    time.sleep(.05)
                self.fail('Processing did not finish')
            try:
                for _ in range(100):
                    try: health=api('/health'); break
                    except OSError:time.sleep(.03)
                else:self.fail('Server did not start')
                self.assertEqual(health['version'],(Path(__file__).resolve().parent.parent/'VERSION').read_text().strip()); self.assertFalse(health['semantic'])
                # Theme bootstrap must load publicly, including the cache-version query.
                with urlopen(base+'/theme.js?v=0.4.0-theme') as response:
                    self.assertIn('javascript',response.headers['Content-Type'])
                    self.assertIn('applyTheme',response.read().decode())
                with urlopen(base+'/') as response:
                    self.assertIn('CLIPFORGE STUDIO / V'+health['version'],response.read().decode())
                usage=api('/usage')
                self.assertIn('gemini',usage['providers']); self.assertIn('groq',usage['providers'])
                self.assertNotIn('GEMINI_API_KEY',json.dumps(usage)); self.assertNotIn('GROQ_API_KEY',json.dumps(usage))
                with self.assertRaises(HTTPError) as error:api('/health',auth=False)
                self.assertEqual(error.exception.code,401)
                config={'mode':'keywords','criterion':'les cuento','minimum':5,'maximum':10,'context':0,'language':'es'}
                self.assertTrue(health['range_selection'])
                self.assertTrue(health['context_review'])
                self.assertTrue(health['retry'])
                for start,end in [(-1,10),(5,5),(10,5),(0,43201)]:
                    with self.assertRaises(HTTPError) as error:
                        api('/jobs','POST',{**config,'range_start':start,'range_end':end})
                    self.assertEqual(error.exception.code,400)
                job=api('/jobs','POST',config); ident=job['id']
                api('/jobs/'+ident+'/source','PUT',b'bad video')
                failed=wait_job(ident)
                self.assertEqual(failed['status'],'failed'); self.assertEqual(failed['stage'],'probe')
                self.assertIn('error_detail',failed)
                folder=root/ident
                subprocess.run(['ffmpeg','-v','error','-f','lavfi','-i','testsrc=size=160x90:rate=24','-f','lavfi','-i','sine=frequency=440','-t','6','-c:v','libx264','-pix_fmt','yuv420p','-c:a','aac','-f','mp4','-y',str(folder/'source.video')],check=True)
                (folder/'transcript.json').write_text(json.dumps([{'start':1,'end':3,'text':'Les cuento una historia'}]))
                api('/jobs/'+ident+'/retry','POST')
                done=wait_job(ident)
                self.assertEqual(done['status'],'complete',done)
                self.assertEqual(len(done['clips']),1)
                ticket=api('/jobs/'+ident+'/ticket/clips.zip','POST')
                with urlopen(base+ticket['url']) as response:self.assertTrue(response.read().startswith(b'PK'))
                # Existing jobs get on-demand thumbnails without another AI request.
                thumb=api('/jobs/'+ident+'/ticket/clip-001.jpg','POST')
                with urlopen(base+thumb['url']) as response:
                    self.assertEqual(response.headers['Content-Type'],'image/jpeg')
                    self.assertTrue(response.read().startswith(b'\xff\xd8'))
                with self.assertRaises(HTTPError) as error:
                    urlopen(base+'/jobs/'+ident+'/files/clip-001.jpg')
                self.assertEqual(error.exception.code,403)
                with self.assertRaises(HTTPError) as error:
                    api('/jobs/'+ident+'/clips/clip-001.mp4','DELETE',auth=False)
                self.assertEqual(error.exception.code,401)
                # Simulate a second completed clip and verify the rebuilt archive.
                shutil.copyfile(folder/'clip-001.mp4',folder/'clip-002.mp4')
                done['clips'].append({**done['clips'][0],'file':'clip-002.mp4'})
                (folder/'job.json').write_text(json.dumps(done))
                removed=api('/jobs/'+ident+'/clips/clip-001.mp4','DELETE')
                self.assertEqual([c['file'] for c in removed['clips']],['clip-002.mp4'])
                self.assertFalse((folder/'clip-001.mp4').exists())
                self.assertFalse((folder/'clip-001.jpg').exists())
                self.assertTrue((folder/'source.video').exists())
                self.assertTrue((folder/'transcript.json').exists())
                ticket=api('/jobs/'+ident+'/ticket/clips.zip','POST')
                with urlopen(base+ticket['url']) as response:
                    with zipfile.ZipFile(io.BytesIO(response.read())) as archive:
                        self.assertEqual(archive.namelist(),['clip-002.mp4'])
                with self.assertRaises(HTTPError) as error:
                    api('/jobs/'+ident+'/ticket/clip-001.jpg','POST')
                self.assertEqual(error.exception.code,404)
                with self.assertRaises(HTTPError) as error:
                    api('/jobs/'+ident+'/clips/clip-001.mp4','DELETE')
                self.assertEqual(error.exception.code,404)
                # Active processing cannot be modified.
                removed['status']='running'
                (folder/'job.json').write_text(json.dumps(removed))
                with self.assertRaises(HTTPError) as error:
                    api('/jobs/'+ident+'/clips/clip-002.mp4','DELETE')
                self.assertEqual(error.exception.code,409)
                removed['status']='complete'
                (folder/'job.json').write_text(json.dumps(removed))
                last=api('/jobs/'+ident+'/clips/clip-002.mp4','DELETE')
                self.assertEqual(last['clips'],[])
                self.assertEqual(last['message'],'Todos los clips fueron eliminados.')
                self.assertFalse((folder/'clips.zip').exists())
                self.assertEqual(api('/jobs/'+ident,'DELETE'),{'ok':True})
            finally:
                proc.terminate(); proc.communicate(timeout=5)

    def test_server_preview_detects_duration_and_serves_seekable_proxy(self):
        with tempfile.TemporaryDirectory() as d:
            root=Path(d)
            with socket.socket() as sock:
                sock.bind(('127.0.0.1',0)); port=sock.getsockname()[1]
            token='test-token-for-server-at-least-24'
            env={**os.environ,'DATA_DIR':d,'PORT':str(port),'APP_TOKEN':token,'AI_PROVIDER':'gemini','GEMINI_API_KEY':''}
            proc=subprocess.Popen([sys.executable,str(Path(__file__).with_name('app.py'))],env=env,stdout=subprocess.DEVNULL,stderr=subprocess.PIPE)
            base=f'http://127.0.0.1:{port}'
            def api(path,method='GET',body=None):
                headers={'Authorization':'Bearer '+token}
                if body is not None and not isinstance(body,bytes):
                    headers['Content-Type']='application/json'; body=json.dumps(body).encode()
                with urlopen(Request(base+path,data=body,headers=headers,method=method),timeout=20) as response:
                    return json.load(response)
            try:
                for _ in range(100):
                    try:api('/health');break
                    except OSError:time.sleep(.03)
                else:self.fail('Server did not start')
                source=root/'synthetic.mp4'
                subprocess.run(['ffmpeg','-v','error','-f','lavfi','-i','testsrc=size=160x90:rate=12',
                    '-f','lavfi','-i','sine=frequency=440','-t','6','-c:v','libx264','-pix_fmt','yuv420p',
                    '-c:a','aac','-y',str(source)],check=True)
                session=api('/previews','POST',{'name':'synthetic.mpg'})
                preview_id=session['id']
                api('/previews/'+preview_id+'/source','PUT',source.read_bytes())
                state=None
                for _ in range(200):
                    state=api('/previews/'+preview_id)
                    if state['status'] in ('ready','failed'):break
                    time.sleep(.05)
                self.assertEqual(state['status'],'ready',state)
                self.assertEqual(state['duration'],6)
                self.assertIn('/previews/'+preview_id+'/files/preview.mp4',state['preview_url'])
                request=Request(base+state['preview_url'],headers={'Range':'bytes=0-63'})
                with urlopen(request,timeout=10) as response:
                    self.assertEqual(response.status,206)
                    self.assertEqual(len(response.read()),64)
                self.assertEqual(api('/previews/'+preview_id,'DELETE'),{'ok':True})
            finally:
                proc.terminate();proc.communicate(timeout=5)

if __name__=='__main__':unittest.main()




