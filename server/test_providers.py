import json, os, tempfile, unittest
from pathlib import Path
from unittest.mock import patch
import httpx
from openai import OpenAI
import pipeline

ENV={'AI_PROVIDER':'gemini','AI_FALLBACK_PROVIDERS':'groq,cloudflare,openrouter',
     'GEMINI_API_KEY':'g','GROQ_API_KEY':'q',
     'CLOUDFLARE_ACCOUNT_ID':'a'*32,'CLOUDFLARE_API_TOKEN':'cf-secret','OPENROUTER_API_KEY':'or-secret'}
SEG=[{'start':0,'end':10,'text':'Historia'},{'start':310,'end':320,'text':'Otra historia'}]
EMPTY='{"clips":[]}'

@patch.dict(os.environ,ENV,clear=True)
class ProviderTests(unittest.TestCase):
    def test_removed_provider_never_called_with_legacy_configuration(self):
        with patch.dict(os.environ, {'MISTRAL_API_KEY':'legacy-secret', 'AI_FALLBACK_PROVIDERS':'groq,mistral,cloudflare,openrouter'}):
            self.assertFalse(pipeline.provider_ready('mistral'))
            self.assertEqual(pipeline.provider_chain(), ['gemini','groq','cloudflare','openrouter'])
            self.assertNotIn('mistral', pipeline.usage_snapshot()['providers'])
            self.assertNotIn('legacy-secret', pipeline.safe_detail(Exception('legacy-secret')))
            with patch('openai.OpenAI') as client:
                with self.assertRaisesRegex(pipeline.ProcessingError, 'Proveedor no admitido'):
                    pipeline.compatible_response('mistral', 'text', lambda *a:None)
                client.assert_not_called()
            calls=[]
            def backup(provider, *args):
                calls.append(provider)
                return EMPTY
            with patch('pipeline.gemini_response', side_effect=pipeline.QuotaError('quota')), patch('pipeline.groq_response', side_effect=pipeline.QuotaError('quota')), patch('pipeline.compatible_response', side_effect=backup), patch('pipeline.time.sleep'):
                pipeline.semantic_hits(SEG, 'historia', lambda *a:None)
            self.assertEqual(calls, ['cloudflare','cloudflare'])

    def test_chain_skips_missing_and_deduplicates(self):
        with patch.dict(os.environ,{'GROQ_API_KEY':'','AI_FALLBACK_PROVIDERS':'gemini,groq,cloudflare,openrouter,groq'}):
            self.assertEqual(pipeline.provider_chain(),['gemini','cloudflare','openrouter'])
    def test_primary_success_never_calls_backups(self):
        with patch('pipeline.gemini_response',return_value=EMPTY),patch('pipeline.groq_response') as groq,patch('pipeline.compatible_response') as backup,patch('pipeline.time.sleep'):
            pipeline.semantic_hits(SEG,'historia',lambda *a:None)
            groq.assert_not_called();backup.assert_not_called()
    def test_order_and_only_pending_block_resumed(self):
        calls=[]
        def backup(provider,*args):
            calls.append(provider)
            if provider!='openrouter':raise pipeline.QuotaError('quota')
            return EMPTY
        with tempfile.TemporaryDirectory() as d,patch('pipeline.gemini_response',side_effect=[EMPTY,pipeline.QuotaError('quota')]) as g,patch('pipeline.groq_response',side_effect=pipeline.QuotaError('quota')),patch('pipeline.compatible_response',side_effect=backup),patch('pipeline.time.sleep'):
            pipeline.semantic_hits(SEG,'historia',lambda *a:None,Path(d))
            self.assertEqual(calls,['cloudflare','openrouter'])
            self.assertEqual(g.call_count,2)
            pipeline.semantic_hits(SEG,'historia',lambda *a:None,Path(d))
            self.assertEqual(calls,['cloudflare','openrouter'])
            self.assertEqual(g.call_count,2)
    def test_all_exhausted_keeps_failure(self):
        with patch('pipeline.gemini_response',side_effect=pipeline.QuotaError('quota')),patch('pipeline.groq_response',side_effect=pipeline.QuotaError('quota')),patch('pipeline.compatible_response',side_effect=pipeline.QuotaError('quota')):
            with self.assertRaisesRegex(pipeline.QuotaError,'No quedan respaldos'):pipeline.semantic_hits(SEG,'x',lambda *a:None)
    def test_size_splits_without_spending_backup(self):
        segments=[{'start':0,'end':5,'text':'a'},{'start':5,'end':10,'text':'b'}]
        with patch('pipeline.gemini_response',side_effect=[pipeline.RequestSizeError(),EMPTY,EMPTY]) as g,patch('pipeline.groq_response') as q,patch('pipeline.time.sleep'):
            pipeline.semantic_hits(segments,'x',lambda *a:None)
            self.assertEqual(g.call_count,3);q.assert_not_called()
    def test_paid_openrouter_model_rejected(self):
        with patch.dict(os.environ,{'OPENROUTER_MODEL':'vendor/paid'}):
            with self.assertRaisesRegex(pipeline.ProcessingError,'pago'):pipeline.validate_provider('openrouter')
    def test_sdk_requests_and_token_accounting(self):
        for provider,key,host in [('cloudflare','cf-secret','api.cloudflare.com'),('openrouter','or-secret','openrouter.ai')]:
            with self.subTest(provider=provider):
                def handler(req):
                    self.assertEqual(req.headers['authorization'],'Bearer '+key)
                    data=json.loads(req.content);self.assertEqual(data['response_format'],{'type':'json_object'})
                    if provider=='openrouter':self.assertEqual(data['provider']['max_price'],{'prompt':0,'completion':0})
                    return httpx.Response(200,json={'choices':[{'finish_reason':'stop','message':{'content':EMPTY}}],'usage':{'prompt_tokens':10,'completion_tokens':2,'total_tokens':12}})
                with OpenAI(api_key=key,http_client=httpx.Client(transport=httpx.MockTransport(handler))) as client,patch('openai.OpenAI',return_value=client) as factory,patch('pipeline._record_global_usage') as record:
                    events=[];self.assertEqual(pipeline.compatible_response(provider,'text',lambda *a:None,events.append),EMPTY)
                    self.assertIn(host,factory.call_args.kwargs['base_url']);self.assertEqual(factory.call_args.kwargs['api_key'],key)
                    self.assertEqual(events[0]['total_tokens'],12);record.assert_called_once()
    def test_statuses_are_safe_and_specific(self):
        for code,kind in [(402,pipeline.QuotaError),(429,pipeline.QuotaError),(401,pipeline.ProcessingError),(403,pipeline.ProcessingError),(413,pipeline.RequestSizeError),(503,pipeline.FallbackRequired)]:
            with self.subTest(code=code):
                with OpenAI(api_key='or-secret',max_retries=0,http_client=httpx.Client(transport=httpx.MockTransport(lambda r:httpx.Response(code,text='or-secret')))) as client,patch('openai.OpenAI',return_value=client),patch('pipeline.time.sleep'):
                    with self.assertRaises(kind) as err:pipeline.compatible_response('openrouter','x',lambda *a:None)
                    self.assertNotIn('or-secret',str(err.exception))
    def test_new_keys_redacted(self):
        detail=pipeline.safe_detail(Exception('cf-secret or-secret'))
        for key in ('cf-secret','or-secret'):self.assertNotIn(key,detail)
