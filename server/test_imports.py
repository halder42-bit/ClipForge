import hashlib, importlib.util, json, os, shutil, subprocess, sys, tempfile, threading, time, unittest
from pathlib import Path
from unittest.mock import patch
from urllib.request import Request, urlopen
from urllib.error import HTTPError
from http.server import ThreadingHTTPServer
from imports import canonical_url, download_video, run_bounded, download_progress, ImportFailure, Cancelled

class ImportTests(unittest.TestCase):
    def test_download_progress_known_unknown_estimated_and_finished(self):
        events=[];update=lambda **k:events.append(k)
        for line in ['noise','CF_PROGRESS invalid','CF_PROGRESS ["downloading",50,100,null]',
                     'CF_PROGRESS ["downloading",30,null,120]','CF_PROGRESS ["downloading",30,null,null]',
                     'CF_PROGRESS ["finished",100,100,null]']:
            download_progress(line,update)
        self.assertEqual([x['download_percent'] for x in events],[50,25,None,None])
        self.assertTrue(events[1]['download_estimated'])

    def test_actual_ytdlp_progress_template_with_missing_total(self):
        from yt_dlp import YoutubeDL
        import re
        template=re.search(r"download:(CF_PROGRESS [^']+)",Path(__file__).with_name('imports.py').read_text()).group(1)
        events=[]
        line=YoutubeDL({'quiet':True}).evaluate_outtmpl(template,{'progress':{'status':'downloading','downloaded_bytes':50,'total_bytes':100}})
        download_progress(line,lambda **k:events.append(k))
        self.assertEqual(events[0]['download_percent'],50)

    def test_progress_lines_stream_before_process_exit(self):
        with tempfile.TemporaryDirectory() as d:
            events=[];event=threading.Event()
            def receive(line):
                events.append(line);event.set()
            with self.assertRaises(Cancelled):
                run_bounded([sys.executable,'-u','-c',"import time; print('CF_PROGRESS test'); time.sleep(30)"],Path(d),event,5,on_line=receive)
            self.assertEqual(events,['CF_PROGRESS test'])

    def test_allowed_urls_are_canonical_not_arbitrary(self):
        for url,expected in [('https://youtu.be/BaW_jenozKc?t=3','https://www.youtube.com/watch?v=BaW_jenozKc'),('https://www.youtube.com/watch?v=BaW_jenozKc&list=anything','https://www.youtube.com/watch?v=BaW_jenozKc'),('https://twitch.tv/videos/1234','https://www.twitch.tv/videos/1234'),('https://kick.com/channel/videos/12345678-1234-1234-1234-123456789012','https://kick.com/channel/videos/12345678-1234-1234-1234-123456789012')]:
            self.assertEqual(canonical_url(url),expected)
        for url in ['http://127.0.0.1/a','file:///etc/passwd','https://youtube.com.evil.test/watch?v=BaW_jenozKc','https://youtube.com@evil.test/watch?v=BaW_jenozKc','https://youtube.com:8000/watch?v=BaW_jenozKc','https://twitch.tv/livechannel','https://kick.com/channel','https://www.youtube.com/playlist?list=x',None,'x'*2049]:
            with self.subTest(url=url),self.assertRaises(ImportFailure):canonical_url(url)
    def test_live_unknown_duration_and_playlist_rejected(self):
        for info in [{'duration':10,'is_live':True},{'duration':10,'live_status':'is_upcoming'},{'duration':10,'_type':'playlist'},{'duration':None},{'duration':43201}]:
            with tempfile.TemporaryDirectory() as d,patch('imports.run_bounded',return_value=json.dumps(info)) as run:
                with self.assertRaises(ImportFailure):download_video('https://youtu.be/BaW_jenozKc',Path(d),threading.Event(),1000,lambda **k:None)
                self.assertEqual(run.call_count,1)
    def test_download_controlled_destination_and_limits(self):
        with tempfile.TemporaryDirectory() as d:
            folder=Path(d);calls=[]
            def run(args,*a,**kw):
                calls.append(args)
                if '--dump-single-json' in args:return json.dumps({'duration':60,'title':'Example'})
                (folder/'download.mp4').write_bytes(b'video');return str(folder/'download.mp4')
            with patch('imports.run_bounded',side_effect=run):
                self.assertEqual(download_video('https://youtu.be/BaW_jenozKc',folder,threading.Event(),1000,lambda **k:None),'Example')
            self.assertEqual((folder/'source.video').read_bytes(),b'video')
            self.assertIn('--no-playlist',calls[1]);self.assertIn('--max-filesize',calls[1]);self.assertIn('--abort-on-unavailable-fragments',calls[1])
    def test_subprocess_cancel_timeout_and_disk_bound(self):
        with tempfile.TemporaryDirectory() as d:
            folder=Path(d);event=threading.Event();event.set()
            with self.assertRaises(Cancelled):run_bounded([sys.executable,'-c','import time; time.sleep(30)'],folder,event,10)
            event.clear()
            with self.assertRaises(ImportFailure):run_bounded([sys.executable,'-c','import time; time.sleep(30)'],folder,event,.05)
            (folder/'large').write_bytes(b'x'*100)
            with self.assertRaisesRegex(ImportFailure,'espacio'):run_bounded([sys.executable,'-c','import time; time.sleep(30)'],folder,event,10,10)
    def test_extractors_support_accepted_vods(self):
        from yt_dlp.extractor.youtube import YoutubeIE
        from yt_dlp.extractor.twitch import TwitchVodIE
        from yt_dlp.extractor.kick import KickVODIE
        for extractor,url in [(YoutubeIE,'https://youtu.be/BaW_jenozKc'),(TwitchVodIE,'https://twitch.tv/videos/1234'),(KickVODIE,'https://kick.com/channel/videos/12345678-1234-1234-1234-123456789012')]:self.assertTrue(extractor.suitable(canonical_url(url)))

    def test_http_import_preview_range_and_real_clip_export(self):
        with tempfile.TemporaryDirectory() as d,patch.dict(os.environ,{'DATA_DIR':d,'APP_TOKEN':'test-token-at-least-24-characters','AI_PROVIDER':'gemini','GEMINI_API_KEY':''}):
            spec=importlib.util.spec_from_file_location('test_import_app',Path(__file__).with_name('app.py'));app=importlib.util.module_from_spec(spec);spec.loader.exec_module(app)
            root=Path(d);fixture=root/'fixture.mp4'
            subprocess.run(['ffmpeg','-v','error','-f','lavfi','-i','testsrc=size=160x90:rate=24','-f','lavfi','-i','sine=frequency=440','-t','8','-c:v','libx264','-pix_fmt','yuv420p','-c:a','aac','-y',str(fixture)],check=True)
            def downloader(url,folder,cancel,max_bytes,update):
                update(name='Imported stream');shutil.copyfile(fixture,folder/'source.video');return 'Imported stream'
            realprocess=app.process
            def process(folder,config,update):
                (folder/('transcript-range-'+hashlib.sha256(b'1.0:7.0').hexdigest()[:16]+'.json')).write_text(json.dumps([{'start':2,'end':6,'text':'historia'}]))
                return realprocess(folder,config,update)
            server=ThreadingHTTPServer(('127.0.0.1',0),app.Handler);thread=threading.Thread(target=server.serve_forever,daemon=True);thread.start()
            def api(path,method='GET',body=None,auth=True):
                data=json.dumps(body).encode() if body is not None else None
                headers={'Authorization':'Bearer '+app.TOKEN,'Content-Type':'application/json'} if auth else {}
                with urlopen(Request('http://127.0.0.1:'+str(server.server_port)+path,data=data,headers=headers,method=method),timeout=10) as r:return json.load(r)
            def wait(path):
                for _ in range(200):
                    state=api(path)
                    if state['status'] in ('ready','complete','failed'):return state
                    time.sleep(.03)
                self.fail('Worker timeout')
            try:
                with patch.object(app,'download_video',side_effect=downloader),patch.object(app,'process',side_effect=process):
                    with self.assertRaises(HTTPError) as err:api('/imports','POST',{'url':'https://youtu.be/BaW_jenozKc'},auth=False)
                    self.assertEqual(err.exception.code,401)
                    with self.assertRaises(HTTPError):api('/imports','POST',{'url':'http://localhost:8000/'})
                    preview=api('/imports','POST',{'url':'https://youtu.be/BaW_jenozKc'})
                    state=wait('/previews/'+preview['id']);self.assertEqual(state['status'],'ready',state)
                    self.assertEqual(state['name'],'Imported stream');self.assertIn('signature=',state['preview_url'])
                    job=api('/jobs','POST',{'name':state['name'],'preview_id':state['id'],'mode':'keywords','criterion':'historia','minimum':5,'maximum':10,'context':0,'language':'es','range_start':1,'range_end':7})
                    done=wait('/jobs/'+job['id']);self.assertEqual(done['status'],'complete',done)
                    self.assertTrue(done['clips']);self.assertGreaterEqual(done['clips'][0]['start'],1);self.assertLessEqual(done['clips'][0]['end'],7)
                    self.assertFalse((app.PREVIEW_ROOT/preview['id']).exists());self.assertTrue((root/job['id']/'clips.zip').exists())
                entered=threading.Event()
                def slow(url,folder,cancel,*a):entered.set();cancel.wait(5);raise Cancelled()
                with patch.object(app,'download_video',side_effect=slow):
                    preview=api('/imports','POST',{'url':'https://youtu.be/BaW_jenozKc'});self.assertTrue(entered.wait(2))
                    with self.assertRaises(HTTPError):api('/imports','POST',{'url':'https://youtu.be/BaW_jenozKc'})
                    api('/previews/'+preview['id'],'DELETE')
                    app.PREVIEW_POOL.submit(lambda:None).result(timeout=3)
                    self.assertFalse((app.PREVIEW_ROOT/preview['id']).exists())
                with patch.object(app,'download_video',side_effect=ImportFailure('Video privado')):
                    preview=api('/imports','POST',{'url':'https://youtu.be/BaW_jenozKc'})
                    state=wait('/previews/'+preview['id']);self.assertEqual(state['status'],'failed');self.assertIn('privado',state['message'])
            finally:
                server.shutdown();server.server_close();thread.join();app.PREVIEW_POOL.shutdown();app.POOL.shutdown()
