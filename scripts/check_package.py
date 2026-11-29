"""Validate and optionally build the release ZIP using only the standard library."""
import argparse
from hashlib import sha256
import json
from pathlib import Path
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED

ROOT = Path(__file__).resolve().parents[1]
ID = 'profile-buttons'
FILES = ('README.md', 'extension.json', 'manifest.json',
         'assets/profile-buttons.js', 'assets/profile-buttons.css')


def checksums(files):
    return ''.join(f'{sha256(data).hexdigest()}  {name}\n'
                   for name, data in sorted(files.items())).encode()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--dist', type=Path, help='Output directory for a verified release ZIP')
    args = parser.parse_args()
    payload = {name: (ROOT / name).read_bytes() for name in FILES}
    meta = json.loads(payload['extension.json'])
    [ext] = json.loads(payload['manifest.json'])['extensions']
    if meta['id'] != ID or ext['id'] != ID:
        raise ValueError('Extension IDs do not match')
    if ext['permissions']['storage']['owned'] is not True:
        raise ValueError('Browser storage permission is missing')
    for field in ('scripts', 'stylesheets'):
        if meta['assets'][field] != ext[field] or any(x not in FILES for x in ext[field]):
            raise ValueError(f'Unexpected {field} paths')
    version = meta['version']
    if len(version.split('.')) != 3 or not all(x.isdecimal() and x.isascii() for x in version.split('.')):
        raise ValueError('Expected a numeric MAJOR.MINOR.PATCH version')
    if f'{ID}-{version}.zip'.encode() not in payload['README.md']:
        raise ValueError('README download version is out of date')
    payload['README.md'] = payload['README.md'].split(b'\n<!-- repo-only -->\n', 1)[0].rstrip() + b'\n'
    payload['SHA256SUMS'] = checksums(payload)
    if args.dist:
        args.dist.mkdir(parents=True, exist_ok=True)
        archive = args.dist / f'{ID}-{version}.zip'
        with ZipFile(archive, 'x', compression=ZIP_DEFLATED, compresslevel=9) as output:
            for name, data in sorted(payload.items()):
                entry = ZipInfo(f'{ID}/{name}')
                entry.create_system = 3
                entry.external_attr = 0o100644 << 16
                entry.compress_type = ZIP_DEFLATED
                output.writestr(entry, data, compresslevel=9)
        with ZipFile(archive) as result:
            expected = {f'{ID}/{name}': data for name, data in payload.items()}
            if result.testzip() is not None or sorted(result.namelist()) != sorted(expected):
                raise ValueError('Archive contents do not match the allowlist')
            if any(result.read(name) != data for name, data in expected.items()):
                raise ValueError('Archive content mismatch')
        (args.dist / 'SHA256SUMS.txt').write_bytes(checksums({archive.name: archive.read_bytes()}))
        print(f'Verified {archive.name}')
    else:
        print(f'Validated {ID} {version}')


if __name__ == '__main__':
    main()
