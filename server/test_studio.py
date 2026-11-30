"""Phase 3: real HTTP imports and FFmpeg composition, no remote AI calls."""
import base64
import importlib.util
import io
import json
import os
import subprocess
import tempfile
import threading
import time
import unittest
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, urlopen
from http.server import ThreadingHTTPServer
from unittest.mock import patch
from concurrent.futures import ThreadPoolExecutor
from PIL import Image
import numpy as np
import editing
import template_composition as model


def ffmpeg(*args):
    return subprocess.run(['ffmpeg', '-v', 'error', '-y', *map(str, args)], check=True, capture_output=True).stdout


class StudioTests(unittest.TestCase):
    def test_sequence_layer_and_template_validation(self):
        self.assertEqual(model.sequence([{'start':2,'end':3},{'start':0,'end':1},{'start':0,'end':1}],0,3),[(2,3),(0,1),(0,1)])
        for rows in ([{'start':float('nan'),'end':1}],[{'start':0,'end':.01}],[],[{'start':0,'end':600}]*2):
            with self.assertRaises((ValueError,TypeError)):model.sequence(rows,0,600)
        asset={'id':'b'*32,'kind':'audio','status':'ready','duration':5}
        layer={'type':'audio','media_id':asset['id'],'start':0,'end':1,'source_in':1,'volume':50}
        template=model.composition({'version':2,'audio_volume':25,'layers':[layer]},lambda _:False,lambda _:asset)
        self.assertEqual(template['audio_volume'],25)
        expanded=model.instantiate(template,10,20,lambda _:asset)
        self.assertEqual((expanded[0]['start'],expanded[0]['end']),(0,4))
        for bad in ({**layer,'media_id':'../secret'},{**layer,'volume':float('nan')},{**layer,'type':'command'}):
            with self.assertRaises((ValueError,TypeError)):model.layers([bad],0,2,lambda _:False,lambda _:None,2)

    def test_reordered_segments_keep_one_audio_video_clock(self):
        with tempfile.TemporaryDirectory() as d,ThreadPoolExecutor(1) as pool:
            root=Path(d);e=editing.Editor(root,threading.RLock(),pool,'x'*24);folder,_=e.task('render')
            source=folder/'source.mp4'
            ffmpeg('-f','lavfi','-i','color=c=red:size=160x90:rate=60:duration=2','-f','lavfi','-i','sine=frequency=440:duration=2','-c:v','libx264','-pix_fmt','yuv420p','-c:a','aac','-shortest',source)
            segments=[(1.01,1.083),(.17,.244)]*25
            out=folder/'reordered.mp4';e.cut_segments(folder,source,segments,out)
            info=json.loads(subprocess.run(['ffprobe','-v','error','-show_streams','-of','json',str(out)],capture_output=True,text=True,check=True).stdout)
            durations=[float(s['duration']) for s in info['streams']]
            expected=sum(b-a for a,b in segments)
            self.assertLess(abs(durations[0]-durations[1]),.04)
            for length in durations:self.assertAlmostEqual(length,expected,delta=.06)

    def test_http_import_mix_overlay_snapshot_and_delete(self):
        with tempfile.TemporaryDirectory() as d,patch.dict(os.environ,{'DATA_DIR':d,'APP_TOKEN':'studio-test-token-at-least-24-characters','GEMINI_API_KEY':''}):
            root=Path(d);spec=importlib.util.spec_from_file_location('studio_test_app',Path(__file__).with_name('app.py'))
            app=importlib.util.module_from_spec(spec);spec.loader.exec_module(app)
            job=root/('a'*32);job.mkdir();source=job/'clip-001.mp4'
            ffmpeg('-f','lavfi','-i',"color=c=red:size=320x180:rate=60:duration=3,drawbox=x=0:y=0:w=iw:h=ih:color=green:t=fill:enable='gte(t,1)',drawbox=x=0:y=0:w=iw:h=ih:color=blue:t=fill:enable='gte(t,2)'",
                   '-f','lavfi','-i','sine=frequency=440:duration=3','-c:v','libx264','-pix_fmt','yuv420p','-c:a','aac','-shortest',source)
            clip=root/'overlay.mp4';music=root/'music.wav'
            ffmpeg('-f','lavfi','-i','color=c=cyan:size=80x80:rate=30:duration=2','-c:v','libx264','-pix_fmt','yuv420p',clip)
            ffmpeg('-f','lavfi','-i','sine=frequency=1000:duration=3',music)
            app.save(job,id=job.name,status='complete',created=time.time(),config={'language':'es'},clips=[{'file':source.name,'title':'Prueba'}])
            server=ThreadingHTTPServer(('127.0.0.1',0),app.Handler);threading.Thread(target=server.serve_forever,daemon=True).start()
            base='http://127.0.0.1:'+str(server.server_port)
            def req(path,data=None,method=None,auth=True,headers=None,raw=False):
                hd=dict(headers or {})
                if auth:hd['Authorization']='Bearer '+app.TOKEN
                if data is not None and not isinstance(data,bytes):hd['Content-Type']='application/json';data=json.dumps(data).encode()
                with urlopen(Request(base+path,data=data,method=method,headers=hd),timeout=30) as r:
                    return (r.status,r.read()) if raw else json.load(r)
            def poll(path,terminal):
                for _ in range(300):
                    item=req(path)
                    if item['status'] in terminal:return item
                    time.sleep(.05)
                self.fail('La tarea no terminó.')
            def upload(kind,path):
                item=req('/editing/media',{'kind':kind,'name':path.name})
                req('/editing/media/'+item['id']+'/source',path.read_bytes(),'PUT')
                item=poll('/editing/media/'+item['id'],('ready','failed'))
                self.assertEqual(item['status'],'ready',item);return item
            try:
                with self.assertRaises(HTTPError):req('/editing/media',auth=False)
                audio=upload('audio',music);video=upload('video',clip)
                self.assertEqual(req(video['url'],auth=False,headers={'Range':'bytes=0-15'},raw=True)[0],206)
                with self.assertRaises(HTTPError):req('/editing/media-files/'+video['id']+'/source.mp4',auth=False,raw=True)
                image=io.BytesIO();Image.new('RGB',(20,20),'white').save(image,format='PNG')
                png=req('/editing/logos',{'name':'Marca','data':base64.b64encode(image.getvalue()).decode()})
                layers=[
                    {'type':'video','media_id':video['id'],'start':.5,'end':1.25,'source_in':.1,'volume':0,'width':25,'x':100,'y':0,'track':1},
                    {'type':'audio','media_id':audio['id'],'start':.25,'end':1.75,'source_in':.25,'volume':50,'track':0},
                    {'type':'image','image_id':png['id'],'start':0,'end':.4,'width':10,'x':0,'y':0,'track':2},
                    {'type':'shape','shape':'rectangle','color':'#00ff00','start':1.4,'end':1.9,'width':25,'height':20,'x':0,'y':100,'track':3},
                    {'type':'caption','text':r'{\p1} HOLA','start':.1,'end':.4,'width':80,'x':50,'y':70,'size':20,'color':'#ffffff','track':5},
                    {'type':'shape','shape':'rectangle','color':'#c000c0','start':.1,'end':.3,'width':80,'height':25,'x':50,'y':70,'track':6}]
                data={'job_id':job.name,'clip':source.name,'start':0,'end':3,'edit_mode':'manual','overrides':{'caption':'none','remove_silence':False},
                      'timeline':{'version':2,'audio_volume':0,'segments':[{'start':2,'end':3},{'start':0,'end':1}],'layers':layers}}
                task=req('/editing/renders',data);done=poll('/editing/tasks/'+task['id'],('complete','failed'))
                self.assertEqual(done['status'],'complete',done)
                out=app.EDITING.home/'tasks'/task['id']/'output.mp4'
                self.assertAlmostEqual(editing.probe(out)[0],2,delta=.08)
                def frame(t):return np.frombuffer(ffmpeg('-ss',t,'-i',out,'-frames:v','1','-f','rawvideo','-pix_fmt','rgb24','pipe:1'),dtype=np.uint8).reshape(180,320,3)
                self.assertGreater(frame(.2)[140,150,2],180) # Source was reordered: blue comes first.
                self.assertGreater(frame(1.2)[140,150,0],180) # Red comes second.
                pixel=frame(.7)[20,290];self.assertGreater(pixel[1],180);self.assertGreater(pixel[2],180) # Cyan overlay.
                self.assertGreater(frame(1.6)[165,20,1],180) # Object at the lower left.
                self.assertTrue((frame(.2)[10,10]>200).all()) # Saved PNG.
                samples=np.frombuffer(ffmpeg('-i',out,'-vn','-ar','48000','-ac','1','-f','f32le','pipe:1'),dtype=np.float32)
                rms=lambda a,b:float(np.sqrt(np.mean(samples[int(a*48000):int(b*48000)]**2)))
                self.assertGreater(rms(.6,.9),.025);self.assertLess(rms(.05,.15),.005);self.assertLess(rms(1.85,1.95),.005)
                self.assertNotIn(r'{\p1}',(out.parent/'timeline-captions-0.ass').read_text())
                self.assertLess(frame(.2)[100:130,40:280,1].max(),40) # Higher object covers captions.
                self.assertGreater(frame(.35)[100:140,40:280,1].max(),180) # Caption visible after object ends.
                # Template references block library deletion, while existing MP4s remain immutable.
                template=req('/editing/templates',{'name':'Recursos','settings':{'caption':'none'},'composition':{'version':2,'layers':[{**layers[0],'start':0,'end':1},{**layers[2],'start':0,'end':1}]}})
                overview=req('/editing/templates/'+template['id'])
                self.assertEqual(template['resources'],overview['resources'])
                self.assertTrue(overview['available']);self.assertEqual(len(overview['resources']),2)
                self.assertEqual({x['name'] for x in overview['resources']},{'overlay.mp4','Marca'})
                # A file lost outside the app must be visible before silence analysis.
                saved_video=app.EDITING.media.path(app.EDITING.media.get(video['id']))
                held=saved_video.with_suffix('.held');saved_video.rename(held)
                try:
                    unavailable=req('/editing/templates/'+template['id'])
                    self.assertFalse(unavailable['available'])
                    self.assertEqual([x['name'] for x in unavailable['resources'] if not x['available']],['overlay.mp4'])
                    self.assertEqual(unavailable['composition'],template['composition'])
                    self.assertFalse(next(x for x in req('/editing/library')['templates'] if x['id']==template['id'])['available'])
                finally:held.rename(saved_video)
                self.assertTrue(req('/editing/templates/'+template['id'])['available'])
                with self.assertRaises(HTTPError):req('/editing/media/'+video['id'],method='DELETE')
                with self.assertRaises(HTTPError):req('/editing/logos/'+png['id'],method='DELETE')
                req('/editing/templates/'+template['id'],method='DELETE')
                req('/editing/media/'+video['id'],method='DELETE');req('/editing/logos/'+png['id'],method='DELETE')
                self.assertTrue(out.is_file());self.assertTrue(source.is_file())
                broken=req('/editing/media',{'kind':'audio','name':'inválido.wav'})
                req('/editing/media/'+broken['id']+'/source',b'not an audio file','PUT')
                failed=poll('/editing/media/'+broken['id'],('failed','ready'))
                self.assertEqual(failed['status'],'failed');self.assertTrue(failed['message'])
            finally:
                server.shutdown();server.server_close();app.POOL.shutdown();app.PREVIEW_POOL.shutdown()


if __name__=='__main__':unittest.main()
