"""Start a disposable loopback-only WebUI with the selected extension build."""
import argparse
import json
import os
import shutil
import socket
import subprocess
import tempfile
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser()
parser.add_argument('webui', type=Path)
parser.add_argument('descriptor', type=Path)
parser.add_argument('--extension', type=Path, default=ROOT)
parser.add_argument('--agent', type=Path, required=True)
parser.add_argument('--python', required=True)
args = parser.parse_args()
with tempfile.TemporaryDirectory(prefix='hpb-qa-') as tmp:
    scratch = Path(tmp)
    home = scratch / 'home'
    hermes = home / '.hermes'
    state = scratch / 'state'
    workspace = scratch / 'workspace'
    for folder in (hermes, state / 'sessions', workspace):
        folder.mkdir(parents=True, exist_ok=True)
    config = 'model:\n  default: fixture-model\n  provider: openai\n  base_url: http://127.0.0.1:9/v1\n'
    (hermes / 'config.yaml').write_text(config)
    for name in ('alpha', 'beta', 'gamma', 'delta', 'epsilon', 'eta', 'theta', 'iota', 'zeta', 'long-profile-name-for-layout'):
        profile = hermes / 'profiles' / name
        profile.mkdir(parents=True)
        (profile / 'config.yaml').write_text(config)
        (profile / 'profile.yaml').write_text(f'name: {name}\nvisible: true\n')
    now = time.time()
    for sid, owner, age, flags in (
        ('main_recent', 'default', 100, {}), ('main_older', 'default', 200, {}),
        ('alpha_recent', 'alpha', 50, {}), ('alpha_older', 'alpha', 300, {'pinned': True}),
        ('alpha_archived', 'alpha', 10, {'archived': True}), ('alpha_empty', 'alpha', 5, {'empty': True}),
    ):
        messages = [] if flags.get('empty') else [
            {'role': 'user', 'content': f'Isolated test: {sid}', 'timestamp': now - age},
        ]
        row = {'session_id': sid, 'title': sid, 'profile': owner, 'workspace': str(workspace),
               'model': 'fixture-model', 'model_provider': 'openai', 'created_at': now - age,
               'updated_at': now - age, 'last_message_at': now - age, 'message_count': len(messages),
               'messages': messages, 'tool_calls': []}
        row.update({key: value for key, value in flags.items() if key != 'empty'})
        (state / 'sessions' / f'{sid}.json').write_text(json.dumps(row))
    stage = scratch / 'extension'
    if os.environ.get('HPB_NATIVE_CONTROL') == '1':
        stage.mkdir()
        (stage / 'manifest.json').write_text('{"extensions": []}')
    else:
        for name in ('extension.json', 'manifest.json', 'assets/profile-buttons.js', 'assets/profile-buttons.css'):
            target = stage / name
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(args.extension / name, target)
    with socket.socket() as sock:
        sock.bind(('127.0.0.1', 0))
        port = sock.getsockname()[1]
    env = {
        'HOME': str(home), 'PATH': os.defpath, 'LANG': 'C.UTF-8', 'TMPDIR': str(scratch),
        'HERMES_HOME': str(hermes), 'HERMES_WEBUI_STATE_DIR': str(state),
        'HERMES_WEBUI_HOST': '127.0.0.1', 'HERMES_WEBUI_PORT': str(port),
        'HERMES_WEBUI_AGENT_DIR': str(args.agent), 'HERMES_WEBUI_DEFAULT_WORKSPACE': str(workspace),
        'HERMES_WEBUI_EXTENSION_DIR': str(stage), 'HERMES_WEBUI_EXTENSION_MANIFEST': 'manifest.json',
        'HERMES_WEBUI_TEST_NETWORK_BLOCK': '1', 'HERMES_WEBUI_AUTO_INSTALL': '0', 'HERMES_SKIP_CHMOD': '1',
    }
    proc = subprocess.Popen([args.python, str(args.webui / 'server.py')], env=env, cwd=args.webui)
    try:
        for _ in range(120):
            if proc.poll() is not None:
                raise RuntimeError(f'Isolated WebUI exited: {proc.returncode}')
            try:
                with socket.create_connection(('127.0.0.1', port), timeout=.2):
                    break
            except OSError:
                time.sleep(.25)
        else:
            raise TimeoutError('Isolated WebUI did not listen')
        args.descriptor.write_text(json.dumps({'scratch': str(scratch), 'url': f'http://127.0.0.1:{port}/', 'hermes_home': str(hermes)}))
        raise SystemExit(proc.wait())
    finally:
        if proc.poll() is None:
            proc.terminate()
            proc.wait(timeout=10)
