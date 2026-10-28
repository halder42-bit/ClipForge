import tempfile, unittest, sys, json, subprocess
from pathlib import Path
from pipeline import intervals, keyword_hits, export_clip, probe

class PipelineTests(unittest.TestCase):
    def test_cross_segment_phrase_and_accents(self):
        s=[{'start':0,'end':3,'text':'Esto NO lo puedo'},{'start':3,'end':7,'text':'creer en Colombia'},{'start':7,'end':8,'text':'café'}]
        hits=keyword_hits(s,'no lo puedo creer, CAFE')
        self.assertEqual(hits[0]['start'],0)
        self.assertTrue(any(h['end']==8 for h in hits))
        self.assertEqual(keyword_hits(s,'col'),[])
    def test_merge_clip_bounds_and_maximum(self):
        hits=[{'start':2,'end':10},{'start':8,'end':60},{'start':90,'end':105},{'start':float('nan'),'end':109}]
        clips=intervals(hits,100,20,30,5)
        self.assertGreater(len(clips),1)
        for c in clips:
            self.assertTrue(0<=c['start']<c['end']<=100)
            self.assertLessEqual(c['end']-c['start'],30.001)
        self.assertTrue(all(a['end']<=b['start'] for a,b in zip(clips,clips[1:])))
    def test_real_mp4_export(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d); source=p/'source.mp4'; target=p/'clip.mp4'
            subprocess.run(['ffmpeg','-v','error','-f','lavfi','-i','testsrc=size=160x90:rate=24','-f','lavfi','-i','sine=frequency=440','-t','5','-c:v','libx264','-pix_fmt','yuv420p','-c:a','aac',str(source)],check=True)
            self.assertAlmostEqual(probe(source),5,delta=.1)
            export_clip(source,target,1,3)
            self.assertAlmostEqual(probe(target),2,delta=.15)
            data=json.loads(subprocess.check_output(['ffprobe','-v','error','-show_streams','-of','json',str(target)]))
            self.assertEqual(data['streams'][0]['codec_name'],'h264')
            self.assertTrue(any(s['codec_name']=='aac' for s in data['streams']))


    def test_z_export_pads_delayed_video_start(self):
        # Regression: a capture can have audio at t=0 while its video stream starts
        # several seconds later. Pad the missing leading frames, preserving event
        # timing (asserted independently in test_sync.py), rather than shifting video.
        with tempfile.TemporaryDirectory() as d:
            p = Path(d); source = p/'delayed-video.ts'; target = p/'clip.mp4'
            subprocess.run([
                'ffmpeg','-v','error','-y',
                '-f','lavfi','-i','sine=frequency=440:sample_rate=48000',
                '-itsoffset','2','-f','lavfi','-i','testsrc=size=160x90:rate=24',
                '-t','5','-map','1:v:0','-map','0:a:0',
                '-c:v','libx264','-pix_fmt','yuv420p','-c:a','aac','-f','mpegts',str(source)
            ], check=True)
            source_info = json.loads(subprocess.check_output([
                'ffprobe','-v','error','-show_streams','-of','json',str(source)
            ]))
            source_video = next(s for s in source_info['streams'] if s['codec_type']=='video')
            source_audio = next(s for s in source_info['streams'] if s['codec_type']=='audio')
            self.assertGreater(float(source_video['start_time']) - float(source_audio['start_time']), 1.5)
            export_clip(source, target, 0, 4)
            output_info = json.loads(subprocess.check_output([
                'ffprobe','-v','error','-show_streams','-of','json',str(target)
            ]))
            video = next(s for s in output_info['streams'] if s['codec_type']=='video')
            audio = next(s for s in output_info['streams'] if s['codec_type']=='audio')
            self.assertLessEqual(float(video['start_time']), 0.1)
            self.assertLessEqual(float(audio['start_time']), 0.1)

if __name__=='__main__':unittest.main()

