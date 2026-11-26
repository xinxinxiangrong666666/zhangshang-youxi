from pathlib import Path
import numpy as np,wave,json,struct,subprocess,hashlib
R=Path(__file__).resolve().parents[1];SR=44100;manifest=[];rng=np.random.default_rng(20261123)
def wavsave(y,path,category,meta):
 path=R/path;path.parent.mkdir(parents=True,exist_ok=True)
 if y.ndim==1:y=np.stack([y,y],1)
 peak=float(np.max(np.abs(y))) if y.size else 0
 if peak>.88:y=y*.88/peak
 fade=min(int(.008*SR),len(y)//4)
 if fade:y[:fade]*=np.linspace(0,1,fade)[:,None];y[-fade:]*=np.linspace(1,0,fade)[:,None]
 with wave.open(str(path),'wb') as w:w.setnchannels(2);w.setsampwidth(2);w.setframerate(SR);w.writeframes((np.clip(y,-1,1)*32767).astype('<i2').tobytes())
 entry={'path':path.relative_to(R).as_posix(),'category':category,'sample_rate':SR,'channels':2,'bits':16,'duration_seconds':round(len(y)/SR,4),'peak':round(float(np.max(np.abs(y))),5),'source':'original deterministic programmatic synthesis; no human voice or sampled recording',**meta};manifest.append(entry)
 return path
scale=[0,2,4,7,9]
def midi_degree(d,base=57):return base+scale[d%5]+12*(d//5)
def freq(m):return 440*2**((m-69)/12)
def tone(m,dur,style='reed'):
 t=np.arange(max(1,int(dur*SR)))/SR;f=freq(m)
 if style=='pluck':return (np.sin(2*np.pi*f*t)+.3*np.sin(2*np.pi*f*2.01*t)+.1*np.sin(2*np.pi*f*3*t))*np.exp(-t*7)*.13
 ph=2*np.pi*np.cumsum(f*(1+.0035*np.sin(2*np.pi*5.2*t)*(1-np.exp(-t*8))))/SR;env=np.clip(np.minimum(t/.035,(dur-t)/.085),0,1)
 return (.14*np.sin(ph)+.035*np.sin(2*ph)+.018*np.sin(3*ph)+.007*np.sin(5*ph))*env
patterns=[[(0,4,1),(1,5,.5),(1.5,7,.5),(2,6,2),(4,5,.5),(4.5,4,.5),(5,3,1),(6,4,1)],[(0,5,.5),(.5,7,.5),(1,8,1),(2,7,2),(4,6,.5),(4.5,5,.5),(5,6,1),(6,5,1)],[(0,4,.5),(.5,5,.5),(1,7,.5),(1.5,8,.5),(2,7,2),(4,6,.5),(4.5,5,.5),(5,4,1),(6,5,1)],[(0,7,.5),(.5,8,.5),(1,9,1),(2,8,2),(4,7,.5),(4.5,6,.5),(5,5,1),(6,7,1)]]
def varlen(n):
 a=[n&127];n>>=7
 while n:a.insert(0,(n&127)|128);n>>=7
 return bytes(a)
def write_midi(events,bpm,path,remix):
 ticks=480;ev=[(0,b'\xff\x51\x03'+int(60e6/bpm).to_bytes(3,'big')),(0,b'\xff\x58\x04\x04\x02\x18\x08'),(0,bytes([0xc0,73])),(0,bytes([0xc1,24]))]
 for e in events:
  t=round(e['beat']*ticks);end=round((e['beat']+e['duration_beats']*.94)*ticks);m=e['midi'];ev.extend([(t,bytes([0x90,m,85])),(end,bytes([0x80,m,0])),(t,bytes([0x91,m-12,55])),(t+round(.35*ticks),bytes([0x81,m-12,0]))])
 for b in np.arange(0,35,.5 if remix else 1):
  t=round(float(b)*ticks);m=36 if remix and b%1==0 else 76;ev.extend([(t,bytes([0x99,m,70 if b%4 else 95])),(t+60,bytes([0x89,m,0]))])
 ev.sort(key=lambda e:e[0]);out=bytearray();last=0
 for t,msg in ev:out.extend(varlen(t-last)+msg);last=t
 out.extend(varlen(max(0,36*ticks-last))+b'\xff\x2f\x00');path.write_bytes(b'MThd'+struct.pack('>IHHH',6,0,1,ticks)+b'MTrk'+struct.pack('>I',len(out))+out)
for idx,(name,bpm) in enumerate([('moon_preparation',84),('plum_dialogue',100),('finale_blossom',116)]):
 spb=60/bpm;events=[]
 for p in range(4):
  for b,d,du in patterns[(idx+p)%4]:events.append({'beat':2+p*8+b,'midi':midi_degree(d),'duration_beats':du,'phrase':p,'role':'phrase_end' if b==6 else 'hold' if du>=2 else 'tap'})
 for remix in [False,True]:
  y=np.zeros(int((36*spb+1)*SR));stem='rhythm' if remix else 'acoustic';base=f'audio/music/{name}_{stem}'
  def add(t,a,vol=1):
   k=int(t*SR);n=min(len(a),len(y)-k)
   if n>0:y[k:k+n]+=a[:n]*vol
  for e in events:
   add(e['beat']*spb,tone(e['midi'],e['duration_beats']*spb*.94));add(e['beat']*spb,tone(e['midi']-12,.55,'pluck'),.6)
   if e['role']=='phrase_end':
    t=np.arange(int(.8*SR))/SR;add(e['beat']*spb,sum(np.sin(2*np.pi*f*t)*np.exp(-t*(2+j))*.03 for j,f in enumerate([220,337,513,829])))
  for b in np.arange(0,35,.5 if remix else 1):
   t=np.arange(int(.12*SR))/SR;wood=(np.sin(2*np.pi*1550*t)+.2*rng.normal(size=len(t)))*np.exp(-t*75);add(float(b)*spb,wood,.06 if b%4 else .11)
   if remix and b%1==0:
    t=np.arange(int(.35*SR))/SR;add(float(b)*spb,np.sin(2*np.pi*(48*t+5*(1-np.exp(-t*30))))*np.exp(-t*14),.19)
    if b%2==1:add(float(b)*spb,rng.normal(size=int(.12*SR))*np.exp(-np.arange(int(.12*SR))/SR*32),.035)
  y=np.tanh(y*1.6)*.78;delay=int(.12*SR);right=y.copy();right[delay:]+=y[:-delay]*.10;stereo=np.stack([y,right],1)
  path=wavsave(stereo,base+'.wav','music',{'bpm':bpm,'meter':'4/4','arrangement':stem,'loop_safe':False,'beats':36,'count_in_beats':2,'phrase_starts_beats':[2,10,18,26],'notes':'Original instrumental cue, not traditional opera recording or a full song.'})
  subprocess.run(['ffmpeg','-v','error','-y','-i',str(path),'-b:a','128k',str(R/(base+'.mp3'))],check=True)
  score={'id':name+'_'+stem,'bpm':bpm,'seconds_per_beat':spb,'audio_wav':Path(base+'.wav').name,'audio_mp3':Path(base+'.mp3').name,'duration_seconds':len(y)/SR,'count_in_beats':2,'phrase_starts_seconds':[round(x*spb,6) for x in [2,10,18,26]],'events':[{**e,'time_seconds':round(e['beat']*spb,6),'end_seconds':round((e['beat']+e['duration_beats'])*spb,6)} for e in events],'license_note':'Generated instrumental; not a traditional opera score. MIDI instrument timbre differs from rendered WAV.'}
  (R/(base+'.json')).write_text(json.dumps(score,ensure_ascii=False,indent=2),encoding='utf8');write_midi(events,bpm,R/(base+'.mid'),remix)
# Eighteen short deterministic sound effects.
for name,kind,dur in [('tap_soft','tap',.09),('tap_bright','tap2',.10),('heavy_beat','heavy',.25),('hold_start','up',.28),('hold_release','release',.48),('phrase_complete','gong',.85),('focus_ready','ready',.6),('focus_activate','gong',1.0),('rescue','rise',.65),('miss_soft','low',.14),('card_hover','tap',.055),('card_select','ready',.35),('clue_found','rise',.7),('menu_confirm','tap2',.15),('menu_back','low',.10),('curtain_open','air',.9),('seal_stamp','heavy',.18),('count_in','wood',.12)]:
 t=np.arange(int(dur*SR))/SR
 if kind in ['tap','tap2','wood']:f=1700 if kind=='tap2' else 1250;y=(np.sin(2*np.pi*f*t)+.15*rng.normal(size=len(t)))*np.exp(-t*(60 if kind!='wood' else 45))*.28
 elif kind=='heavy':y=np.sin(2*np.pi*(75*t+4*(1-np.exp(-t*35))))*np.exp(-t*18)*.55+np.sin(2*np.pi*1500*t)*np.exp(-t*70)*.1
 elif kind in ['up','release','rise']:f0,f1=(500,950) if kind=='up' else (750,1100) if kind=='release' else (440,880);phase=2*np.pi*(f0*t+(f1-f0)*t*t/(2*dur));y=np.sin(phase)*np.sin(np.pi*t/dur)**1.2*.24+np.sin(phase*2)*np.sin(np.pi*t/dur)*.035
 elif kind=='gong':y=sum(np.sin(2*np.pi*f*t)*np.exp(-t*(2.5+j))*.2/(1+j*.35) for j,f in enumerate([220,337,513,829,1211]))
 elif kind=='ready':y=sum(np.sin(2*np.pi*f*t)*np.exp(-t*7)*.12 for f in [660,880,1100])
 elif kind=='low':y=np.sin(2*np.pi*135*t)*np.exp(-t*35)*.15
 else:
  n=rng.normal(size=len(t));from scipy.ndimage import gaussian_filter1d;y=gaussian_filter1d(n,3)*np.sin(np.pi*t/dur)**2*.25
 wavsave(y,f'audio/sfx/{name}.wav','sfx',{'id':name,'loop_safe':False})
# Six short scene transition stingers, separate from the music cues.
for i,name in enumerate(['opening','discovery','doubt','reconciliation','solo_finale','shared_bow']):
 notes=[[57,64,69],[69,73,76],[64,62,57],[57,62,64,69],[69,76,81],[64,69,73,76]][i];y=np.zeros(int(2.5*SR))
 for j,m in enumerate(notes):
  a=tone(m,.9,'pluck');k=int(j*.25*SR);y[k:k+len(a)]+=a
 wavsave(y,f'audio/stingers/{name}.wav','stinger',{'id':name,'loop_safe':False})
(R/'audio/manifest.json').write_text(json.dumps(manifest,ensure_ascii=False,indent=2),encoding='utf8');print('Audio logical assets',len(manifest),'music6 + sfx18 + stingers6; WAV + music MP3/MIDI/score JSON')
