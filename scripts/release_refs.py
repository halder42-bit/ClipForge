"""Publish immutable version/archive tags after main passes CI; never rewrite history."""
import re
import subprocess
from pathlib import Path

BASELINE = '3bb12edd7e0dc8a487e6551a7aeb0878a1d0c2ee'
ARCHIVES = {
    'feature/accurate-trim-preview': '1f6c30d7090cbc28b6efd164f415b8806404a7fa',
    'fix/clip-audio-video-start-sync': 'cff39ccdfb438707aeda223051aa1e9ace59e19d',
    'fix/manual-trim-duration-input': '8c7462c7943e4f5cb903226f5b14cb4d8a943a1c',
}


def git(*args):
    return subprocess.check_output(['git', *args], text=True).strip()


def publish(version, commit, remote='origin', baseline=BASELINE, archives=None):
    if not re.fullmatch(r'\d+\.\d+\.\d+', version):
        raise ValueError('VERSION debe usar mayor.menor.parche.')
    refs = dict((ref, sha) for sha, ref in (line.split() for line in git('ls-remote', '--heads', '--tags', remote).splitlines()))
    desired = {'refs/tags/v0.7.0': baseline, 'refs/tags/v' + version: commit}
    deletions, leases = [], []
    for branch, sha in (archives or {}).items():
        ref = 'refs/heads/' + branch
        if ref in refs and refs[ref] != sha:
            raise ValueError('La rama cambió; requiere otra revisión: ' + branch)
        desired['refs/tags/archive/' + branch] = sha
        if ref in refs:
            deletions.append(':' + ref)
            leases.append('--force-with-lease=' + ref + ':' + sha)
    pushes = []
    for ref, sha in desired.items():
        git('cat-file', '-e', sha + '^{commit}')
        if ref in refs:
            target = refs.get(ref + '^{}', refs[ref])
            if target != sha:
                raise ValueError('La etiqueta ya identifica otro commit; no se sobrescribe: ' + ref)
        else:
            pushes.append(sha + ':' + ref)
    if pushes or deletions:
        # Archive refs and deletion are one atomic push. Exact leases protect new work.
        git('push', '--atomic', *leases, remote, *pushes, *deletions)
    print('Versiones preservadas: ' + ', '.join(desired))


if __name__ == '__main__':
    version = Path('VERSION').read_text().strip()
    publish(version, git('rev-parse', 'HEAD'), archives=ARCHIVES if version == '0.7.1' else {})
