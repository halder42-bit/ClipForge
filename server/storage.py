"""Scoped render cleanup. Call under the editor's shared lock."""
import hashlib
import json
import re
import shutil

ACTIVE = ('queued', 'running', 'uploading')


def render_states(editor):
    rows = []
    for folder in sorted((editor.home / 'tasks').iterdir()):
        if not folder.is_dir() or folder.is_symlink():
            continue
        if not re.fullmatch(r'[a-f0-9]{32}', folder.name):
            continue
        try:
            state = json.loads((folder / 'state.json').read_text(encoding='utf8'))
        except (OSError, ValueError):
            # Unknown data is never inferred to be disposable.
            raise ValueError('Hay una tarea de edición ilegible. Revisa sus datos antes de borrar.') from None
        if not isinstance(state, dict):
            raise ValueError('Hay una tarea de edición inválida. No se borró automáticamente.')
        if state.get('kind') in ('render', 'silence'):
            rows.append((folder, state))
    return rows


def linked_versions(editor, job_id, clip=None):
    rows = [(folder, state) for folder, state in render_states(editor)
            if state.get('job_id') == job_id and (clip is None or state.get('clip') == clip)]
    if any(state.get('status') in ACTIVE for _, state in rows):
        raise ValueError('Hay una edición en curso o en cola para este contenido. Espera a que termine antes de eliminarlo.')
    return [folder for folder, _ in rows]


def remove_task(folder):
    # Keep metadata until file removal succeeds, so a permission failure is retryable.
    for path in folder.iterdir():
        if path.name == 'state.json':
            continue
        if path.is_dir() and not path.is_symlink():
            shutil.rmtree(path)
        else:
            path.unlink()
    (folder / 'state.json').unlink()
    folder.rmdir()


def remove_versions(folders):
    for folder in folders:
        remove_task(folder)


def orphan_report(editor):
    rows = []
    for folder, state in render_states(editor):
        if state.get('status') not in ('complete', 'failed'):
            continue
        jid, clip = state.get('job_id', ''), state.get('clip', '')
        if not isinstance(jid, str) or not re.fullmatch(r'[a-f0-9]{32}', jid):
            continue
        if not isinstance(clip, str) or not re.fullmatch(r'clip-\d+\.mp4', clip):
            continue
        parent = editor.root / jid
        if parent.exists():
            try:
                job = json.loads((parent / 'job.json').read_text(encoding='utf8'))
                clips = job['clips']
                if not isinstance(clips, list) or not all(isinstance(c, dict) for c in clips):
                    continue
            except (OSError, ValueError, KeyError, TypeError):
                continue
            if job.get('status') != 'complete':
                continue
            if any(c.get('file') == clip for c in clips) and (parent / clip).is_file():
                continue
            reason = 'El clip original ya no existe'
        else:
            reason = 'El stream original ya no existe'
        manifest = []
        unsafe = False
        for path in sorted(folder.rglob('*')):
            if path.is_symlink():
                unsafe = True
                break
            if path.is_file():
                stat = path.stat()
                manifest.append((str(path.relative_to(folder)), stat.st_size, stat.st_mtime_ns))
        if unsafe:
            continue
        fingerprint = hashlib.sha256(json.dumps([state, manifest], sort_keys=True).encode()).hexdigest()
        rows.append({'id': folder.name, 'job_id': jid, 'clip': clip,
                     'title': str(state.get('title', clip)), 'reason': reason,
                     'bytes': sum(item[1] for item in manifest), 'fingerprint': fingerprint})
    return {'items': rows, 'total_bytes': sum(row['bytes'] for row in rows)}


def clean_orphans(editor, selected):
    if not isinstance(selected, list) or not 1 <= len(selected) <= 500:
        raise ValueError('Selecciona entre 1 y 500 versiones del listado revisado.')
    report = {item['id']: item for item in orphan_report(editor)['items']}
    ids = set()
    for item in selected:
        if not isinstance(item, dict) or not isinstance(item.get('id'), str):
            raise ValueError('Selección inválida.')
        ident = item['id']
        if ident in ids or ident not in report or item.get('fingerprint') != report[ident]['fingerprint']:
            raise ValueError('El listado cambió. Vuelve a revisar los archivos antes de eliminarlos.')
        ids.add(ident)
    removed, failed = [], []
    for ident in sorted(ids):
        try:
            remove_task(editor.home / 'tasks' / ident)
            removed.append(ident)
        except OSError:
            failed.append(ident)
    return {'removed': removed, 'failed': failed}
