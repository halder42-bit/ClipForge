"""Exercise release publication against a local bare remote, never GitHub."""
import importlib.util
import os
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location('release_refs', Path(__file__).resolve().parents[1] / 'scripts/release_refs.py')
release = importlib.util.module_from_spec(spec); spec.loader.exec_module(release)


class ReleaseRefsTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(); root = Path(self.tmp.name)
        self.repo = root / 'repo'; self.remote = root / 'remote.git'
        subprocess.run(['git', 'init', '-q', '--bare', str(self.remote)], check=True)
        subprocess.run(['git', 'init', '-q', str(self.repo)], check=True)
        self.real_git = release.git
        def git(*args):
            return subprocess.check_output(['git', '-C', str(self.repo), *args], text=True, stderr=subprocess.DEVNULL).strip()
        self.git = git
        self.patcher = patch.object(release, 'git', side_effect=git); self.patcher.start()
        git('config', 'user.email', 'test@example.invalid'); git('config', 'user.name', 'Test')
        (self.repo / 'VERSION').write_text('0.7.0'); git('add', '.'); git('commit', '-qm', 'baseline')
        self.old = git('rev-parse', 'HEAD')
        git('remote', 'add', 'origin', str(self.remote))
        git('push', '-q', 'origin', self.old + ':refs/heads/old-fix')
        (self.repo / 'VERSION').write_text('0.7.1'); git('commit', '-qam', 'patch')
        self.new = git('rev-parse', 'HEAD')

    def tearDown(self):
        self.patcher.stop(); self.tmp.cleanup()

    def test_atomic_archive_tags_and_repeat_are_safe(self):
        for _ in range(2):
            release.publish('0.7.1', self.new, baseline=self.old, archives={'old-fix': self.old})
        refs = self.git('ls-remote', 'origin')
        self.assertIn(self.old + '\trefs/tags/v0.7.0', refs)
        self.assertIn(self.new + '\trefs/tags/v0.7.1', refs)
        self.assertIn(self.old + '\trefs/tags/archive/old-fix', refs)
        self.assertNotIn('refs/heads/old-fix', refs)

    def test_moved_branch_aborts_before_any_mutation(self):
        self.git('push', 'origin', self.new + ':refs/heads/old-fix')
        with self.assertRaisesRegex(ValueError, 'rama cambió'):
            release.publish('0.7.1', self.new, baseline=self.old, archives={'old-fix': self.old})
        self.assertNotIn('refs/tags/', self.git('ls-remote', 'origin'))

    def test_existing_version_is_never_overwritten(self):
        self.git('push', 'origin', self.old + ':refs/tags/v0.7.1')
        with self.assertRaisesRegex(ValueError, 'no se sobrescribe'):
            release.publish('0.7.1', self.new, baseline=self.old, archives={'old-fix': self.old})
        self.assertIn('refs/heads/old-fix', self.git('ls-remote', 'origin'))
