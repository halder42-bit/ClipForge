"""Selection behavior with controlled responses. No provider credentials or API traffic."""
import asyncio
import importlib.util
import json
import os
import tempfile
import threading
import time
import unittest
from pathlib import Path
from http.server import ThreadingHTTPServer
from unittest.mock import patch, AsyncMock
from urllib.request import Request, urlopen
from urllib.error import HTTPError

import httpx
import pipeline as p
import ai_selection as a

ENV={'AI_PROVIDER':'gemini','AI_FALLBACK_PROVIDERS':'groq,cloudflare,openrouter',
     'GEMINI_API_KEY':'gemini-test-secret','GROQ_API_KEY':'groq-test-secret',
     'CLOUDFLARE_ACCOUNT_ID':'a'*32,'CLOUDFLARE_API_TOKEN':'cf-test-secret','OPENROUTER_API_KEY':'or-test-secret',
     'AI_SELECTION_STRATEGY':'economy','AI_SELECTION_ORDER':'configured','AI_SELECTION_WORKERS':'1',
     'AI_SELECTION_BLOCK_SECONDS':'300','AI_SELECTION_HEDGE_SECONDS':'.1','AI_SELECTION_COOLDOWN_WAIT':'0'}
SEG=[{'start':0,'end':10,'text':'Primera historia'}, {'start':310,'end':320,'text':'Segunda historia'}, {'start':610,'end':620,'text':'Tercera historia'}]
EMPTY='{"clips":[]}'

class SelectionTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory();self.root=Path(self.temp.name)
        self.env=patch.dict(os.environ,{**ENV,'DATA_DIR':self.temp.name},clear=True);self.env.start()
        self.folder=self.root/'job';self.folder.mkdir();self.calls=[];self.progress=[]
    def tearDown(self):self.env.stop();self.temp.cleanup()
    async def run_selection(self,handler,segments=SEG,criterion='historias',folder=None,settings=None):
        async def transport(client,row,payload,timeout,on_usage):
            self.calls.append((row['provider'],row['model'],json.loads(payload)))
            return await handler(row,json.loads(payload))
        with patch('ai_selection.request',side_effect=transport):
            engine=a.Selection(folder or self.folder,lambda n,m:self.progress.append((n,m)),None,settings)
            result=await engine.run(segments,criterion)
            return result,engine
    def events(self):return json.loads((self.folder/'ai-diagnostics.json').read_text())['events']

    async def test_primary_success_then_cross_job_cache_without_new_requests(self):
        async def answer(row,data):return EMPTY
        result,engine=await self.run_selection(answer)
        self.assertEqual(result,[]);self.assertEqual([x[0] for x in self.calls],['gemini']*3)
        other=self.root/'other';other.mkdir()
        await self.run_selection(answer,folder=other)
        self.assertEqual(len(self.calls),3)
        self.assertTrue(all(e['status']=='cache' for e in json.loads((other/'ai-diagnostics.json').read_text())['events']))
        await self.run_selection(answer,criterion='otra cosa');self.assertEqual(len(self.calls),6)
        with patch.dict(os.environ,{'GEMINI_MODEL':'another-model'}):
            await self.run_selection(answer);self.assertEqual(len(self.calls),9)
        a.clear_job_cache(self.folder);self.assertEqual(list(engine.cache.glob('*.json')),[])

    async def test_quota_chain_pending_only_and_retry_after(self):
        async def answer(row,data):
            start=data['transcripcion'][0]['start']
            if row['provider']=='gemini' and start==0:return '{"clips":[{"start":1,"end":8,"title":"Historia"}]}'
            if row['provider']!='openrouter':raise a.Failure('quota',row['provider']+' cuota',429,180)
            return EMPTY
        result,engine=await self.run_selection(answer)
        self.assertEqual(len(result),1)
        self.assertEqual([x[0] for x in self.calls],['gemini','gemini','groq','cloudflare','openrouter','openrouter'])
        self.assertGreater(engine.state(engine.providers[0])['retry_at'],time.time()+170)
        await self.run_selection(answer);self.assertEqual(len(self.calls),6)
        self.assertEqual([v for v,_ in self.progress[:9]],sorted(v for v,_ in self.progress[:9]))
        self.assertTrue(any(e['status']=='skipped' for e in self.events()))
        self.assertNotIn('gemini-test-secret',json.dumps(a.health_snapshot()))

    async def test_exhaustion_preserves_completed_blocks_and_resumes_after_cooldown(self):
        async def answer(row,data):
            if row['provider']=='groq' and data['transcripcion'][0]['start']==0:return EMPTY
            raise a.Failure('quota',row['provider']+' cuota')
        with self.assertRaisesRegex(p.QuotaError,'No quedan respaldos'):await self.run_selection(answer)
        self.assertEqual(len(list(self.folder.glob('selection-*.json'))),1)
        async def recovered(row,data):return EMPTY
        # Advancing the cooldown is equivalent to waiting, without a slow test.
        health=json.loads((self.root/'ai-provider-health.json').read_text())
        for row in health.values():row['retry_at']=0
        a.write(self.root/'ai-provider-health.json',health)
        self.calls.clear();await self.run_selection(recovered)
        self.assertEqual(len(self.calls),2);self.assertTrue(all(x[2]['transcripcion'][0]['start']>0 for x in self.calls))

    async def test_bad_key_is_blocked_backups_continue_changed_key_recovers(self):
        async def answer(row,data):
            if row['provider']=='gemini':raise a.Failure('config','Clave inválida gemini-test-secret',401)
            return EMPTY
        await self.run_selection(answer)
        self.assertEqual([x[0] for x in self.calls],['gemini','groq','groq','groq'])
        self.assertTrue(a.health_snapshot()['providers'][0]['blocked'])
        self.assertNotIn('gemini-test-secret',json.dumps(self.events()))
        self.calls.clear()
        async def recovered(row,data):return EMPTY
        with patch.dict(os.environ,{'GEMINI_API_KEY':'changed-test-key'}):
            await self.run_selection(recovered,criterion='diferente')
        self.assertEqual([x[0] for x in self.calls],['gemini']*3)

    async def test_consecutive_failures_open_circuit_and_recovery_probe(self):
        async def answer(row,data):
            if row['provider']=='gemini':raise a.Failure('connection','Conexión cerrada')
            return EMPTY
        _,engine=await self.run_selection(answer)
        self.assertEqual([x[0] for x in self.calls],['gemini','groq','gemini','groq','groq'])
        self.assertGreater(a.health_snapshot()['providers'][0]['retry_at'],time.time())
        self.assertEqual(engine.state(engine.providers[0])['consecutive'],2)

    async def test_18_of_46_blocks_resume_during_cooldown_without_repeating_completed_calls(self):
        segments=[{'start':i*160+30,'end':i*160+40,'text':f'Historia {i}'} for i in range(46)]
        async def limited(row,data):
            if data['transcripcion'][0]['start']<18*160:return EMPTY
            raise a.Failure('quota',row['provider']+' HTTP 429',429,1)
        with patch.dict(os.environ,{'AI_SELECTION_BLOCK_SECONDS':'180'}):
            with self.assertRaises(p.QuotaError):await self.run_selection(limited,segments)
            data=json.loads((self.folder/'ai-diagnostics.json').read_text())
            self.assertEqual((data['completed'],data['total']),(18,46))
            saved={f.name:f.read_bytes() for f in self.folder.glob('selection-*.json')}
            self.assertEqual(len(saved),18)
            self.calls.clear();self.progress.clear()
            async def recovered(row,data):return EMPTY
            with patch.dict(os.environ,{'AI_SELECTION_COOLDOWN_WAIT':'3'}):
                _,engine=await self.run_selection(recovered,segments)
        self.assertEqual((engine.completed,engine.total),(46,46))
        self.assertEqual(len(self.calls),28)
        self.assertTrue(all(c[2]['transcripcion'][0]['start']>=18*160 for c in self.calls))
        self.assertTrue(any('18/46' in msg and 'pausa temporal' in msg for _,msg in self.progress))
        self.assertTrue(any(e['status']=='resumed' for e in self.events()))
        self.assertEqual(json.loads((self.folder/'ai-diagnostics.json').read_text())['waiting'],[])
        for name,content in saved.items():self.assertEqual((self.folder/name).read_bytes(),content)

    async def test_auto_recovery_has_one_retry_and_a_separate_bounded_wait_budget(self):
        with patch.dict(os.environ,{'AI_FALLBACK_PROVIDERS':'','AI_SELECTION_COOLDOWN_WAIT':'3','AI_SELECTION_BLOCK_BUDGET':'1'}):
            async def limited(row,data):raise a.Failure('quota','HTTP 429',429,1)
            started=time.monotonic()
            with self.assertRaisesRegex(p.QuotaError,'gemini.*próximo intento'):
                await self.run_selection(limited,SEG[:1])
            self.assertEqual(len(self.calls),2)
            self.assertGreaterEqual(time.monotonic()-started,1)
            self.assertLess(time.monotonic()-started,2.8)

    async def test_long_retry_after_is_preserved_and_error_explains_when_to_retry(self):
        with patch.dict(os.environ,{'AI_FALLBACK_PROVIDERS':'','AI_SELECTION_COOLDOWN_WAIT':'1'}):
            async def limited(row,data):raise a.Failure('quota','HTTP 429: daily limit',429,3600)
            with self.assertRaisesRegex(p.QuotaError,'gemini.*en pausa.*daily limit'):
                await self.run_selection(limited,SEG[:1])
            before=json.loads((self.root/'ai-provider-health.json').read_text())
            a.prepare_retry()
            self.assertEqual(json.loads((self.root/'ai-provider-health.json').read_text()),before)
            with self.assertRaisesRegex(p.QuotaError,'próximo intento en'):
                await self.run_selection(limited,SEG[:1])
            self.assertEqual(len(self.calls),1)

    async def test_manual_retry_probes_legacy_config_block_once_without_erasing_history(self):
        with patch.dict(os.environ,{'AI_FALLBACK_PROVIDERS':''}):
            async def rejected(row,data):raise a.Failure('config','HTTP 401: gemini-test-secret',401)
            with self.assertRaises(p.QuotaError):await self.run_selection(rejected,SEG[:1])
            with self.assertRaisesRegex(p.QuotaError,'HTTP 401') as error:await self.run_selection(rejected,SEG[:1])
            self.assertNotIn('gemini-test-secret',str(error.exception));self.assertEqual(len(self.calls),1)
            a.prepare_retry()
            with self.assertRaises(p.QuotaError):await self.run_selection(rejected,SEG[:1])
            self.assertEqual(len(self.calls),2)
            self.assertTrue(a.health_snapshot()['providers'][0]['blocked'])
            self.assertEqual(a.health_snapshot()['providers'][0]['samples'],2)
            a.prepare_retry()
            async def recovered(row,data):return EMPTY
            await self.run_selection(recovered,SEG[:1])
            self.assertEqual(len(self.calls),3)
            self.assertFalse(a.health_snapshot()['providers'][0]['blocked'])

    async def test_parallel_waiters_recover_with_only_one_request_per_provider(self):
        active=0;maximum=0;count=0
        async def answer(row,data):
            nonlocal active,maximum,count
            active+=1;maximum=max(maximum,active);count+=1
            try:
                if count==1:raise a.Failure('quota','HTTP 429',429,1)
                await asyncio.sleep(.02)
                return EMPTY
            finally:active-=1
        with patch.dict(os.environ,{'AI_FALLBACK_PROVIDERS':'','AI_SELECTION_COOLDOWN_WAIT':'3'}):
            _,engine=await self.run_selection(answer,SEG[:2],settings={'workers':2})
        self.assertEqual(maximum,1);self.assertEqual(engine.completed,2);self.assertEqual(count,3)
        self.assertEqual(engine.inflight,0);self.assertEqual(engine.waiting,{})

    async def test_cancellation_cleans_visible_wait_without_resetting_rate_limit(self):
        with patch.dict(os.environ,{'AI_FALLBACK_PROVIDERS':'','AI_SELECTION_COOLDOWN_WAIT':'3'}):
            waiting=asyncio.Event()
            engine=a.Selection(self.folder,lambda n,m:waiting.set() if 'pausa temporal' in m else None,None)
            engine.record(engine.providers[0],.1,a.Failure('quota','HTTP 429',429,2))
            task=asyncio.create_task(engine.run(SEG[:1],'x'))
            await asyncio.wait_for(waiting.wait(),1)
            self.assertTrue(json.loads((self.folder/'ai-diagnostics.json').read_text())['waiting'])
            task.cancel()
            with self.assertRaises(asyncio.CancelledError):await task
            self.assertEqual(engine.waiting,{});self.assertEqual(engine.inflight,0)
            self.assertTrue(any(e['status']=='interrupted' for e in self.events()))
            self.assertGreater(engine.state(engine.providers[0])['retry_at'],time.time())

    async def test_request_error_does_not_permanently_disable_provider_for_other_blocks(self):
        async def answer(row,data):
            if row['provider']=='gemini' and data['transcripcion'][0]['start']==0:
                raise a.Failure('request','HTTP 400: invalid request',400)
            return EMPTY
        await self.run_selection(answer)
        self.assertEqual([x[0] for x in self.calls],['gemini','groq','gemini','gemini'])
        self.assertFalse(a.health_snapshot()['providers'][0]['blocked'])

    async def test_first_valid_hedge_cancels_slow_request_and_counts_actual_usage(self):
        cancelled=[]
        async def transport(client,row,payload,timeout,on_usage):
            if row['provider']=='gemini':
                try:await asyncio.sleep(20)
                except asyncio.CancelledError:cancelled.append('gemini');raise
            on_usage(row['provider'],p._usage_event(row['model'],{'prompt_tokens':20,'completion_tokens':5,'total_tokens':25},{}))
            return EMPTY
        started=time.monotonic()
        with patch('ai_selection.request',side_effect=transport):
            engine=a.Selection(self.folder,lambda *x:None,None,{'strategy':'fast'})
            await engine.run(SEG[:1],'x')
        self.assertLess(time.monotonic()-started,1)
        self.assertEqual(cancelled,['gemini'])
        self.assertEqual([e['status'] for e in self.events()],['cancelled','selected'])
        self.assertEqual(p.usage_snapshot()['providers']['groq']['total_tokens'],25)
        self.assertEqual(engine.inflight,0)

    async def test_bad_json_never_wins_and_empty_success_never_escalates(self):
        with patch.dict(os.environ,{'AI_SELECTION_STRONG_PROVIDER':'gemini','AI_SELECTION_STRONG_MODEL':'explicit-strong'}):
            async def answer(row,data):return 'not json' if row['provider']=='gemini' else EMPTY
            result,_=await self.run_selection(answer,SEG[:1])
            self.assertEqual(result,[]);self.assertEqual(len(self.calls),2)
            self.assertFalse(any(x[1]=='explicit-strong' for x in self.calls))
            self.assertEqual([e['status'] for e in self.events()],['invalid','selected'])

    async def test_explicit_strong_model_only_after_invalid_fast_models(self):
        with patch.dict(os.environ,{'AI_FALLBACK_PROVIDERS':'','AI_SELECTION_STRONG_PROVIDER':'gemini','AI_SELECTION_STRONG_MODEL':'explicit-strong'}):
            async def answer(row,data):return EMPTY if row['strong'] else '{"clips":[{"start":-1,"end":10000}]}'
            result,_=await self.run_selection(answer,SEG[:1])
            self.assertEqual(result,[]);self.assertEqual([x[1] for x in self.calls],['gemini-2.5-flash','explicit-strong'])

    async def test_one_attempt_times_out_without_retry_sleep(self):
        async def answer(row,data):
            if row['provider']=='gemini':await asyncio.sleep(20)
            return EMPTY
        start=time.monotonic()
        await self.run_selection(answer,SEG[:1],settings={'timeout':1})
        self.assertLess(time.monotonic()-start,1.8)
        self.assertEqual([x[0] for x in self.calls],['gemini','groq'])
        self.assertEqual(self.events()[0]['status'],'timeout')

    async def test_block_budget_cancels_all_requests(self):
        async def answer(row,data):await asyncio.sleep(20)
        with patch.dict(os.environ,{'AI_SELECTION_BLOCK_BUDGET':'1'}):
            start=time.monotonic()
            with self.assertRaisesRegex(p.QuotaError,'No quedan respaldos'):
                await self.run_selection(answer,SEG[:1],settings={'strategy':'fast'})
            self.assertLess(time.monotonic()-start,1.8)
            self.assertTrue(any(e['status']=='budget' for e in self.events()))
            self.assertFalse(any(e['status']=='running' for e in self.events()))

    async def test_parallel_blocks_have_max_two_global_requests_and_ordered_results(self):
        active=0;maximum=0
        async def answer(row,data):
            nonlocal active,maximum
            active+=1;maximum=max(maximum,active)
            try:
                await asyncio.sleep(.08 if data['transcripcion'][0]['start']==0 else .02)
                s=data['transcripcion'][0]
                return json.dumps({'clips':[{'start':s['start'],'end':s['end']}]})
            finally:active-=1
        result,_=await self.run_selection(answer,settings={'strategy':'fast','workers':2})
        self.assertEqual(maximum,2);self.assertEqual(active,0)
        self.assertEqual([h['start'] for h in result],[0,310,610])
        # In fast mode a busy runner may legitimately trigger an extra hedge.
        # Assert the global cap and ordered results, not an exact wake-up order.
        self.assertTrue(3<=len(self.calls)<=6)
        self.assertTrue(all(set(s)=={'start','end','text'} for c in self.calls for s in c[2]['transcripcion']))

    async def test_size_split_only_and_no_retries_for_bad_timestamps(self):
        async def answer(row,data):
            if len(data['transcripcion'])>1:raise a.Failure('size','Too large',413)
            return EMPTY
        await self.run_selection(answer,[{'start':0,'end':5,'text':'a'},{'start':5,'end':10,'text':'b'}])
        self.assertEqual([x[0] for x in self.calls],['gemini']*3)
        self.assertTrue(any(e['status']=='split' for e in self.events()))
        for bad in [None,[],{'clips':{}},{'clips':[{'start':False,'end':3}]},{'clips':[{'start':-1,'end':10000}]}]:
            with self.assertRaises(a.Failure):a.checked(bad,SEG[:1])

    async def test_adaptive_prefers_measured_reliable_provider_and_manual_preserves_order(self):
        engine=a.Selection(self.folder,lambda *x:None,None,{'order':'adaptive'})
        engine.record(engine.providers[0],8);engine.record(engine.providers[1],1)
        async def answer(row,data):return EMPTY
        await self.run_selection(answer,SEG[:1],settings={'order':'adaptive'})
        self.assertEqual(self.calls[0][0],'groq')
        self.calls.clear()
        await self.run_selection(answer,SEG[:1],criterion='nuevo',settings={'order':'configured'})
        self.assertEqual(self.calls[0][0],'gemini')

    async def test_no_fallback_without_configured_key_and_removed_mistral(self):
        with patch.dict(os.environ,{'AI_FALLBACK_PROVIDERS':'groq,mistral','GROQ_API_KEY':'','MISTRAL_API_KEY':'legacy'}):
            async def answer(row,data):raise a.Failure('quota','cuota')
            with self.assertRaises(p.QuotaError):await self.run_selection(answer,SEG[:1])
            self.assertEqual([x[0] for x in self.calls],['gemini'])
        with patch.dict(os.environ,{'GEMINI_API_KEY':''}):self.assertTrue(p.ai_ready())

    async def test_expired_cache_recomputed_and_invalid_cache_ignored(self):
        async def answer(row,data):return EMPTY
        _,engine=await self.run_selection(answer,SEG[:1]);other=self.root/'other';other.mkdir()
        for f in engine.cache.glob('*.json'):os.utime(f,(0,0))
        await self.run_selection(answer,SEG[:1],folder=other);self.assertEqual(len(self.calls),2)
        for f in self.folder.glob('selection-*.json'):f.write_text('{"clips":[{"start":-1,"end":10000}]}')
        for f in engine.cache.glob('*.json'):f.write_text('broken')
        await self.run_selection(answer,SEG[:1]);self.assertEqual(len(self.calls),3)

    async def test_http_payloads_text_only_usage_free_router_and_safe_errors(self):
        for row in a.candidates():
            with self.subTest(provider=row['provider']):
                def handler(req):
                    data=json.loads(req.content);self.assertNotIn('video',json.dumps(data))
                    if row['provider']=='gemini':
                        self.assertEqual(req.headers['x-goog-api-key'],ENV['GEMINI_API_KEY'])
                        self.assertNotIn(ENV['GEMINI_API_KEY'],str(req.url))
                        self.assertEqual(data['contents'][0]['parts'],[{'text':'transcripción con tiempos'}])
                        return httpx.Response(200,json={'candidates':[{'finishReason':'STOP','content':{'parts':[{'text':EMPTY}]}}],'usageMetadata':{'totalTokenCount':12}})
                    if row['provider']=='openrouter':self.assertEqual(data['provider']['max_price'],{'prompt':0,'completion':0})
                    self.assertEqual(data['messages'][-1]['content'],'transcripción con tiempos')
                    return httpx.Response(200,json={'choices':[{'finish_reason':'stop','message':{'content':EMPTY}}],'usage':{'total_tokens':12}})
                events=[]
                async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
                    self.assertEqual(await a.request(client,row,'transcripción con tiempos',1,lambda pr,e:events.append(e)),EMPTY)
                self.assertEqual(events[0]['total_tokens'],12)
        row=a.candidates()[0]
        for code,kind in [(400,'request'),(422,'request'),(408,'transient'),(401,'config'),(403,'config'),(404,'config'),(429,'quota'),(413,'size'),(503,'transient')]:
            async with httpx.AsyncClient(transport=httpx.MockTransport(lambda req:httpx.Response(code,json={'error':{'message':ENV['GEMINI_API_KEY']}},headers={'Retry-After':'180'}))) as client:
                with self.assertRaises(a.Failure) as error:await a.request(client,row,'text',1,lambda *x:None)
                self.assertEqual(error.exception.kind,kind);self.assertEqual(error.exception.retry_after,180)
                self.assertNotIn(ENV['GEMINI_API_KEY'],str(error.exception))
        for malformed in [[],{'candidates':'wrong'},{'candidates':[{'finishReason':'MAX_TOKENS'}]}]:
            async with httpx.AsyncClient(transport=httpx.MockTransport(lambda req:httpx.Response(200,json=malformed))) as client:
                with self.assertRaises(a.Failure):await a.request(client,row,'text',1,lambda *x:None)

    async def test_timeout_closes_http_response_stream(self):
        closed=[]
        class SlowBody(httpx.AsyncByteStream):
            async def __aiter__(self):
                await asyncio.sleep(20)
                yield b'{}'
            async def aclose(self):closed.append(True)
        async with httpx.AsyncClient(transport=httpx.MockTransport(lambda req:httpx.Response(200,stream=SlowBody()))) as client:
            with self.assertRaises(a.Failure) as error:
                await a.request(client,a.candidates()[0],'text',.03,lambda *x:None)
            self.assertEqual(error.exception.kind,'timeout')
        self.assertTrue(closed)

class SelectionApiTests(unittest.TestCase):
    def test_options_and_sync_pipeline_entry(self):
        for v in [[],{'timeout':0},{'timeout':True},{'timeout':float('nan')},{'workers':1.5},{'strategy':'unknown'}]:
            with self.assertRaises(ValueError):a.options(v)
        with patch.dict(os.environ,{'AI_SELECTION_WORKERS':'1.5'}):
            with self.assertRaises(ValueError):a.options()
        with patch.dict(os.environ,ENV,clear=True),patch('ai_selection.request',new=AsyncMock(return_value=EMPTY)) as req:
            self.assertEqual(p.semantic_hits(SEG[:1],'x',lambda *x:None),[])
            self.assertEqual(req.await_count,1)
        with patch.dict(os.environ,{**ENV,'OPENROUTER_SELECTION_MODEL':'vendor/paid'},clear=True):
            with self.assertRaisesRegex(p.ProcessingError,'pago'):p.validate_provider('openrouter',a.candidates()[-1]['model'])

    def test_cli_checks_configuration_without_spending_and_calls_only_with_test(self):
        import io
        from contextlib import redirect_stdout
        import check_providers
        with patch.dict(os.environ,ENV,clear=True),patch('check_providers.request',new=AsyncMock(return_value=EMPTY)) as request,redirect_stdout(io.StringIO()):
            self.assertEqual(asyncio.run(check_providers.check()),0);request.assert_not_awaited()
            self.assertEqual(asyncio.run(check_providers.check(test=True)),0)
            self.assertEqual(request.await_count,4)
            self.assertTrue(all(call.args[3]==10 for call in request.call_args_list))

    def test_diagnostics_auth_options_and_cache_delete_through_http(self):
        with tempfile.TemporaryDirectory() as temp,patch.dict(os.environ,{**ENV,'DATA_DIR':temp,'APP_TOKEN':'ai-http-test-token-at-least-24'},clear=True):
            spec=importlib.util.spec_from_file_location('ai_app',Path(__file__).with_name('app.py'));app=importlib.util.module_from_spec(spec);spec.loader.exec_module(app)
            server=ThreadingHTTPServer(('127.0.0.1',0),app.Handler);thread=threading.Thread(target=server.serve_forever,daemon=True);thread.start()
            base='http://127.0.0.1:'+str(server.server_port)
            def req(path,method='GET',data=None,auth=True):
                headers={'Content-Type':'application/json'}
                if auth:headers['Authorization']='Bearer '+app.TOKEN
                with urlopen(Request(base+path,data=None if data is None else json.dumps(data).encode(),headers=headers,method=method),timeout=3) as r:return json.load(r)
            try:
                for path in ['/ai/status','/jobs/'+'a'*32]:
                    with self.assertRaises(HTTPError) as err:req(path,auth=False)
                    self.assertEqual(err.exception.code,401)
                status=req('/ai/status');self.assertEqual(status['options']['timeout'],10);self.assertNotIn('test-secret',json.dumps(status))
                config={'mode':'semantic','criterion':'historia','minimum':20,'maximum':90,'context':5,'language':'es','ai_options':{'timeout':8,'strategy':'economy','workers':1}}
                job=req('/jobs','POST',config);self.assertEqual(job['config']['ai_options']['timeout'],8)
                folder=app.ROOT/job['id'];a.write(folder/'ai-diagnostics.json',{'events':[{'provider':'gemini','status':'timeout','seconds':8}]})
                self.assertEqual(req('/jobs/'+job['id'])['ai_diagnostics']['events'][0]['seconds'],8)
                # A real retry request uses saved transcripts and cached block 1.
                (folder/'source.video').write_bytes(b'existing uploaded source')
                a.write(folder/'transcript.json',SEG)
                engine=a.Selection(folder,lambda *x:None,None)
                payload=json.dumps({'criterio':'historia','transcripcion':[{**SEG[0],'start':0.0}]},ensure_ascii=False)
                engine.save_cache(engine.providers[0],payload,[])
                saved={f.name:f.read_bytes() for f in folder.glob('selection-*.json')}
                engine.record(engine.providers[0],.1,a.Failure('config','HTTP 401',401))
                engine.record(engine.providers[1],.1,a.Failure('quota','HTTP 429',429,180))
                quota_until=engine.state(engine.providers[1])['retry_at']
                app.save(folder,status='failed',stage='select')
                with patch('pipeline.probe',return_value=700),patch('pipeline.load_whisper_model',side_effect=AssertionError('Must reuse transcript')),patch('ai_selection.request',new=AsyncMock(return_value=EMPTY)) as transport:
                    with self.assertRaises(HTTPError) as error:req('/jobs/'+job['id']+'/retry','POST',auth=False)
                    self.assertEqual(error.exception.code,401)
                    req('/jobs/'+job['id']+'/retry','POST')
                    for _ in range(100):
                        finished=req('/jobs/'+job['id'])
                        if finished['status'] in ('complete','failed'):break
                        time.sleep(.02)
                    self.assertEqual(finished['status'],'complete',finished)
                    self.assertEqual(transport.await_count,2)
                    self.assertTrue(all(json.loads(c.args[2])['transcripcion'][0]['start']>0 for c in transport.call_args_list))
                self.assertEqual(json.loads((app.ROOT/'ai-provider-health.json').read_text())[a.identity(engine.providers[1])]['retry_at'],quota_until)
                for name,content in saved.items():self.assertEqual((folder/name).read_bytes(),content)
                self.assertEqual(json.loads((folder/'transcript.json').read_text()),SEG)
                cache=app.ROOT/'analysis-cache'/'selection'/('a'*64+'.json');a.write(cache,{'clips':[]});a.write(folder/'ai-cache-keys.json',[cache.name,'../escape.json'])
                req('/jobs/'+job['id'],'DELETE');self.assertFalse(cache.exists())
                config['ai_options']['timeout']=0
                with self.assertRaises(HTTPError) as err:req('/jobs','POST',config)
                self.assertEqual(err.exception.code,400)
            finally:
                server.shutdown();server.server_close();thread.join();app.POOL.shutdown();app.PREVIEW_POOL.shutdown()
