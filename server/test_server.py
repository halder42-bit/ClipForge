"""Real HTTP + FFmpeg recovery; transcript fixture avoids network/model download."""
import json, os, socket, subprocess, sys, tempfile, time, unittest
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
                self.assertEqual(health['version'],'0.3.2'); self.assertFalse(health['semantic'])
                usage=api('/usage')
                self.assertIn('gemini',usage['providers']); self.assertIn('groq',usage['providers'])
                self.assertNotIn('GEMINI_API_KEY',json.dumps(usage)); self.assertNotIn('GROQ_API_KEY',json.dumps(usage))
                with self.assertRaises(HTTPError) as error:api('/health',auth=False)
                self.assertEqual(error.exception.code,401)
                config={'mode':'keywords','criterion':'les cuento','minimum':5,'maximum':10,'context':0,'language':'es'}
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
                self.assertEqual(api('/jobs/'+ident,'DELETE'),{'ok':True})
            finally:
                proc.terminate(); proc.communicate(timeout=5)

if __name__=='__main__':unittest.main()
