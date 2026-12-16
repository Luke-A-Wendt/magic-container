#!/usr/bin/env python3
"""Stage the complete static field guide for owner-private Sites hosting."""
from pathlib import Path
import shutil

ROOT=Path(__file__).resolve().parents[1]
OUT=ROOT/'dist'
if OUT.exists():
    if OUT.is_symlink() or not OUT.is_dir():
        raise RuntimeError('dist must be a real build directory')
    shutil.rmtree(OUT)
OUT.mkdir()
for name in ('index.html','serial-reference.html','README.md','LICENSE','.nojekyll'):
    shutil.copy2(ROOT/name,OUT/name)
for name in ('assets','lab','implementations','metadata','docs'):
    shutil.copytree(ROOT/name,OUT/name,ignore=shutil.ignore_patterns('__pycache__','*.pyc','node_modules','.DS_Store'))
print(f'Staged {sum(p.is_file() for p in OUT.rglob("*"))} local files for the complete Magic Container site.')
