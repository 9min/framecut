"""Package the local source and static site without private caches or test recordings."""
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED, ZIP_STORED
import sys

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
