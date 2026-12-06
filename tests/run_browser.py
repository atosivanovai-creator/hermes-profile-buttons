"""Run each browser suite with its own disposable WebUI server."""
import argparse
import json
import signal
import subprocess
import sys
import tempfile
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
SUITES = ('recovery', 'streaming', 'locale', 'layout', 'touch', 'contrast',
          'single-profile-configure', 'retry-same-chat', 'focus-reorder', 'only-saved-chat',
          'switch-layout', 'classic-scrollbars', 'review-navigation', 'review-polish', 'superseded-load', 'review-followup', 'labels', 'hung-handoff', 'final-polish', 'native-wait-ui', 'native-switch-failure', 'recovery-layout')
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('webui', type=Path)
parser.add_argument('--extension', type=Path, default=HERE.parent)
parser.add_argument('--agent', type=Path, required=True)
parser.add_argument('--python', required=True)
parser.add_argument('--only', choices=SUITES, nargs='+', default=SUITES)
args = parser.parse_args()

for name in args.only:
    with tempfile.TemporaryDirectory(prefix='hpb-suite-') as tmp:
        descriptor = Path(tmp) / 'instance.json'
        output = Path(tmp) / 'server.log'
        cmd = [sys.executable, str(HERE / 'isolated.py'), str(args.webui.resolve()), str(descriptor),
               '--extension', str(args.extension.resolve()), '--agent', str(args.agent.resolve()), '--python', args.python]
        with output.open('wb') as log:
            server = subprocess.Popen(cmd, stdout=log, stderr=subprocess.STDOUT)
        try:
            deadline = time.monotonic() + 35
            while not descriptor.is_file():
                if server.poll() is not None or time.monotonic() >= deadline:
                    raise RuntimeError(f'{name}: WebUI did not start\n{output.read_text(errors="replace")[-4000:]}')
                time.sleep(.2)
            target = json.loads(descriptor.read_text())['url'] if name == 'locale' else str(descriptor)
            print(f'=== {name} ===', flush=True)
            subprocess.run(['node', str(HERE / f'{name}.cjs'), target, str(args.extension.resolve())], check=True, timeout=110)
        finally:
            if server.poll() is None:
                server.send_signal(signal.SIGINT)
                server.wait(timeout=15)
