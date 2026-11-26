from pathlib import Path
from PIL import Image
import numpy as np,json,wave,xml.etree.ElementTree as ET,struct
R=Path(__file__).resolve().parents[1];images=json.loads((R/'image-manifest.json').read_text());audio=json.loads((R/'audio/manifest.json').read_text());checks=0;stats=[]
for e in images:
 im=Image.open(R/e['path']);assert im.size==(e['width'],e['height']);im.verify();checks+=1
 if e['alpha']:
  a=np.array(Image.open(R/e['path']).convert('RGBA'))[:,:,3];assert a.min()==0;checks+=1
  if e['category']=='pose':assert max(a[0].max(),a[-1].max(),a[:,0].max(),a[:,-1].max())<=100;checks+=1
for e in audio:
 with wave.open(str(R/e['path'])) as w:
  assert w.getframerate()==44100 and w.getnchannels()==2 and w.getsampwidth()==2;d=np.frombuffer(w.readframes(w.getnframes()),'<i2').reshape(-1,2)/32767
 assert np.max(np.abs(d))<=.881 and abs(float(d.mean()))<.02 and np.max(np.abs(d[-1]))<.001;checks+=2
 stats.append({'path':e['path'],'duration':round(len(d)/44100,4),'peak':round(float(np.max(np.abs(d))),5),'rms':round(float(np.sqrt(np.mean(d*d))),5),'dc':round(float(d.mean()),7)})
for p in (R/'audio/music').glob('*.musicxml'):
 tree=ET.parse(p);measures=tree.findall('.//part/measure');assert len(measures)==9
 for m in measures:assert sum(int(n.findtext('duration')) for n in m.findall('note'))==16
 checks+=10
for p in (R/'audio/music').glob('*.mid'):
 b=p.read_bytes();assert b[:4]==b'MThd' and b[14:18]==b'MTrk' and struct.unpack('>I',b[18:22])[0]==len(b)-22;checks+=1
for p in (R/'audio/music').glob('*.json'):
 e=json.loads(p.read_text());assert all(0<=n['time_seconds']<=n['end_seconds']<e['duration_seconds'] for n in e['events']);checks+=1
report={'checks':checks,'image_exports':len(images),'logical_image_ids':len(set(e['id'] for e in images)),'audio_assets':len(audio),'scope':'file integrity, dimensions, transparency edges, audio numerical checks, MIDI headers, MusicXML durations; not cultural approval or listening review','audio_statistics':stats};(R/'QA.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf8');print({k:v for k,v in report.items() if k!='audio_statistics'})
