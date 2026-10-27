"""Context selection: fixtures validate boundaries, not real model editorial quality."""
import json, os, tempfile, unittest
from pathlib import Path
from unittest.mock import Mock, patch
import pipeline

SEGMENTS=[{'start':0,'end':8,'text':'Otra conversación.'},
          {'start':10,'end':20,'text':'Ayer perdí las llaves del carro.'},
          {'start':20,'end':30,'text':'Busqué por toda la casa.'},
          {'start':30,'end':40,'text':'Al final estaban en mi bolsillo.'},
          {'start':45,'end':50,'text':'Ahora hablemos de fútbol.'}]
POLICY={'start':0,'end':50,'minimum':10,'maximum':40,'context':0}
ENV={'AI_PROVIDER':'gemini','GEMINI_API_KEY':'test','AI_FALLBACK_PROVIDER':'','GEMINI_REQUEST_INTERVAL':'0','GROQ_REQUEST_INTERVAL':'0'}

def approved(candidate=0,first=1,last=3,segments=SEGMENTS):
    return {'candidate_id':candidate,'complete':True,'first_segment':first,'last_segment':last,
            'setup_quote':segments[first]['text'],'payoff_quote':segments[last]['text'],
            'title':'Las llaves','reason':'Historia con desenlace.'}

class ContextTests(unittest.TestCase):
    def review(self,hits=None,reply=None,policy=None,segments=None):
        calls=[]
        def ask(payload,*args):
            calls.append(payload)
            return {'clips':reply or [approved()]}
        clips=pipeline.review_context(hits or [{'start':22,'end':27}],segments or SEGMENTS,'anécdotas',
                                     policy or POLICY,ask,None,lambda *a:None)
        return clips,calls

    def test_expands_candidate_to_setup_and_payoff_without_splitting(self):
        clips,_=self.review()
        self.assertEqual([(c['start'],c['end']) for c in clips],[(10,40)])
        self.assertEqual(clips[0]['context_review']['payoff'],SEGMENTS[3]['text'])

    def test_long_story_is_rejected_not_split(self):
        clips,_=self.review(policy={**POLICY,'maximum':20})
        self.assertEqual(clips,[])

    def test_short_story_not_padded_with_unrelated_speech(self):
        clips,_=self.review(policy={**POLICY,'minimum':35})
        self.assertEqual(clips,[])

    def test_range_is_a_hard_limit(self):
        for start,end in [(15,50),(0,35)]:
            clips,_=self.review(policy={**POLICY,'start':start,'end':end})
            self.assertEqual(clips,[])

    def test_missing_context_and_wrong_moment_are_rejected(self):
        clips,_=self.review(reply=[{'candidate_id':0,'complete':False,'reason':'Falta la respuesta.'}])
        self.assertEqual(clips,[])
        clips,_=self.review(reply=[approved(first=4,last=4)],policy={**POLICY,'minimum':5})
        self.assertEqual(clips,[])

    def test_fabricated_quotes_and_indices_are_not_accepted(self):
        for item in [{**approved(),'payoff_quote':'Una frase inventada'},
                     {**approved(),'last_segment':999},
                     {**approved(),'first_segment':True},
                     {**approved(),'complete':'true'},
                     {**approved(),'candidate_id':7}]:
            with self.subTest(item=item),self.assertRaises(pipeline.ProcessingError):
                self.review(reply=[item])

    def test_margin_stops_before_adjacent_speech_and_duration_limit(self):
        clips,_=self.review(policy={**POLICY,'context':30,'maximum':32})
        self.assertEqual((clips[0]['start'],clips[0]['end']),(9,41))
        self.assertEqual(clips[0]['end']-clips[0]['start'],32)

    def test_overlapping_candidates_preserve_a_single_whole_story(self):
        def ask(payload,*args):
            return {'clips':[approved(candidate=payload['candidatos'][0]['candidate_id'])]}
        with tempfile.TemporaryDirectory() as d:
            clips=pipeline.review_context([{'start':22,'end':27},{'start':23,'end':29}],SEGMENTS,'anécdotas',POLICY,ask,Path(d),lambda *a:None)
            self.assertEqual(len(clips),1)
            report=json.loads((Path(d)/'context-review.json').read_text())
            self.assertEqual(report['candidates'],2)
            self.assertEqual(sum(not c['accepted'] for c in report['decisions']),1)

    @patch.dict(os.environ,ENV)
    def test_review_crosses_detection_window_edge_and_caches_both_passes(self):
        segments=[{'start':250,'end':270,'text':'Primero ocurrió esto.'},
                  {'start':280,'end':300,'text':'Después busqué una solución.'},
                  {'start':560,'end':580,'text':'Finalmente lo resolví así.'}]
        policy={**POLICY,'start':240,'end':600,'maximum':300}
        payloads=[]
        def respond(payload,*args):
            p=json.loads(payload);payloads.append(p)
            if p['tarea']=='detectar':
                return json.dumps({'clips':[{'start':280,'end':300}] if p['transcripcion'][0]['start']==250 else []})
            return json.dumps({'clips':[approved(first=0,last=2,segments=segments)]})
        with tempfile.TemporaryDirectory() as d,patch('pipeline.gemini_response',side_effect=respond) as call:
            # Full story is 330 seconds: reject instead of splitting to fit 300.
            first=pipeline.semantic_hits(segments,'historia',lambda *a:None,Path(d),clip_policy=policy)
            self.assertEqual(first,[])
            review=next(p for p in payloads if p['tarea']=='revisar_contexto')
            self.assertEqual(review['transcripcion'][-1]['end'],580)
            count=call.call_count
            self.assertEqual(pipeline.semantic_hits(segments,'historia',lambda *a:None,Path(d),clip_policy=policy),first)
            self.assertEqual(call.call_count,count)

    @patch.dict(os.environ,ENV)
    def test_complete_story_across_detection_boundary_is_accepted(self):
        segments=[{'start':0,'end':10,'text':'Introducción sin relación.'},
                  {'start':250,'end':270,'text':'Todo empezó con las llaves.'},
                  {'start':280,'end':300,'text':'Busqué en la casa.'},
                  {'start':380,'end':400,'text':'Las encontré en mi bolsillo.'}]
        payloads=[]
        def respond(payload,*args):
            p=json.loads(payload);payloads.append(p)
            if p['tarea']=='detectar':
                return json.dumps({'clips':[{'start':280,'end':300}] if p['transcripcion'][0]['start']==0 else []})
            return json.dumps({'clips':[approved(first=1,last=3,segments=segments)]})
        with patch('pipeline.gemini_response',side_effect=respond):
            clips=pipeline.semantic_hits(segments,'historia',lambda *a:None,
                clip_policy={**POLICY,'end':410,'maximum':150})
        self.assertEqual([(c['start'],c['end']) for c in clips],[(250,400)])
        self.assertLess(payloads[0]['transcripcion'][-1]['end'],380)

    @patch.dict(os.environ,ENV)
    def test_invalid_review_not_cached_and_retry_only_repeats_review(self):
        candidate=json.dumps({'clips':[{'start':22,'end':27}]})
        valid=json.dumps({'clips':[approved()]})
        with tempfile.TemporaryDirectory() as d,patch('pipeline.gemini_response',side_effect=[candidate,'{"clips":[]}','{"clips":[]}',valid]) as call:
            with self.assertRaises(pipeline.ProcessingError):
                pipeline.semantic_hits(SEGMENTS,'historia',lambda *a:None,Path(d),clip_policy=POLICY)
            self.assertEqual(len(list(Path(d).glob('selection-*.json'))),1)
            clips=pipeline.semantic_hits(SEGMENTS,'historia',lambda *a:None,Path(d),clip_policy=POLICY)
            self.assertEqual(len(clips),1);self.assertEqual(call.call_count,4)
            pipeline.semantic_hits(SEGMENTS,'historia',lambda *a:None,Path(d),clip_policy=POLICY)
            self.assertEqual(call.call_count,4)

    @patch.dict(os.environ,{**ENV,'AI_FALLBACK_PROVIDER':'groq','GROQ_API_KEY':'test'})
    def test_review_uses_fallback_and_reports_usage(self):
        event={'model':'test','prompt_tokens':5,'completion_tokens':5,'total_tokens':10}
        def primary(payload,progress,on_usage):
            if json.loads(payload)['tarea']=='revisar_contexto':raise pipeline.QuotaError('cuota')
            on_usage(event)
            return json.dumps({'clips':[{'start':22,'end':27}]})
        def fallback(payload,progress,on_usage):
            on_usage(event)
            return json.dumps({'clips':[approved()]})
        with tempfile.TemporaryDirectory() as d,patch('pipeline.gemini_response',side_effect=primary),patch('pipeline.groq_response',side_effect=fallback) as groq:
            updates=[]
            clips=pipeline.semantic_hits(SEGMENTS,'historia',lambda *a:None,Path(d),updates.append,clip_policy=POLICY)
            self.assertEqual(len(clips),1);self.assertEqual(groq.call_count,1)
            self.assertEqual(updates[-1]['providers']['gemini']['total_tokens'],10)
            self.assertEqual(updates[-1]['providers']['groq']['total_tokens'],10)

    def test_pipeline_exports_reviewed_bounds_and_reports_rejections(self):
        config={'mode':'semantic','criterion':'historia','minimum':10,'maximum':40,'context':0}
        with tempfile.TemporaryDirectory() as d:
            folder=Path(d);(folder/'transcript.json').write_text(json.dumps(SEGMENTS))
            def selection(*args,**kwargs):
                self.assertEqual(kwargs['clip_policy'],POLICY)
                (folder/'context-review.json').write_text(json.dumps({'candidates':2,'decisions':[{'accepted':True},{'accepted':False,'reason':'Sin cierre'}]}))
                return [{'start':10,'end':40,'title':'Historia','reason':'Completa','context_review':{'setup':'Ayer','payoff':'bolsillo'}}]
            def export(source,target,start,end):target.write_bytes(b'mp4')
            with patch('pipeline.probe',return_value=50),patch('pipeline.semantic_hits',side_effect=selection),patch('pipeline.export_clip',side_effect=export) as encoder,patch('pipeline.range_intervals',side_effect=AssertionError('must not split')):
                updates=[];pipeline.process(folder,config,lambda **kw:updates.append(kw))
                self.assertEqual(encoder.call_args.args[2:],(10,40))
                self.assertEqual(updates[-1]['clips'][0]['context_review']['payoff'],'bolsillo')
                review=next(x['selection_review'] for x in updates if 'selection_review' in x)
                self.assertEqual(review,{'candidates':2,'accepted':1,'discarded':1,'reasons':['Sin cierre']})

if __name__=='__main__':unittest.main()

