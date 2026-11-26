from pathlib import Path
from PIL import Image,ImageOps
import numpy as np
from scipy import ndimage
import json,shutil,hashlib
R=Path(__file__).resolve().parents[1];BASE=R/'source_atlases';manifest=[]
THEMES={'jade':{'name':'玉色牡丹','hue':.43,'stage':(1.02,1.0,.96)},'cinnabar':{'name':'朱砂夜宴','hue':.985,'stage':(1.05,.82,.73)},'indigo':{'name':'靛蓝月台','hue':.64,'stage':(.70,.80,1.02)}}
SOURCES={k:k+'.png' for k in ['poses_classic','poses_extended','poses_new','expressions','npc','stage','cards']}

def isolate(n,grid=False):
 im=Image.open(BASE/n).convert('RGBA');a=np.array(im);labels,num=ndimage.label(a[:,:,3]>100);objs=[]
 for k,sl in enumerate(ndimage.find_objects(labels),1):
  if sl and np.count_nonzero(labels[sl]==k)>9000:objs.append((sl,k))
 objs.sort(key=lambda v:((v[0][0].start//500) if grid else 0,v[0][1].start))
 cores=np.zeros(labels.shape,np.int16)
 for i,(_,k) in enumerate(objs):cores[labels==k]=i+1
 _,idx=ndimage.distance_transform_edt(cores==0,return_indices=True);assigned=cores[idx[0],idx[1]];out=[]
 for i,(sl,k) in enumerate(objs):
  b=a.copy();b[assigned!=i+1]=0;b[b[:,:,3]<22]=0;b[:,:,3]=np.minimum(255,b[:,:,3].astype(float)*255/254).astype('uint8');yy,xx=np.where(cores==i+1);box=(max(0,int(xx.min())-6),max(0,int(yy.min())-6),min(a.shape[1],int(xx.max())+7),min(a.shape[0],int(yy.max())+7));out.append((Image.fromarray(b).crop(box),box))
 return out
poses=[]
for key in ['poses_classic','poses_extended','poses_new']:
 for i,(im,box) in enumerate(isolate(SOURCES[key],key=='poses_new')):
  # Keep whole silhouette, use feet as a shared pivot; no synthetic in-between frames.
  arr=np.array(im);yy,xx=np.where(arr[:,:,3]>100);bottom=int(yy.max());cx=float(np.median(xx[yy>bottom-max(15,im.height*.13)]));scale=min(650/im.height,680/im.width);im=im.resize((round(im.width*scale),round(im.height*scale)),Image.Resampling.LANCZOS);out=Image.new('RGBA',(768,768));x=round(384-cx*scale);y=round(740-bottom*scale);out.alpha_composite(im,(x,y));poses.append((out,key,i,box))
assert len(poses)==14
faces=isolate(SOURCES['expressions']);npcs=isolate(SOURCES['npc']);assert len(faces)==4 and len(npcs)==2
pose_names=['idle','prepare','sleeve_arc','finale','open_low','extend_front','overhead_alt','bow','rest_new','raise_new','open_new','overhead_new','gather_new','bow_new']
face_names=['neutral','smile','surprise','determined'];card_names=['phrase','sleeve','finale','rescue','focus','encore']
# Selective recolor only the saturated blue/teal cloth and headdress. Skin/white/gold remain unchanged.
def recolor(im,theme):
 if theme=='jade':return im.copy()
 a=np.array(im.convert('RGBA'));rgb=Image.fromarray(a[:,:,:3]).convert('HSV');hsv=np.array(rgb);h=hsv[:,:,0]/255;s=hsv[:,:,1]/255;mask=(h>.36)&(h<.72)&(s>.16)&(a[:,:,3]>0);target=THEMES[theme]['hue'];newh=(target+(h-.52)*.23)%1;hsv[:,:,0][mask]=(newh[mask]*255).astype('uint8');hsv[:,:,1][mask]=np.clip(hsv[:,:,1][mask]*.92,0,255).astype('uint8');b=np.array(Image.fromarray(hsv,'HSV').convert('RGB'));return Image.fromarray(np.dstack([b,a[:,:,3]]),'RGBA')
def add(im,rel,kind,theme,source,derivation,logical,alpha=True,extra=None):
 p=R/rel;p.parent.mkdir(parents=True,exist_ok=True)
 if p.suffix=='.webp':im.save(p,quality=88,method=2)
 else:im.save(p,compress_level=4)
 entry={'id':logical,'path':rel,'category':kind,'theme':theme,'width':im.width,'height':im.height,'alpha':alpha,'source':source,'derivation':derivation,'bytes':p.stat().st_size,'sha256':hashlib.sha256(p.read_bytes()).hexdigest()}
 if extra:entry.update(extra)
 manifest.append(entry)
for theme in THEMES:
 prefix=f'themes/{theme}';frames=[]
 for i,(im,key,srcidx,box) in enumerate(poses):
  im=recolor(im,theme);frames.append(im)
  extra={'pivot':[.5,740/768],'pose':pose_names[i],'source_crop':list(box),'native_source':'new_generation' if key=='poses_new' else 'prior_conversation','not_skeletal_animation':True}
  for fmt,size in [('png',768),('webp',384)]:add(im if size==768 else im.resize((size,size),Image.Resampling.LANCZOS),f'{prefix}/characters/poses/{i:02d}_{pose_names[i]}.{fmt}','pose',theme,key,'alpha isolation + pivot alignment'+(' + selective recolor' if theme!='jade' else ''),f'{theme}.pose.{i:02d}',extra=extra)
 # A key-pose atlas; not a continuous animation strip.
 atlas=Image.new('RGBA',(7*384,2*384));rects=[]
 for i,im in enumerate(frames):atlas.alpha_composite(im.resize((384,384),Image.Resampling.LANCZOS),((i%7)*384,(i//7)*384));rects.append({'id':pose_names[i],'frame':{'x':(i%7)*384,'y':(i//7)*384,'w':384,'h':384},'pivot':{'x':.5,'y':740/768}})
 add(atlas,f'{prefix}/characters/pose_atlas.webp','atlas',theme,'all pose sources','key-pose atlas, no interpolated frames',f'{theme}.atlas')
 (R/f'{prefix}/characters/pose_atlas.json').write_text(json.dumps({'image':'pose_atlas.webp','frames':rects,'note':'14 distinct key poses, not 14 continuous animation frames'},indent=2),encoding='utf8')
 for i,(im,box) in enumerate(faces):
  im=ImageOps.contain(recolor(im,theme),(480,640),Image.Resampling.LANCZOS);out=Image.new('RGBA',(512,672));out.alpha_composite(im,((512-im.width)//2,672-im.height))
  for fmt,size in [('png',None),('webp',(256,336))]:add(out if size is None else out.resize(size,Image.Resampling.LANCZOS),f'{prefix}/characters/expressions/{face_names[i]}.{fmt}','expression',theme,'expressions','prior portrait isolated'+(' + selective recolor' if theme!='jade' else ''),f'{theme}.face.{face_names[i]}')
 for i,(im,box) in enumerate(npcs):
  im=ImageOps.contain(recolor(im,theme),(500,620),Image.Resampling.LANCZOS);out=Image.new('RGBA',(512,640));out.alpha_composite(im,((512-im.width)//2,640-im.height));add(out,f'{prefix}/characters/npc/{["sister","troupe_master"][i]}.png','npc',theme,'npc','prior character isolated'+(' + selective recolor' if theme!='jade' else ''),f'{theme}.npc.{i}')
 card=Image.open(BASE/SOURCES['cards']).convert('RGB');w,h=card.size
 for i,name in enumerate(card_names):
  im=card.crop((i%3*w//3,i//3*h//2,(i%3+1)*w//3,(i//3+1)*h//2)).resize((512,512),Image.Resampling.LANCZOS);im=recolor(im.convert('RGBA'),theme).convert('RGB')
  for fmt,size in [('png',512),('webp',256)]:add(im if size==512 else im.resize((size,size),Image.Resampling.LANCZOS),f'{prefix}/cards/{name}.{fmt}','card',theme,'cards','prior card art crop'+(' + selective recolor' if theme!='jade' else ''),f'{theme}.card.{name}',False)
 stage=Image.open(BASE/SOURCES['stage']).convert('RGB');arr=np.array(stage).astype(float);arr*=np.array(THEMES[theme]['stage']);stage=Image.fromarray(np.clip(arr,0,255).astype('uint8'))
 # One scene, four layout crops, explicitly not four independent environments.
 scene_variants={'wide':stage,'portrait':ImageOps.fit(stage,(720,1280),centering=(.5,.5)),'backdrop_detail':stage.crop((240,180,1296,730)).resize((1152,600),Image.Resampling.LANCZOS),'floor_detail':stage.crop((0,780,1536,1024)).resize((1536,256),Image.Resampling.LANCZOS)}
 for name,im in scene_variants.items():
  for fmt in ['png','webp']:add(im,f'{prefix}/scenes/stage_{name}.{fmt}','scene',theme,'stage','same stage: '+name+' crop + color grade',f'{theme}.scene.{name}',False,{'independent_scene':False})
 (R/f'{prefix}/theme.json').write_text(json.dumps({'id':theme,**THEMES[theme],'palette_derivative':theme!='jade','notes':'Three coordinated palette collections, not three independently drawn casts or locations.'},ensure_ascii=False,indent=2),encoding='utf8')
(R/'image-manifest.json').write_text(json.dumps(manifest,ensure_ascii=False,indent=2),encoding='utf8')
(R/'themes.json').write_text(json.dumps(THEMES,ensure_ascii=False,indent=2),encoding='utf8')
print('Image files:',len(manifest),'logical images:',len(set(e['id'] for e in manifest)))
print('Per-theme poses:',len(poses),'expressions:',len(faces),'NPCs:',len(npcs),'cards:',len(card_names),'scene layouts:',4)
