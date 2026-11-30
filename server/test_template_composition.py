import base64
import importlib.util
import io
import json
import os
import tempfile
import threading
import time
import unittest
from http.server import ThreadingHTTPServer
from pathlib import Path
from unittest.mock import patch
from urllib.error import HTTPError
from urllib.request import Request, urlopen
from PIL import Image
import template_composition as composition


class TemplateCompositionTests(unittest.TestCase):
    def test_relative_layers_and_invalid_media(self):
        layer={'type':'text','text':'Título','start':.25,'end':.75,'x':50,'y':15,'width':80,'size':48}
        value=composition.composition({'version':1,'layers':[layer]},lambda _:False)
        self.assertEqual([(x['start'],x['end']) for x in composition.instantiate(value,10,30)],[(15,25)])
        self.assertEqual([(x['start'],x['end']) for x in composition.instantiate(value,0,8)],[(2,6)])
        for bad in ({**layer,'start':float('nan')},{**layer,'end':1.01},{**layer,'type':'script'},
                    {**layer,'type':'image','image_id':'a'*32}):
            with self.assertRaises((ValueError,TypeError)):
                composition.composition({'version':1,'layers':[bad]},lambda _:False)
        with self.assertRaises(ValueError):composition.thumbnail('data:image/svg+xml,<svg onload="x"/>')
        image=io.BytesIO();Image.new('RGB',(80,140),'green').save(image,format='PNG')
        png='data:image/png;base64,'+base64.b64encode(image.getvalue()).decode()
        self.assertEqual(composition.thumbnail(png),png)

    def test_api_create_update_reload_conflict_render_and_delete(self):
        with tempfile.TemporaryDirectory() as temp,patch.dict(os.environ,{'DATA_DIR':temp,'APP_TOKEN':'composition-test-token-at-least-24-characters','GEMINI_API_KEY':''}):
            spec=importlib.util.spec_from_file_location('composition_test_app',Path(__file__).with_name('app.py'))
            app=importlib.util.module_from_spec(spec);spec.loader.exec_module(app)
            parent=Path(temp)/('a'*32);parent.mkdir();(parent/'clip-001.mp4').write_bytes(b'source is retained')
            app.save(parent,id=parent.name,status='complete',created=time.time(),config={'language':'es'},clips=[{'file':'clip-001.mp4','title':'Prueba'}])
            server=ThreadingHTTPServer(('127.0.0.1',0),app.Handler);threading.Thread(target=server.serve_forever,daemon=True).start()
            base='http://127.0.0.1:'+str(server.server_port)
            def req(path,data=None,method=None,auth=True):
                headers={'Content-Type':'application/json'}
                if auth:headers['Authorization']='Bearer '+app.TOKEN
                with urlopen(Request(base+path,data=json.dumps(data).encode() if data is not None else None,headers=headers,method=method),timeout=10) as response:return json.load(response)
            payload={'name':'Mi plantilla','settings':{'aspect':'vertical','caption':'none'},'composition':{'version':1,'layers':[{'type':'text','text':'Hola','start':.1,'end':.9}]}}
            try:
                with self.assertRaises(HTTPError):req('/editing/templates',payload,auth=False)
                item=req('/editing/templates',payload)
                self.assertEqual(item['composition']['layers'][0]['text'],'Hola')
                self.assertEqual(req('/editing/library')['templates'][-1]['id'],item['id'])
                changed=req('/editing/templates',{**payload,'id':item['id'],'expected_updated':item['created'],'name':'Renombrada'})
                self.assertEqual(changed['id'],item['id']);self.assertEqual(changed['created'],item['created'])
                self.assertIn('updated',changed)
                with self.assertRaises(HTTPError) as conflict:req('/editing/templates',{**payload,'id':item['id'],'expected_updated':item['created']})
                self.assertIn('otra ventana',conflict.exception.read().decode())
                with self.assertRaises(HTTPError):req('/editing/templates',{**payload,'id':'vertical'})
                # Validate template instantiation through the actual render API;
                # FFmpeg layer export is covered by the existing timeline tests.
                seen={}
                def capture(folder,fn,config):
                    seen.update(config);app.EDITING.save(folder,status='complete')
                with patch.object(app.EDITING,'launch',side_effect=capture):
                    render=req('/editing/renders',{'job_id':parent.name,'clip':'clip-001.mp4','start':10,'end':30,'edit_mode':'template','template_id':item['id']})
                self.assertEqual(seen['timeline']['layers'][0]['start'],12)
                self.assertEqual(seen['timeline']['layers'][0]['end'],28)
                self.assertTrue(seen['settings']['remove_silence'])
                # A direct template render must use its saved original-audio volume.
                updated=req('/editing/templates',{**payload,'id':item['id'],'expected_updated':changed['updated'],
                    'composition':{'version':2,'audio_volume':17,'layers':payload['composition']['layers']}})
                with patch.object(app.EDITING,'launch',side_effect=capture):
                    req('/editing/renders',{'job_id':parent.name,'clip':'clip-001.mp4','start':5,'end':15,'edit_mode':'template','template_id':item['id']})
                self.assertEqual(seen['timeline']['audio_volume'],17)
                self.assertEqual([(x['start'],x['end']) for x in seen['timeline']['layers']],[(1,9)])
                fresh=req('/editing/templates/'+item['id'])
                self.assertTrue(fresh['available']);self.assertEqual(fresh['resources'],[])
                self.assertEqual(fresh['updated'],updated['updated'])
                with self.assertRaises(HTTPError):req('/editing/templates/'+item['id'],auth=False)
                req('/editing/templates/'+item['id'],method='DELETE')
                with self.assertRaises(HTTPError) as removed:req('/editing/templates/'+item['id'])
                self.assertEqual(removed.exception.code,404)
                self.assertFalse(any(x['id']==item['id'] for x in req('/editing/library')['templates']))
                self.assertTrue((parent/'clip-001.mp4').exists())
                self.assertEqual(req('/editing/tasks/'+render['id'])['config']['template']['name'],'Renombrada')
            finally:
                server.shutdown();server.server_close();app.POOL.shutdown();app.PREVIEW_POOL.shutdown()


if __name__=='__main__':unittest.main()
