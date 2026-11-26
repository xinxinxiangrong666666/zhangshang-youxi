from pathlib import Path
import numpy as np,json,wave,subprocess
r=Path(__file__).resolve().parents[1]; sr=22050;rng=np.random.default_rng(42)
def put(p,d):(r/p).write_text(json.dumps(d,ensure_ascii=False,indent=2),encoding='utf8')
def wav(p,x):
 with wave.open(str(r/p),'wb') as w:w.setparams((1,2,sr,0,'NONE',''));w.writeframes((np.clip(x,-.96,.96)*32767).astype('<i2').tobytes())
sfx={'tap':(1470,.08,.23),'heavy':(94,.29,.51),'chord':(315,.32,.35),'hold':(526,.22,.21),'release':(684,.37,.31),'phrase':(220,.76,.35),'miss':(122,.14,.12),'rescue':(550,.42,.24),'gong':(178,.84,.42),'cue':(970,.10,.18),'opening':(192,1.35,.27)}
for k,(f,d,v) in sfx.items():
 t=np.arange(int(d*sr))/sr; a=np.sin(2*np.pi*(f*t+28*t*t/max(d,.01)));b=np.sin(2*np.pi*f*1.63*t);x=v*(.75*a+.25*b+.13*rng.normal(size=len(t))*np.exp(-t*40))*np.minimum(t/.005,1)*np.exp(-t*5/d);x[-90:]*=np.linspace(1,0,90);wav(f'audio/{k}.wav',x)
names=['灯下试袖','新线旧袖','侧幕听锣','第一亮相','戏单翻面','留一句话','两人接拍','琴弓稍歇','压轴入场','同台照应','幕后托戏','灯落谢幕']; hints=['留心两拍间隔，第二拍落稳再展袖。','长条首端到线才按下。','按住期间保持，不需连点。','收势后看一眼舞台，再接末拍。','提前松手会进入简化收尾。','尾端到线时再松手。','两轨同时到线，分别触控。','空拍不扣分，留白不是漏键。','重拍用方形标记，和轻拍区分。','先读轨道，再用角色抬手作辅助。','接住锣点，不需要操作台上的角色。','最后一拍后留白，别继续误按。'];words=['灯未亮，袖先起。','一针一线，有人替你接住。','台下听锣，侧幕有回声。','稳稳收住，才好抬眼。','白纸翻过，旧约浮出。','有些话不必抢在锣前。','一句交给你，一句还给她。','琴弓落下，余韵还在。','一个人，也能把这一折托稳。','并肩不是同声，是彼此照应。','不在灯中，也能托住灯。','谢的是一台戏，也是同台的人。'];
route={'solo':{'name':'独挑一折','task':'在主舞台练双指落点，完成个人亮相。','scene':'stage','ending':'solo','focus':'single_spot','difference':'chord'},'duet':{'name':'并肩谢幕','task':'先听师姐提示，再接右侧应答。','scene':'stage','ending':'duet','focus':'split_spot','difference':'npc_cue'},'truth':{'name':'把秘密说开','task':'保留琴弓落下的一拍空位，再完成接句。','scene':'desk','ending':'truth','focus':'ensemble','difference':'rest'},'side':{'name':'侧幕余光','task':'在侧幕按锣点托戏，不操作远处主演。','scene':'wings','ending':'side','focus':'wing_desk','difference':'gong'}}
phrases=[];charts={d:[] for d in ['easy','normal','hard']};stems={k:[] for k in ['melody','percussion','ambience']};mixpieces=[];rhythm=[];start=0
for i,name in enumerate(names):
 bpm=[84,96,108][i//4];beat=60000/bpm;dur=round(8*beat);length=round(dur*sr/1000);a={k:np.zeros(length) for k in stems};notes=[(2,i%4,'tap',2),(2.5,(i+1)%4,'tap',2.5),(3,(i+2)%4,'hold',5),(6.0,(i+3)%4,'phrase',6.0)];midi=[69,72,74,76,79,81,84];
 def tone(arr,b,f,sec,vol,decay=3):
  x=round(b*beat*sr/1000);n=min(len(arr)-x,round(sec*sr)); t=np.arange(n)/sr;arr[x:x+n]+=vol*(np.sin(2*np.pi*f*t)+.21*np.sin(2*np.pi*2.016*f*t))*np.minimum(t/.012,1)*np.exp(-t*decay/sec)
 for j,(b,l,k,e) in enumerate(notes):tone(a['melody'],b,440*2**((midi[(i+j*2)%len(midi)]-69)/12),min(1.6,max(.3,(e-b)*beat/1000+.05)),.22)
 for b in [0,1,2,2.5,3,4,5,6]:tone(a['percussion'],b,1180 if b<2 else 195,.13,.115 if b<2 else .092,5)
 t=np.arange(length)/sr;a['ambience']=(np.sin(2*np.pi*110*t)+.32*np.sin(2*np.pi*164.8*t))*.026*np.sin(np.pi*t/(length/sr))**2
 for k,v in a.items():stems[k].append(v)
 x=sum(a.values());mixpieces.append(x); y=x.copy()
 for b in [2,3,4,5,6]:tone(y,b,57,.22,.18,4)
 rhythm.append(y);p={'id':f'p{i+1:02}','title':name,'bpm':bpm,'startMs':start,'endMs':start+dur,'durationMs':dur,'countInMs':round(2*beat),'lookWindowMs':[round(6.23*beat),round(7.85*beat)],'hint':hints[i],'topicLine':words[i],'audio':f'audio/practice/p{i+1:02}.wav','events':{}}
 for diff in charts:
  rows=list(notes)
  if diff=='easy':rows.pop(1)
  if diff=='hard':rows.extend([(2.5,(i+3)%4,'chord',2.5),(4,(i+1)%4,'tap',4)])
  rows=sorted(rows);local=[{'id':f'p{i+1:02}-{j}','lane':l,'kind':k,'atMs':round(b*beat),'endMs':round(e*beat),'phrase':p['id']} for j,(b,l,k,e) in enumerate(rows)];p['events'][diff]=local;charts[diff].extend({**v,'atMs':v['atMs']+start,'endMs':v['endMs']+start} for v in local)
 p['cueTimeline']=[{'atMs':round(z*beat),'event':k} for z,k in [(1.68,'prepare'),(3,'open'),(3.35,'hold'),(4.72,'pre_release'),(5,'release'),(6,'finale')]];p['demoInput']=[{'id':v['id'],'lane':v['lane'],'downMs':v['atMs'],'upMs':v['endMs'] if v['kind']=='hold' else v['atMs']+65} for v in p['events']['normal']];phrases.append(p);wav(p['audio'],x);start+=dur
for k,v in stems.items():wav(f'audio/stem-{k}.wav',np.concatenate(v))
for k,v in [('master',mixpieces),('rhythm',rhythm)]:
 wav(f'audio/{k}.wav',np.concatenate(v));subprocess.run(['ffmpeg','-loglevel','error','-y','-i',str(r/f'audio/{k}.wav'),'-b:a','112k',str(r/f'audio/{k}.mp3')],check=True)
for i in range(4):
 if i==0:break
# A 22.86-second signature medley: original audio slices and score offsets align sample-by-sample.
chosen=phrases[:4];wav('audio/signature.wav',np.concatenate(mixpieces[:4]));put('data/signature.json',{'audio':'audio/signature.wav','durationMs':chosen[-1]['endMs'],'phrases':[p['id'] for p in chosen],'events':[v for v in charts['normal'] if v['phrase'] in [p['id'] for p in chosen]],'note':'Signature medley of four playable practice phrases; original synthetic instrumental.'})
for k,v in charts.items():put(f'data/chart-{k}.json',{'version':'zsyx-material-1','audio':'audio/master.wav','durationMs':start,'noteEvents':v})
rhythm_chart=[]
for p in phrases:
 rhythm_chart.extend({**n,'atMs':n['atMs']+p['startMs'],'endMs':n['endMs']+p['startMs']} for n in p['events']['normal']);b=60000/p['bpm'];rhythm_chart.append({'id':p['id']+'-rhythm','lane':(len(rhythm_chart)+1)%4,'kind':'heavy','atMs':p['startMs']+round(4*b),'endMs':p['startMs']+round(4*b),'phrase':p['id']})
put('data/chart-rhythm.json',{'version':'zsyx-material-1-rhythm','audio':'audio/rhythm.wav','noteEvents':sorted(rhythm_chart,key=lambda x:x['atMs'])})
put('data/challenge.json',{'id':'fixed-12-v1','phrase':'p12','audio':phrases[-1]['audio'],'difficulty':'hard','assist':False,'events':phrases[-1]['events']['hard'],'badge':'固定配置 · 108 BPM · 无辅助'})
put('data/phrases.json',phrases);put('data/routes.json',route);put('data/feedback.json',{'priority':['input','lane','stage','audio'],'defaultMode':'normal','events':{k:{'sound':f'audio/{v}.wav','gain':g,'ms':dur,'texture':f'ui/{tex}.webp','reduced':'static local shape and text','motion':m} for k,v,g,dur,tex,m in [('tap','tap',.28,155,'tap','left_tap'),('heavy','heavy',.38,240,'heavy','heavy'),('chord','chord',.33,220,'chord','open'),('hold','hold',.26,220,'hold','hold'),('release','release',.31,300,'hold','release'),('phrase','phrase',.38,570,'phrase','finale'),('miss','miss',.15,190,'tap','recover'),('rescue','rescue',.24,290,'light','recover')]}})
D={'phrases':phrases,'routes':route,'motion':json.loads((r/'motion/manifest.json').read_text()),'feedback':json.loads((r/'data/feedback.json').read_text()),'signature':json.loads((r/'data/signature.json').read_text())};(r/'data/content.js').write_text('const DATA='+json.dumps(D,ensure_ascii=False,separators=(',',':'))+';',encoding='utf8');print(start,len(rhythm_chart),[len(v) for v in charts.values()])
