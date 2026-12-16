#!/usr/bin/env python3
"""Build the complete offline website (stdlib only), not merely its player.
Run tools/build.py first. Local source/document links become embedded downloads.
"""
from pathlib import Path
from urllib.parse import quote, unquote, urlsplit
import argparse, html, json, re

ROOT = Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--output', type=Path, default=ROOT.parent / 'magic-container-complete.html')
args = parser.parse_args()
text = (ROOT / 'index.html').read_text()

def inline_styles(match):
    source = ROOT / unquote(urlsplit(html.unescape(match.group(1))).path)
    return '<style>\n' + source.read_text().replace('</style', '<\\/style') + '\n</style>'
text = re.sub(r'<link\b[^>]*href="([^"]+)"[^>]*rel="stylesheet"[^>]*>', inline_styles, text)

def inline_script(match):
    source = ROOT / unquote(urlsplit(html.unescape(match.group(1))).path)
    return '<script>\n' + source.read_text().replace('</script', '<\\/script') + '\n</script>'
text = re.sub(r'<script src="([^"]+)"></script>', inline_script, text)
player = (ROOT / 'lab/player.html').read_text()
text = re.sub(r'(<iframe\b[^>]*?)\bsrc="[^"]*"', lambda m: m.group(1) + 'srcdoc="' + html.escape(player, quote=True) + '"', text, count=1)
text = re.sub(r'href="assets/mark\.svg(?:\?[^\"]*)?"', lambda _: 'href="data:image/svg+xml,' + quote((ROOT/'assets/mark.svg').read_text(), safe='') + '"', text)

# The serial ports and recipes are already available in the source browser.
# Also preserve direct source links, developer notes and the historical reference.
files = {}
for folder in ['implementations', 'docs', 'lab/docs', 'lab/src', 'metadata']:
    for path in sorted((ROOT / folder).rglob('*')):
        if not path.is_file() or path.suffix.lower() in ('.png', '.jpg', '.zip', '.pyc'):
            continue
        try:
            files[path.relative_to(ROOT).as_posix()] = path.read_text()
        except UnicodeError:
            pass
for name in ['README.md', 'LICENSE', 'serial-reference.html', 'lab/player.html']:
    files[name] = (ROOT / name).read_text()
js = '''
// Offline edition: intercept only local resource links. External references and
// section anchors keep their original behavior. No fetch or remote runtime.
window.MAGIC_OFFLINE_FILES=FILES;
document.addEventListener('click', event => {
  const a=event.target.closest?.('a[href]'); if(!a) return;
  const href=a.getAttribute('href');
  if(!href || /^(#|[a-z][a-z0-9+.-]*:|\\/\\/)/i.test(href)) return;
  const key=decodeURIComponent(new URL(href,'https://magic-container.invalid/').pathname.slice(1));
  const content=window.MAGIC_OFFLINE_FILES[key]; if(content===undefined) return;
  event.preventDefault();
  const isHTML=key.endsWith('.html'), type=isHTML?'text/html':'text/plain;charset=utf-8';
  const url=URL.createObjectURL(new Blob([content],{type}));
  const out=document.createElement('a');out.href=url;
  if(isHTML&&!a.hasAttribute('download')){out.target='_blank';out.rel='noopener';}
  else out.download=key.split('/').pop();
  document.body.append(out);out.click();out.remove();
  setTimeout(()=>URL.revokeObjectURL(url),60000);
},true);
'''.replace('FILES;', json.dumps(files, ensure_ascii=False).replace('<', '\\u003c') + ';', 1)
text = text.replace('</body>', '<script>' + js.replace('</script', '<\\/script') + '</script></body>')
args.output.parent.mkdir(parents=True, exist_ok=True)
args.output.write_text(text)
print(f'Complete offline site: {args.output} ({args.output.stat().st_size:,} bytes; {len(files)} embedded source/doc files)')
