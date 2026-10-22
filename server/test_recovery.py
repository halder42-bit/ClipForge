import io, json, os, tempfile, unittest
from pathlib import Path
from unittest.mock import patch
from urllib.error import HTTPError
import pipeline

class RecoveryTests(unittest.TestCase):
    def test_keyword_punctuation_and_no_preceding_false_hit(self):
        segments=[{'start':0,'end':2,'text':'Hola a todos'}, {'start':3,'end':5,'text':'¡Vea, pues! Les cuento.'}]
        hits=pipeline.keyword_hits(segments,'vea pues; LES CUENTO')
        self.assertEqual(len(hits),1)
        self.assertEqual(hits[0]['start'],3)

    def test_keyword_does_not_bridge_long_silence(self):
        self.assertFalse(pipeline.keyword_hits([{'start':0,'end':2,'text':'les voy'}, {'start':40,'end':43,'text':'a contar'}], 'les voy a contar'))

    @patch.dict(os.environ, {'AI_PROVIDER':'gemini','GEMINI_API_KEY':'test-secret','GEMINI_REQUEST_INTERVAL':'0'})
    def test_gemini_http_contract(self):
        body={'candidates':[{'finishReason':'STOP','content':{'parts':[{'text':'{"clips":[]}'}]}}]}
        with patch('pipeline.urlopen',return_value=io.StringIO(json.dumps(body))) as request:
            self.assertEqual(json.loads(pipeline.gemini_response('test transcript',lambda *x:None)),{'clips':[]})
            req=request.call_args.args[0]
            self.assertEqual(req.get_header('X-goog-api-key'),'test-secret')
            self.assertNotIn('test-secret',req.full_url)
            self.assertEqual(json.loads(req.data)['generationConfig']['responseMimeType'],'application/json')

    @patch.dict(os.environ, {'AI_PROVIDER':'gemini','GEMINI_API_KEY':'test-secret','GEMINI_REQUEST_INTERVAL':'0'})
    def test_resume_selection_cache_and_validate_timestamps(self):
        segments=[{'start':0,'end':20,'text':'Una historia.'}]
        reply=json.dumps({'clips':[{'start':1,'end':12,'title':'Historia'},{'start':-1,'end':1000}]})
        with tempfile.TemporaryDirectory() as d, patch('pipeline.gemini_response',return_value=reply) as call:
            first=pipeline.semantic_hits(segments,'historia',lambda *x:None,Path(d))
            second=pipeline.semantic_hits(segments,'historia',lambda *x:None,Path(d))
            self.assertEqual(first,second)
            self.assertEqual(len(first),1)
            self.assertEqual(call.call_count,1)

    @patch.dict(os.environ, {'GEMINI_API_KEY':'test-secret'})
    def test_quota_exhaustion_is_explicit_and_bounded(self):
        with patch('pipeline.urlopen',side_effect=HTTPError('url',429,'quota',{},None)) as call, patch('pipeline.time.sleep'):
            with self.assertRaisesRegex(pipeline.ProcessingError,'cuota'):
                pipeline.gemini_response('test',lambda *x:None)
            self.assertEqual(call.call_count,3)

    @patch.dict(os.environ, {'GEMINI_API_KEY':'test-secret','APP_TOKEN':'private-app-token'})
    def test_redacts_keys_in_diagnostic(self):
        detail=pipeline.safe_detail(RuntimeError('test-secret private-app-token key=another-secret'))
        for secret in ('test-secret','private-app-token','another-secret'):
            self.assertNotIn(secret,detail)

    def test_model_permission_error_is_actionable(self):
        self.assertIn('actualizar.bat',pipeline.error_message(PermissionError('denied'),'model'))

if __name__=='__main__': unittest.main()
