import json, sys, tempfile, unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import Mock, patch
import pipeline


class RangeTests(unittest.TestCase):
    def test_validation_and_full_video_default(self):
        self.assertEqual(pipeline.processing_range({},7200),(0,7200))
        self.assertEqual(pipeline.processing_range({'range_start':5400,'range_end':7200},7200),(5400,7200))
        for start,end in [(-1,10),(10,9),(10,10),(float('nan'),20),(0,float('inf')),(0,43201),(0,7201)]:
            with self.subTest(start=start,end=end),self.assertRaises(ValueError):
                pipeline.processing_range({'range_start':start,'range_end':end},7200)

    def test_context_and_minimum_cannot_cross_selected_range(self):
        clips=pipeline.range_intervals([{'start':5400,'end':5402},{'start':7198,'end':7200}],5400,7200,60,90,30)
        self.assertEqual(clips[0]['start'],5400)
        self.assertEqual(clips[-1]['end'],7200)
        self.assertTrue(all(5400<=c['start']<c['end']<=7200 for c in clips))
        short=pipeline.range_intervals([{'start':101,'end':103}],100,104,60,90,30)
        self.assertEqual((short[0]['start'],short[0]['end']),(100,104))

    def test_only_selected_audio_reaches_whisper_and_ai_and_retry_reuses_cache(self):
        model=Mock()
        model.transcribe.return_value=([SimpleNamespace(start=0,end=10,text='Un consejo')],None)
        factory=Mock(return_value=model)
        config={'mode':'semantic','criterion':'consejos','minimum':20,'maximum':90,'context':5,
                'range_start':5400,'range_end':7200,'language':'es'}
        with tempfile.TemporaryDirectory() as d:
            folder=Path(d)
            # A full-video cache must not leak unselected content into the AI request.
            (folder/'transcript.json').write_text(json.dumps([{'start':0,'end':20,'text':'No analizar'}]))
            def export(source,target,start,end):target.write_bytes(b'test clip')
            with patch.dict(sys.modules,{'faster_whisper':SimpleNamespace(WhisperModel=factory)}),patch('pipeline.probe',return_value=7200),patch('pipeline.run') as run,patch('pipeline.export_clip',side_effect=export) as exporter,patch('pipeline.semantic_hits',return_value=[{'start':5400,'end':5410}]) as ai:
                updates=[]
                pipeline.process(folder,config,lambda **kw:updates.append(kw))
                audio_calls=run.call_args_list
                self.assertEqual(len(audio_calls),6)
                for index,call in enumerate(audio_calls):
                    args=call.args[0]
                    self.assertEqual(float(args[args.index('-ss')+1]),5400+index*300)
                    self.assertEqual(float(args[args.index('-t')+1]),300)
                selected=ai.call_args.args[0]
                self.assertEqual(len(selected),6)
                self.assertTrue(all(5400<=s['start']<s['end']<=7200 for s in selected))
                self.assertEqual(exporter.call_args.args[2],5400)
                self.assertTrue(all(0<=u['progress']<=100 for u in updates if 'progress' in u))
                pipeline.process(folder,config,lambda **kw:None)
                self.assertEqual(model.transcribe.call_count,6)
                self.assertEqual(factory.call_count,1)
                # A different range gets its own checkpoints and final partial block.
                config.update(range_start=7100,range_end=7150)
                pipeline.process(folder,config,lambda **kw:None)
                args=run.call_args.args[0]
                self.assertEqual(float(args[args.index('-ss')+1]),7100)
                self.assertEqual(float(args[args.index('-t')+1]),50)
                self.assertEqual(model.transcribe.call_count,7)

    def test_real_duration_rejected_before_transcription(self):
        with tempfile.TemporaryDirectory() as d,patch('pipeline.probe',return_value=20),patch('pipeline.run') as run:
            with self.assertRaisesRegex(ValueError,'duración real'):
                pipeline.process(Path(d),{'range_start':10,'range_end':30},lambda **kw:None)
            run.assert_not_called()
