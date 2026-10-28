import array
import json
import subprocess
import tempfile
import unittest
from pathlib import Path

from pipeline import export_clip


def ffmpeg(*args):
    return subprocess.check_output(['ffmpeg', '-nostdin', '-v', 'error', '-y', *map(str, args)])


class SynchronizationTests(unittest.TestCase):
    def check_markers(self, video_delay, audio_delay, cut):
        # The source flashes white and begins a tone at the same presentation
        # time (3 seconds), despite different track start timestamps.
        with tempfile.TemporaryDirectory() as directory:
            source = Path(directory) / 'source.ts'
            target = Path(directory) / 'clip.mp4'
            ffmpeg('-itsoffset', video_delay, '-f', 'lavfi', '-i',
                   f"color=black:s=160x90:r=25:d=6,drawbox=color=white:t=fill:enable='gte(t,{3-video_delay})'",
                   '-itsoffset', audio_delay, '-f', 'lavfi', '-i',
                   f"aevalsrc=0.5*sin(2*PI*440*t)*gte(t\\,{3-audio_delay}):s=48000:d=6",
                   '-map', '0:v', '-map', '1:a', '-c:v', 'libx264',
                   '-threads', '2', '-g', '25', '-pix_fmt', 'yuv420p',
                   '-fps_mode', 'passthrough', '-c:a', 'aac', '-t', '6', source)
            export_clip(source, target, cut, 5)
            info = json.loads(subprocess.check_output([
                'ffprobe', '-v', 'error', '-show_streams', '-of', 'json', str(target)]))
            video = next(s for s in info['streams'] if s['codec_type'] == 'video')
            audio = next(s for s in info['streams'] if s['codec_type'] == 'audio')
            pixels = ffmpeg('-i', target, '-map', '0:v', '-vf', 'scale=1:1',
                            '-pix_fmt', 'gray', '-fps_mode', 'passthrough', '-f', 'rawvideo', '-')
            frame = next(i for i, value in enumerate(pixels) if value > 180)
            rate_num, rate_den = map(int, video['avg_frame_rate'].split('/'))
            flash_time = float(video['start_time']) + frame * rate_den / rate_num
            samples = array.array('h', ffmpeg('-i', target, '-map', '0:a',
                                            '-ac', '1', '-ar', '48000', '-f', 's16le', '-'))
            tone_sample = next(i for i, value in enumerate(samples) if abs(value) > 4000)
            tone_time = float(audio['start_time']) + tone_sample / 48000
            self.assertAlmostEqual(flash_time, tone_time, delta=0.10)
            self.assertAlmostEqual(flash_time, 3-cut, delta=0.12)

    def test_delayed_video_preserves_sync(self):
        self.check_markers(2, 0, 0)

    def test_delayed_audio_preserves_sync(self):
        self.check_markers(0, 2, 0)

    def test_nonzero_cut_preserves_sync(self):
        self.check_markers(2, 0, 2.5)

    def test_aligned_tracks_preserve_sync(self):
        self.check_markers(0, 0, 0.5)


if __name__ == '__main__':
    unittest.main()
