"""Reproduce provider size/JSON failures without calling paid APIs."""
import hashlib,json,os,tempfile,unittest
from pathlib import Path
from unittest.mock import patch
import pipeline
ENV={'AI_PROVIDER':'groq','GROQ_API_KEY':'test','GROQ_REQUEST_INTERVAL':'0','GEMINI_REQUEST_INTERVAL':'0'}
SEGMENTS=[{'start':i*10,'end':i*10+8,'text':f'Intervención completa número {i}.'} for i in range(20)]
POLICY={'start':0,'end':200,'minimum':10,'maximum':100,'context':0}

@patch.dict(os.environ,ENV)
class RequestSizeTests(unittest.TestCase):
    def test_fenced_json_is_accepted_but_truncated_json_is_not(self):
        self.assertEqual(pipeline.parse_ai_json('```json\n{"clips":[]}\n```'),{'clips':[]})
        for raw in ['{"clips":[', 'text {"clips":[]}', '{"clips":[null]}','{"clips":[]} trailing']:
            with self.subTest(raw=raw),self.assertRaises(pipeline.InvalidAIResponse):pipeline.parse_ai_json(raw)

    def test_each_phase_has_just_its_own_schema(self):
        detection=pipeline.request_instructions('{"tarea":"detectar"}')
        review=pipeline.request_instructions('{"tarea":"revisar_contexto"}')
        self.assertNotIn('first_segment',detection)
        self.assertNotIn('"start":0.0',review)
        self.assertIn('candidate_id',review)

    def test_detection_413_splits_preserves_all_segments_and_caches_results(self):
        successful=[];attempted=[]
        def reply(raw,*args):
            payload=json.loads(raw);group=payload['transcripcion'];attempted.append(len(group))
            if len(group)>3:raise pipeline.RequestSizeError('413')
            successful.extend(s['start'] for s in group)
            return json.dumps({'clips':[{'start':s['start'],'end':s['end']} for s in group]})
        with tempfile.TemporaryDirectory() as d,patch('pipeline.groq_response',side_effect=reply) as provider:
            clips=pipeline.semantic_hits(SEGMENTS,'historias',lambda *a:None,Path(d))
            self.assertEqual({c['start'] for c in clips},{s['start'] for s in SEGMENTS})
            self.assertEqual(set(successful),{s['start'] for s in SEGMENTS})
            count=provider.call_count
            self.assertEqual(pipeline.semantic_hits(SEGMENTS,'historias',lambda *a:None,Path(d)),clips)
            self.assertEqual(provider.call_count,count)
            self.assertGreater(attempted[0],max(x for x in attempted if x<=3))

    def test_gemini_fallback_to_groq_adapts_the_pending_block(self):
        def reply(raw,*args):
            group=json.loads(raw)['transcripcion']
            if len(group)>3:raise pipeline.RequestSizeError('413')
            return '{"clips":[]}'
        with patch.dict(os.environ,{'AI_PROVIDER':'gemini','GEMINI_API_KEY':'test','AI_FALLBACK_PROVIDER':'groq'}),patch('pipeline.gemini_response',side_effect=pipeline.QuotaError('quota')) as primary,patch('pipeline.groq_response',side_effect=reply) as fallback:
            self.assertEqual(pipeline.semantic_hits(SEGMENTS,'historias',lambda *a:None),[])
            self.assertEqual(primary.call_count,1);self.assertGreater(fallback.call_count,1)

    def test_invalid_json_is_retried_once_and_recovers(self):
        with patch('pipeline.groq_response',side_effect=['invalid','```json\n{"clips":[]}\n```']) as provider:
            self.assertEqual(pipeline.semantic_hits(SEGMENTS,'historias',lambda *a:None),[])
            self.assertEqual(provider.call_count,2)

    def test_irreducible_invalid_or_oversized_detection_fails_bounded(self):
        for result,count in [('not JSON',2),(pipeline.RequestSizeError('413'),1)]:
            with self.subTest(result=result),tempfile.TemporaryDirectory() as d,patch('pipeline.groq_response',side_effect=result if isinstance(result,Exception) else None,return_value=result) as provider:
                with self.assertRaisesRegex(pipeline.ProcessingError,'bloque mínimo'):
                    pipeline.semantic_hits(SEGMENTS[:1],'historias',lambda *a:None,Path(d))
                self.assertEqual(provider.call_count,count)
                self.assertEqual(list(Path(d).glob('selection-*.json')),[])

    def review_run(self,edge=False,always_too_large=False):
        review_groups=[]
        def reply(raw,*args):
            p=json.loads(raw)
            if p.get('tarea')=='detectar':return '{"clips":[{"start":85,"end":95}]}'
            group=p['transcripcion'];review_groups.append(group)
            if len(group)>6 or always_too_large:raise pipeline.RequestSizeError('413')
            first=group[0]['segment_id'] if edge else 8
            return json.dumps({'clips':[{'candidate_id':0,'complete':True,'first_segment':first,'last_segment':9,
                'setup_quote':SEGMENTS[first]['text'],'payoff_quote':SEGMENTS[9]['text'],'title':'Historia','reason':'Idea completa'}]})
        with patch('pipeline.groq_response',side_effect=reply):
            clips=pipeline.semantic_hits(SEGMENTS,'historias',lambda *a:None,clip_policy=POLICY)
        return clips,review_groups

    def test_review_shrinks_margins_but_keeps_candidate_neighbors_and_ids(self):
        clips,groups=self.review_run()
        self.assertEqual([(c['start'],c['end']) for c in clips],[(80,98)])
        self.assertTrue(clips[0]['context_review']['limited'])
        for group in groups:
            self.assertTrue({7,8,9,10}.issubset({s['segment_id'] for s in group}))
        self.assertTrue(all(len(a)>len(b) for a,b in zip(groups,groups[1:])))

    def test_review_cannot_approve_a_story_touching_a_truncated_edge(self):
        clips,_=self.review_run(edge=True)
        self.assertEqual(clips,[])

    def test_irreducible_review_is_explicitly_discarded_without_cutting_candidate(self):
        clips,groups=self.review_run(always_too_large=True)
        self.assertEqual(clips,[])
        self.assertLessEqual(len(groups),7)

    def test_050_valid_selection_cache_survives_upgrade(self):
        group=SEGMENTS[:1]
        payload=json.dumps({'criterio':'historia','transcripcion':group},ensure_ascii=False)
        model=os.environ.get('GROQ_MODEL','openai/gpt-oss-120b')
        digest=hashlib.sha256(('groq'+model+pipeline.INSTRUCTIONS+payload).encode()).hexdigest()
        with tempfile.TemporaryDirectory() as d,patch('pipeline.groq_response') as provider:
            (Path(d)/('selection-'+digest+'.json')).write_text('{"clips":[{"start":0,"end":8}]}')
            self.assertEqual(len(pipeline.semantic_hits(group,'historia',lambda *a:None,Path(d))),1)
            provider.assert_not_called()

if __name__=='__main__':unittest.main()
