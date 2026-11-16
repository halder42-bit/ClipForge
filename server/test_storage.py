"""Deletion scope and review-before-cleanup through the real HTTP API."""
import importlib.util
import json
import os
from pathlib import Path
import tempfile
import threading
import unittest
import zipfile
from http.server import ThreadingHTTPServer
from unittest.mock import patch
from urllib.request import Request, urlopen
from urllib.error import HTTPError


class StorageTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.env = patch.dict(os.environ, {'DATA_DIR': self.temp.name, 'APP_TOKEN': 'storage-test-token-at-least-24'})
        self.env.start()
        spec = importlib.util.spec_from_file_location('storage_app', Path(__file__).with_name('app.py'))
        self.app = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(self.app)
        self.server = ThreadingHTTPServer(('127.0.0.1', 0), self.app.Handler)
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
        self.base = 'http://127.0.0.1:' + str(self.server.server_port)
        self.job = self.app.ROOT / ('a' * 32)
        self.job.mkdir()
        for name in ('source.video', 'clip-001.mp4', 'clip-002.mp4', 'clip-001.jpg'):
            (self.job / name).write_bytes(b'original')
        self.app.save(self.job, id=self.job.name, created=1, status='complete', config={},
                      clips=[{'file': 'clip-001.mp4'}, {'file': 'clip-002.mp4'}])
        with zipfile.ZipFile(self.job / 'clips.zip', 'w') as z:
            for name in ('clip-001.mp4', 'clip-002.mp4'):
                z.write(self.job / name, name)

    def tearDown(self):
        self.server.shutdown(); self.server.server_close(); self.thread.join()
        self.app.POOL.shutdown(); self.app.PREVIEW_POOL.shutdown()
        self.env.stop(); self.temp.cleanup()

    def req(self, path, method='GET', data=None, auth=True):
        headers = {'Content-Type': 'application/json'}
        if auth: headers['Authorization'] = 'Bearer ' + self.app.TOKEN
        with urlopen(Request(self.base + path, method=method, headers=headers,
                             data=json.dumps(data).encode() if data is not None else None), timeout=5) as r:
            return json.load(r)

    def task(self, ident, clip='clip-001.mp4', jid=None, status='complete', kind='render'):
        folder = self.app.EDITING.home / 'tasks' / (ident * 32)
        folder.mkdir()
        self.app.EDITING.save(folder, id=folder.name, kind=kind, job_id=jid or self.job.name,
                              clip=clip, status=status, created=1, title='Test')
        (folder / 'output.mp4').write_bytes(b'edited')
        return folder

    def test_clip_cascades_only_its_versions_and_updates_zip(self):
        one = self.task('1'); two = self.task('2', status='failed')
        other = self.task('3', clip='clip-002.mp4'); reference = self.task('4', kind='reference')
        self.req('/jobs/' + self.job.name + '/clips/clip-001.mp4', 'DELETE')
        self.assertFalse(one.exists()); self.assertFalse(two.exists())
        self.assertTrue(other.exists()); self.assertTrue(reference.exists())
        self.assertTrue((self.job / 'source.video').exists())
        self.assertFalse((self.job / 'clip-001.jpg').exists())
        with zipfile.ZipFile(self.job / 'clips.zip') as z:
            self.assertEqual(z.namelist(), ['clip-002.mp4'])

    def test_stream_cascades_and_preserves_libraries_other_jobs_and_references(self):
        one = self.task('1'); two = self.task('2', clip='clip-002.mp4')
        other = self.task('3', jid='b' * 32); ref = self.task('4', kind='reference')
        skill = self.app.EDITING.store_item('skills', {'name': 'keep', 'settings': {}})
        self.req('/jobs/' + self.job.name, 'DELETE')
        for p in (self.job, one, two): self.assertFalse(p.exists())
        for p in (other, ref): self.assertTrue(p.exists())
        self.assertIsNotNone(self.app.EDITING.item('skills', skill['id']))

    def test_active_editions_block_both_deletions_without_changing_files(self):
        task = self.task('1', status='queued')
        for status in ('queued', 'running', 'uploading'):
            self.app.EDITING.save(task, status=status)
            for path in ('/jobs/' + self.job.name, '/jobs/' + self.job.name + '/clips/clip-001.mp4'):
                with self.assertRaises(HTTPError) as e: self.req(path, 'DELETE')
                self.assertEqual(e.exception.code, 409)
                self.assertTrue((self.job / 'clip-001.mp4').exists())
                self.assertTrue(task.exists())

    def test_orphans_require_auth_review_selection_and_revalidation(self):
        orphan = self.task('1', jid='b' * 32)
        retained = self.task('2'); ref = self.task('3', kind='reference')
        active = self.task('4', jid='c' * 32, status='running')
        for path, method, data in [('/editing/orphans', 'GET', None), ('/editing/orphans/cleanup', 'POST', {'items': []})]:
            with self.assertRaises(HTTPError) as e: self.req(path, method, data, auth=False)
            self.assertEqual(e.exception.code, 401)
        report = self.req('/editing/orphans')
        self.assertEqual([x['id'] for x in report['items']], [orphan.name])
        self.assertGreater(report['total_bytes'], 0)
        self.assertTrue(orphan.exists()) # GET is read-only
        (orphan / 'output.mp4').write_bytes(b'changed after review')
        with self.assertRaises(HTTPError) as e:
            self.req('/editing/orphans/cleanup', 'POST', {'items': report['items']})
        self.assertEqual(e.exception.code, 409); self.assertTrue(orphan.exists())
        fresh = self.req('/editing/orphans')
        result = self.req('/editing/orphans/cleanup', 'POST', {'items': fresh['items']})
        self.assertEqual(result['removed'], [orphan.name]); self.assertFalse(orphan.exists())
        for p in (retained, ref, active): self.assertTrue(p.exists())

    def test_restored_parent_stale_selection_and_traversal_are_rejected(self):
        orphan = self.task('1', jid='b' * 32)
        report = self.req('/editing/orphans')
        parent = self.app.ROOT / ('b' * 32); parent.mkdir()
        (parent / 'clip-001.mp4').write_bytes(b'restored')
        self.app.save(parent, status='complete', clips=[{'file': 'clip-001.mp4'}])
        for items in (report['items'], [{'id': '../../outside', 'fingerprint': 'x'}], []):
            with self.assertRaises(HTTPError) as e:
                self.req('/editing/orphans/cleanup', 'POST', {'items': items})
            self.assertEqual(e.exception.code, 409)
        self.assertTrue(orphan.exists())

    def test_permission_failure_is_reported_without_removing_original(self):
        task = self.task('1')
        with patch('storage.remove_task', side_effect=PermissionError('denied')):
            with self.assertRaises(HTTPError) as e:
                self.req('/jobs/' + self.job.name + '/clips/clip-001.mp4', 'DELETE')
            self.assertEqual(e.exception.code, 500)
        self.assertTrue(task.exists()); self.assertTrue((self.job / 'clip-001.mp4').exists())

    def test_interrupted_cleanup_keeps_metadata_for_retry(self):
        from storage import remove_task
        orphan = self.task('1', jid='b' * 32)
        original_unlink = Path.unlink
        def fail_output(path, *args, **kwargs):
            if path.name == 'output.mp4':
                raise PermissionError('locked output')
            return original_unlink(path, *args, **kwargs)
        with patch.object(Path, 'unlink', fail_output):
            with self.assertRaises(PermissionError): remove_task(orphan)
        self.assertTrue((orphan / 'state.json').exists())
        report = self.req('/editing/orphans')
        self.assertEqual(report['items'][0]['id'], orphan.name)
        result = self.req('/editing/orphans/cleanup', 'POST', {'items': report['items']})
        self.assertEqual(result['removed'], [orphan.name])

    def test_missing_clip_orphan_and_invalid_metadata_are_conservative(self):
        missing = self.task('1', clip='clip-099.mp4')
        self.assertEqual(self.req('/editing/orphans')['items'][0]['id'], missing.name)
        (self.job / 'job.json').write_text('broken')
        self.assertEqual(self.req('/editing/orphans')['items'], [])
        self.assertTrue(missing.exists())


if __name__ == '__main__': unittest.main()
