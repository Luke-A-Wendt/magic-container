#!/usr/bin/env python3
"""Static contract/link/syntax checks. No third-party Python packages required."""
from pathlib import Path
from html.parser import HTMLParser
from urllib.parse import urlsplit,unquote
import json,re,subprocess,tempfile
ROOT=Path(__file__).resolve().parents[1]
errors=[];checks=0
class Document(HTMLParser):
 def __init__(self):super().__init__();self.ids=[];self.links=[];self.scripts=[];self.current=None
 def handle_starttag(self,tag,attrs):
  a=dict(attrs)
  if 'id' in a:self.ids.append(a['id'])
  if 'href'in a:self.links.append(a['href'])
  if tag in ('script','iframe','img') and 'src'in a:self.links.append(a['src'])
  if tag=='script' and 'src'not in a and a.get('type','') in ('','module','text/javascript'):self.current=''
 def handle_data(self,data):
  if self.current is not None:self.current+=data
 def handle_endtag(self,tag):
  if tag=='script' and self.current is not None:self.scripts.append(self.current);self.current=None
for name in ['index.html','lab/index.html','lab/player.html','serial-reference.html']:
 file=ROOT/name;doc=Document();doc.feed(file.read_text());checks+=1
 if len(doc.ids)!=len(set(doc.ids)):errors.append(f'{name}: duplicate element IDs')
 for link in doc.links:
  u=urlsplit(link)
  if u.scheme or u.netloc:continue
  checks+=1
  if u.path and not (file.parent/unquote(u.path)).exists():errors.append(f'{name}: missing {link}')
  if not u.path and u.fragment and unquote(u.fragment) not in doc.ids:errors.append(f'{name}: missing anchor {link}')
 for script in doc.scripts:
  with tempfile.NamedTemporaryFile(suffix='.mjs',mode='w') as tmp:
   tmp.write(script);tmp.flush();proc=subprocess.run(['node','--check',tmp.name],text=True,capture_output=True)
   checks+=1
   if proc.returncode:errors.append(f'{name}: {proc.stderr}')
for file in list((ROOT/'assets').glob('*.js'))+list((ROOT/'lab/src').glob('*.js')):
 proc=subprocess.run(['node','--check',str(file)],text=True,capture_output=True);checks+=1
 if proc.returncode:errors.append(f'{file.relative_to(ROOT)}: {proc.stderr}')
s=(ROOT/'assets/sources.js').read_text();ports=json.JSONDecoder().raw_decode(s.split('window.MAGIC_SOURCES=',1)[1])[0]
assert len(ports)==20
for p in ports:
 checks+=1
 if (ROOT/p['file']).read_text()!=p['code']:errors.append('Outdated embedded serial port '+p['language'])
recipes=json.JSONDecoder().raw_decode(s.split('window.MAGIC_RECIPES=',1)[1])[0]
assert sum(len(x) for x in recipes.values())==60
for lang,modes in recipes.items():
 for mode,r in modes.items():
  checks+=1
  if (ROOT/r['file']).read_text()!=r['code']:errors.append('Outdated recipe '+lang+'/'+mode)
  if r.get('implementationFile') and (ROOT/r['implementationFile']).read_text()!=r['implementationCode']:errors.append('Outdated actual source '+lang+'/'+mode)
record={'ok':not errors,'checks':checks,'errors':errors,'scope':'HTML anchors/relative links, unique IDs, JavaScript parse checks, 20 exact embedded serial ports and 60 exact integration recipes.'}
(ROOT/'docs/packaging-validation.json').write_text(json.dumps(record,indent=2)+'\n')
print(json.dumps(record,indent=2))
if errors:raise SystemExit(1)
