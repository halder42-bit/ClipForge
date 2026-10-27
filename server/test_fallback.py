import io, json, os, tempfile, unittest
from pathlib import Path
from unittest.mock import patch
from urllib.error import HTTPError
import pipeline
import httpx
from openai import OpenAI
from contextlib import contextmanager

ENV={'AI_PROVIDER':'gemini','GEMINI_API_KEY':'gemini-test','AI_FALLBACK_PROVIDER':'groq','GROQ_API_KEY':'groq-secret','GEMINI_REQUEST_INTERVAL':'0','GROQ_REQUEST_INTERVAL':'0'}
SEGMENTS=[{'start':0,'end':10,'text':'Primera historia'}, {'start':310,'end':320,'text':'Segunda historia'}, {'start':610,'end':620,'text':'Tercera historia'}]
EMPTY='{"clips":[]}'

@patch.dict(os.environ,ENV)
class FallbackTests(unittest.TestCase):
    def test_switch_once_keep_primary_results_and_reuse_both_caches(self):
        result='{"clips":[{"start":1,"end":8,"title":"Historia"}]}'
        with tempfile.TemporaryDirectory() as d, patch('pipeline.gemini_response',side_effect=[result,pipeline.QuotaError('cuota')]) as gemini, patch('pipeline.groq_response',return_value=EMPTY) as groq:
            progress=[]
            hits=pipeline.semantic_hits(SEGMENTS,'historias',lambda p,m:progress.append(m),Path(d))
            self.assertEqual(len(hits),1)
            self.assertEqual(gemini.call_count,2)
            self.assertEqual(groq.call_count,2)
            self.assertTrue(any('Continuando' in m for m in progress))
            self.assertEqual(pipeline.semantic_hits(SEGMENTS,'historias',lambda *x:None,Path(d)),hits)
            self.assertEqual(gemini.call_count,2)
            self.assertEqual(groq.call_count,2)

    def test_both_quotas_fail_and_resume_pending_only(self):
        with tempfile.TemporaryDirectory() as d, patch('pipeline.gemini_response',side_effect=pipeline.QuotaError('gemini cuota')) as gemini, patch('pipeline.groq_response',side_effect=[EMPTY,pipeline.QuotaError('groq cuota')]) as groq:
            with self.assertRaisesRegex(pipeline.QuotaError,'groq cuota'):
                pipeline.semantic_hits(SEGMENTS,'historias',lambda *x:None,Path(d))
            self.assertEqual(len(list(Path(d).glob('selection-*.json'))),1)
            groq.side_effect=None;groq.return_value=EMPTY;groq.reset_mock()
            pipeline.semantic_hits(SEGMENTS,'historias',lambda *x:None,Path(d))
            self.assertEqual(groq.call_count,2)

    def test_no_fallback_on_auth_or_other_errors(self):
        with patch('pipeline.gemini_response',side_effect=pipeline.ProcessingError('clave inválida')), patch('pipeline.groq_response') as groq:
            with self.assertRaisesRegex(pipeline.ProcessingError,'clave inválida'):
                pipeline.semantic_hits(SEGMENTS,'historias',lambda *x:None)
            groq.assert_not_called()

    def test_no_fallback_without_key(self):
        with patch.dict(os.environ,{'GROQ_API_KEY':''}), patch('pipeline.gemini_response',side_effect=pipeline.QuotaError('cuota')), patch('pipeline.groq_response') as groq:
            self.assertFalse(pipeline.fallback_ready())
            with self.assertRaises(pipeline.QuotaError):pipeline.semantic_hits(SEGMENTS,'historias',lambda *x:None)
            groq.assert_not_called()

    def test_fallback_can_be_disabled(self):
        with patch.dict(os.environ,{'AI_FALLBACK_PROVIDER':''}):self.assertFalse(pipeline.fallback_ready())


    def test_fallback_on_gemini_connection_disconnect(self):
        result='{"clips":[]} '
        with tempfile.TemporaryDirectory() as d, patch('pipeline.gemini_response',side_effect=pipeline.FallbackRequired('RemoteDisconnected')) as gemini, patch('pipeline.groq_response',return_value=EMPTY) as groq:
            progress=[]
            hits=pipeline.semantic_hits(SEGMENTS,'historias',lambda p,m:progress.append(m),Path(d))
            self.assertEqual(hits,[])
            self.assertEqual(gemini.call_count,1)
            self.assertEqual(groq.call_count,3)
            self.assertTrue(any('Continuando con Groq' in m for m in progress))

    @patch.dict(os.environ, {'GEMINI_API_KEY':'test-secret','AI_FALLBACK_PROVIDER':'groq','GROQ_API_KEY':'groq-secret'})
    def test_gemini_retries_network_disconnect_then_requests_fallback(self):
        from urllib.error import URLError
        with patch('pipeline.urlopen',side_effect=URLError('Remote end closed connection without response')) as call, patch('pipeline.time.sleep') as sleep:
            progress=[]
            with self.assertRaises(pipeline.FallbackRequired):
                pipeline.gemini_response('test',lambda p,m:progress.append(m))
            self.assertEqual(call.call_count,3)
            self.assertEqual([c.args[0] for c in sleep.call_args_list],[10,20])
            self.assertTrue(any('cerró la conexión' in m for m in progress))


    @patch.dict(os.environ, {'GEMINI_API_KEY':'test-secret','AI_FALLBACK_PROVIDER':'groq','GROQ_API_KEY':'groq-secret'})
    def test_gemini_503_after_retries_requests_fallback(self):
        with patch('pipeline.urlopen',side_effect=HTTPError('url',503,'service unavailable',{},None)) as call, patch('pipeline.time.sleep') as sleep:
            with self.assertRaises(pipeline.FallbackRequired):
                pipeline.gemini_response('test',lambda *x:None)
            self.assertEqual(call.call_count,3)
            self.assertEqual([c.args[0] for c in sleep.call_args_list],[20,40])

    @contextmanager
    def groq_transport(self, handler):
        client=OpenAI(api_key='groq-secret', base_url='https://api.groq.com/openai/v1',
                      max_retries=0, http_client=httpx.Client(transport=httpx.MockTransport(handler)))
        with patch('openai.OpenAI', return_value=client) as factory:
            yield factory

    def test_groq_http_request_and_diagnostic_redaction(self):
        events=[]
        def handler(req):
            self.assertEqual(req.headers['Authorization'],'Bearer groq-secret')
            self.assertEqual(str(req.url),'https://api.groq.com/openai/v1/chat/completions')
            self.assertNotIn('Python-urllib',req.headers['User-Agent'])
            body=json.loads(req.content)
            self.assertEqual(body['model'],'openai/gpt-oss-120b')
            self.assertEqual(body['reasoning_effort'],'low')
            self.assertEqual(body['response_format'],{'type':'json_object'})
            return httpx.Response(200,json={'choices':[{'finish_reason':'stop','message':{'content':EMPTY}}],
                'usage':{'prompt_tokens':10,'completion_tokens':5,'total_tokens':15}},
                headers={'x-ratelimit-remaining-tokens':'500'})
        with self.groq_transport(handler) as factory, patch('pipeline._record_global_usage') as record:
            self.assertEqual(pipeline.groq_response('transcript',lambda *x:None,events.append),EMPTY)
            self.assertEqual(factory.call_args.kwargs['max_retries'],0)
            self.assertEqual(factory.call_args.kwargs['api_key'],'groq-secret')
            self.assertEqual(events[0]['total_tokens'],15)
            self.assertEqual(events[0]['rate_limit_remaining_tokens'],500)
            record.assert_called_once()
        self.assertNotIn('groq-secret',pipeline.safe_detail(RuntimeError('groq-secret')))

    def test_groq_retry_after_respected_and_quota_bounded(self):
        calls=[]
        def handler(req):
            calls.append(req)
            return httpx.Response(429,json={'error':{'message':'quota'}},headers={'Retry-After':'7'})
        with self.groq_transport(handler), patch('pipeline.time.sleep') as sleep:
            with self.assertRaises(pipeline.QuotaError):pipeline.groq_response('test',lambda *x:None)
            self.assertEqual(len(calls),3)
            self.assertEqual([x.args[0] for x in sleep.call_args_list],[7,7])

    def test_partial_output_not_cached_as_success(self):
        def handler(req):
            return httpx.Response(200,json={'choices':[{'finish_reason':'length','message':{'content':EMPTY}}]})
        with self.groq_transport(handler):
            with self.assertRaises(pipeline.ProcessingError):pipeline.groq_response('test',lambda *x:None)

    def test_groq_status_errors_are_specific_and_do_not_expose_response(self):
        for status,expected in [(401,'clave'),(403,'HTTP 403'),(404,'GROQ_MODEL'),(400,'formato')]:
            with self.subTest(status=status):
                def handler(req):
                    return httpx.Response(status,text='groq-secret sensitive response')
                with self.groq_transport(handler):
                    with self.assertRaisesRegex(pipeline.ProcessingError,expected) as error:
                        pipeline.groq_response('test',lambda *x:None)
                    self.assertNotIn('groq-secret',str(error.exception))
                    self.assertNotIn('sensitive response',str(error.exception))

    def test_groq_413_is_reducible_and_does_not_retry_the_same_request(self):
        calls=[]
        def handler(req):
            calls.append(req)
            return httpx.Response(413,text='groq-secret private organization details')
        with self.groq_transport(handler),patch('pipeline.time.sleep') as sleep:
            with self.assertRaisesRegex(pipeline.RequestSizeError,'413') as error:
                pipeline.groq_response('test',lambda *x:None)
            self.assertEqual(len(calls),1);sleep.assert_not_called()
            self.assertNotIn('groq-secret',str(error.exception))

    def test_groq_connection_error_is_safe(self):
        def handler(req):
            raise httpx.ConnectError('groq-secret',request=req)
        with self.groq_transport(handler):
            with self.assertRaisesRegex(pipeline.ProcessingError,'conectarse') as error:
                pipeline.groq_response('test',lambda *x:None)
            self.assertNotIn('groq-secret',str(error.exception))

    def test_long_retry_after_does_not_retry_early(self):
        def handler(req):
            return httpx.Response(429,json={'error':{'message':'quota'}},headers={'Retry-After':'180'})
        with self.groq_transport(handler), patch('pipeline.time.sleep') as sleep:
            with self.assertRaisesRegex(pipeline.QuotaError,'espera prolongada'):
                pipeline.groq_response('test',lambda *x:None)
            sleep.assert_not_called()

if __name__=='__main__': unittest.main()

