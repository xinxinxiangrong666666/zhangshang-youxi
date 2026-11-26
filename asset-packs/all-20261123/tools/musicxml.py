from pathlib import Path
import json,xml.etree.ElementTree as ET
R=Path(__file__).resolve().parents[1]
steps={0:('C',0),1:('C',1),2:('D',0),3:('D',1),4:('E',0),5:('F',0),6:('F',1),7:('G',0),8:('G',1),9:('A',0),10:('A',1),11:('B',0)}
for p in sorted((R/'audio/music').glob('*.json')):
 score=json.loads(p.read_text());root=ET.Element('score-partwise',version='4.0');work=ET.SubElement(root,'work');ET.SubElement(work,'work-title').text=score['id'];ident=ET.SubElement(root,'identification');ET.SubElement(ident,'creator',type='composer').text='Original procedural instrumental cue';pl=ET.SubElement(root,'part-list');sp=ET.SubElement(pl,'score-part',id='P1');ET.SubElement(sp,'part-name').text='Melody only';part=ET.SubElement(root,'part',id='P1')
 timeline=[];cursor=0
 for e in score['events']:
  start=round(e['beat']*4);dur=round(e['duration_beats']*4)
  if start>cursor:timeline.append((cursor,start-cursor,None))
  timeline.append((start,dur,e['midi']));cursor=start+dur
 if cursor<144:timeline.append((cursor,144-cursor,None))
 measures={}
 for start,dur,midi in timeline:
  remaining=dur;pos=start;first=True
  while remaining:
   bar=pos//16+1;available=16-pos%16;take=min(remaining,available);measures.setdefault(bar,[]).append((take,midi,not first,remaining>take));pos+=take;remaining-=take;first=False
 for bar in range(1,10):
  measure=ET.SubElement(part,'measure',number=str(bar))
  if bar==1:
   at=ET.SubElement(measure,'attributes');ET.SubElement(at,'divisions').text='4';key=ET.SubElement(at,'key');ET.SubElement(key,'fifths').text='3';time=ET.SubElement(at,'time');ET.SubElement(time,'beats').text='4';ET.SubElement(time,'beat-type').text='4';clef=ET.SubElement(at,'clef');ET.SubElement(clef,'sign').text='G';ET.SubElement(clef,'line').text='2';direction=ET.SubElement(measure,'direction',placement='above');dt=ET.SubElement(direction,'direction-type');metro=ET.SubElement(dt,'metronome');ET.SubElement(metro,'beat-unit').text='quarter';ET.SubElement(metro,'per-minute').text=str(score['bpm']);ET.SubElement(direction,'sound',tempo=str(score['bpm']))
  for duration,midi,tie_stop,tie_start in measures.get(bar,[]):
   note=ET.SubElement(measure,'note')
   if midi is None:ET.SubElement(note,'rest')
   else:
    pitch=ET.SubElement(note,'pitch');step,alter=steps[midi%12];ET.SubElement(pitch,'step').text=step
    if alter:ET.SubElement(pitch,'alter').text=str(alter)
    ET.SubElement(pitch,'octave').text=str(midi//12-1)
   ET.SubElement(note,'duration').text=str(duration)
   if midi is not None:
    if tie_stop:ET.SubElement(note,'tie',type='stop')
    if tie_start:ET.SubElement(note,'tie',type='start')
   types={2:'eighth',4:'quarter',8:'half',12:'half',16:'whole'}
   if duration in types:ET.SubElement(note,'type').text=types[duration]
   if duration==12:ET.SubElement(note,'dot')
 ET.indent(root);ET.ElementTree(root).write(p.with_suffix('.musicxml'),encoding='utf-8',xml_declaration=True)
print('Six melody-only MusicXML scores written.')
