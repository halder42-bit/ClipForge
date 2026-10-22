import json, os, tempfile, unittest
from pathlib import Path
from unittest.mock import patch
import pipeline


class UsageTrackingTests(unittest.TestCase):
    def test_gemini_usage_metadata_and_rate_limit_headers(self):
        event = pipeline._usage_event(
            'gemini-2.5-flash',
            {'promptTokenCount': 120, 'candidatesTokenCount': 30, 'totalTokenCount': 150},
            {'x-ratelimit-remaining-tokens': '900', 'x-ratelimit-limit-tokens': '1200'},
            gemini=True,
        )
        self.assertEqual(event['prompt_tokens'], 120)
        self.assertEqual(event['completion_tokens'], 30)
        self.assertEqual(event['total_tokens'], 150)
        self.assertEqual(event['rate_limit_remaining_tokens'], 900)

    def test_groq_usage_metadata(self):
        event = pipeline._usage_event(
            'openai/gpt-oss-120b',
            {'prompt_tokens': 80, 'completion_tokens': 20, 'total_tokens': 100},
            {'x-ratelimit-remaining-tokens': '500'},
        )
        self.assertEqual(event['total_tokens'], 100)
        self.assertEqual(event['rate_limit_remaining_tokens'], 500)

    def test_daily_totals_and_configured_remaining_estimate(self):
        with tempfile.TemporaryDirectory() as folder, patch.dict(os.environ, {
            'DATA_DIR': folder, 'GEMINI_DAILY_TOKEN_BUDGET': '1000', 'GROQ_DAILY_TOKEN_BUDGET': ''
        }, clear=False):
            pipeline._record_global_usage('gemini', {
                'model': 'gemini-2.5-flash', 'prompt_tokens': 200, 'completion_tokens': 50,
                'total_tokens': 250, 'rate_limit_remaining_tokens': None,
                'rate_limit_limit_tokens': None, 'rate_limit_reset_tokens': None,
            })
            pipeline._record_global_usage('gemini', {
                'model': 'gemini-2.5-flash', 'prompt_tokens': 100, 'completion_tokens': 25,
                'total_tokens': 125, 'rate_limit_remaining_tokens': None,
                'rate_limit_limit_tokens': None, 'rate_limit_reset_tokens': None,
            })
            snapshot = pipeline.usage_snapshot()
            gemini = snapshot['providers']['gemini']
            self.assertEqual(gemini['requests'], 2)
            self.assertEqual(gemini['total_tokens'], 375)
            self.assertEqual(gemini['estimated_remaining_tokens'], 625)
            self.assertIsNone(snapshot['providers']['groq']['estimated_remaining_tokens'])

    def test_job_usage_is_cumulative(self):
        with tempfile.TemporaryDirectory() as folder:
            event = {'model': 'openai/gpt-oss-120b', 'prompt_tokens': 10, 'completion_tokens': 5,
                     'total_tokens': 15, 'rate_limit_remaining_tokens': 100,
                     'rate_limit_limit_tokens': 200, 'rate_limit_reset_tokens': '1m'}
            pipeline._record_job_usage(folder, 'groq', event)
            snapshot = pipeline._record_job_usage(folder, 'groq', event)
            self.assertEqual(snapshot['providers']['groq']['requests'], 2)
            self.assertEqual(snapshot['providers']['groq']['total_tokens'], 30)
            saved = json.loads((Path(folder) / 'ai-usage.json').read_text(encoding='utf8'))
            self.assertEqual(saved['providers']['groq']['rate_limit_remaining_tokens'], 100)


if __name__ == '__main__':
    unittest.main()
