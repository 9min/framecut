"""Package the local source and static site without private caches or test recordings."""
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED, ZIP_STORED
import sys
import re

root = Path('.loop/evidence') / sys.argv[1]
root.mkdir(parents=True, exist_ok=True)
files = [Path(n) for n in [
    '.gitignore', '.prettierrc.json', 'index.html', 'package.json', 'package-lock.json',
    'tsconfig.json', 'vite.config.ts', 'Framecut.command', 'ASSETS.md', 'README.md', 'START.md', 'SUPER_PROMPT.md',
    '.loop/LEARNINGS.md', '.loop/STATE.md', '.loop/BACKLOG.md'
]]

def entries(d):
    return sorted(p for p in Path(d).rglob('*') if p.is_file() and not p.is_symlink()
                  and all(not x.startswith('.') and x!='__pycache__' for x in p.parts))

for d in ['src', 'public', 'scripts', 'tests', 'docs']:
    files.extend(entries(d))
for name, prefix, paths in [('Framecut-source.zip', Path('video-editor'), files),
                            ('Framecut-web.zip', None, entries('dist'))]:
    with ZipFile(root/name, 'w') as output:
        for p in paths:
            compressed = p.suffix.lower() not in ['.mp4','.m4a','.jpg','.png','.woff2']
            output.write(p, prefix/p if prefix else p.relative_to('dist'),
                         compress_type=ZIP_DEFLATED if compressed else ZIP_STORED)
    with ZipFile(root/name) as z:
        assert z.testzip() is None
        assert ('video-editor/package.json' if prefix else 'index.html') in z.namelist()
        assert all('node_modules/' not in p and '.env' not in p and '.loop/media' not in p for p in z.namelist())
        print(name, len(z.namelist()), (root/name).stat().st_size)

# The report must be usable after moving it to a different machine. Package
# only the fixtures linked by the report, never the whole evidence directory.
report = root/'performance.html'
if report.is_file():
    html = report.read_text(encoding='utf-8')
    source = root/'full.json'
    other = re.search(r'href="\.\./([\w-]+)/full\.json"', html)
    if other:
        source = root.parent/other.group(1)/'full.json'
        html = html.replace(other.group(0), 'href="full.json"')
    allowed = {'full.json', 'comparison.json', 'preview.json', 'grade-30.json', 'dense-timeline.json', 'retained-paired.json', 'paused-paired.json', 'stepping-paired.json', 'dense-markers-paired.json', 'startup-paired.json', 'live-mix-paired.json', 'mic-pacing-paired.json', 'audio-wait-paired.json',
               'inspect-cache-paired.json', 'dense-selection-paired.json',
               'mask-rate-paired.json', 'sequence-bin-paired.json',
               'Altitude.mp4', 'Altitude.framecut', 'montage-preview.json', 'Dolomiti.mp4', 'Dolomiti.framecut',
               'showcase.mp4', 'portrait.mp4', 'm1.mp4', 'Studio.mp4', 'Studio.framecut'}
    linked = set(re.findall(r'href="([^"]+)"', html))
    if not linked.issubset(allowed):
        raise ValueError('보고서 링크 경로를 확인하세요.')
    if 'id="audio-results"' in html:
        linked.update(['bed.wav', 'duck.wav', 'volume.mp4'])
    if 'id="listen"' in html:
        linked.update(['pitch-normal.wav', 'pitch-kept.wav', 'loudness-before.wav', 'loudness-after.wav'])
    if 'id="zone-results"' in html:
        linked.update(['zone-lift.mp4', 'zone-ripple.mp4'])
    name = 'Framecut-report.zip'
    with ZipFile(root/name, 'w') as output:
        output.writestr('performance.html', html, compress_type=ZIP_DEFLATED)
        for media in sorted(linked):
            asset = source if media=='full.json' else root/media
            if not asset.is_file() or asset.is_symlink():
                raise ValueError('보고서에 필요한 파일을 확인하세요. ' + media)
            output.write(asset, media, compress_type=ZIP_STORED if media.endswith(('.mp4','.framecut')) else ZIP_DEFLATED)
    with ZipFile(root/name) as z:
        assert z.testzip() is None and set(z.namelist()) == linked | {'performance.html'}
        print(name, len(z.namelist()), (root/name).stat().st_size)
