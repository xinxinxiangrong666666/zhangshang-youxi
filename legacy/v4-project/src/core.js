
'use strict';
const VERSION='4.0.0',RULE='last-playbill-4';
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const VALUE={perfect:1,great:.78,good:.45,miss:0};
function judge(dt,assist=false){let d=Math.abs(dt);return d<=.06?'perfect':d<=.105?'great':d<=(assist?.205:.155)?'good':'miss';}
function freshStats(){return {sum:0,count:0,perfect:0,great:0,good:0,miss:0,combo:0,maxCombo:0,heat:45,marks:0,build:0,phrases:0,charge:0,offsets:[]};}
function technical(s){return {score:s.count?Math.round(s.sum/s.count*1e6):0,accuracy:s.count?s.sum/s.count*100:0};}
function chart(song,diff='normal',challenge=false){let notes=[],spb=60/song.bpm;
 for(const e of song.events){if(diff==='easy'&&e.b%1!==0)continue;let lane=(e.d+e.p)%4,hold=e.du>=2;
  notes.push({t:e.b*spb,end:(e.b+(hold?e.du*.9:0))*spb,lane,kind:e.end?'cheng':hold?'hold':e.b%4===2?'heavy':'tap',release:hold&&diff!=='easy',p:e.p,head:null,tail:null,done:false,holding:false});
  if((diff==='hard'&&e.end)||(challenge&&e.p===3&&!hold&&!e.end&&e.b%1===0))notes.push({t:e.b*spb,end:e.b*spb,lane:(lane+2)%4,kind:'heavy',release:false,p:e.p,head:null,tail:null,done:false,holding:false});
  if(diff==='hard'&&hold)notes.push({t:(e.b+1)*spb,end:(e.b+1)*spb,lane:(lane+2)%4,kind:'tap',release:false,p:e.p,head:null,tail:null,done:false,holding:false});
 }
 notes.sort((a,b)=>a.t-b.t||Number(a.kind==='cheng')-Number(b.kind==='cheng'));notes.forEach((n,i)=>n.id=i);
 return {notes,nodes:notes.reduce((s,n)=>s+(n.kind==='hold'?2:1),0),duration:song.duration,spb};
}
function seeded(a){return()=>{a|=0;a=a+0x6d2b79f5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;};}
const CARDS=[
{id:'phrase',name:'一气呵成',route:'成句',text:'整句无失误，获得1枚演出印记。'},
{id:'sleeve',name:'袖里乾坤',route:'水袖',text:'长按首尾均精准或漂亮，获得1枚印记。'},
{id:'finale',name:'压轴登场',route:'压轴',text:'本折最后成势时消耗印记，每枚奖励400构筑分。'},
{id:'rescue',name:'圆场有方',route:'救场',text:'本折首次失误后，下一完整乐句额外恢复15热度。'},
{id:'focus',name:'凝神听拍',route:'定场',text:'定场状态下完成乐句，额外奖励300构筑分。'},
{id:'encore',name:'再接一折',route:'挑战',text:'下一折最后一句加入双指重拍，无失误奖励800构筑分。'}];
function offers(seed,round,owned){let a=CARDS.filter(c=>!owned.includes(c.id)||c.id==='encore'),r=seeded(seed+round*1877);for(let i=a.length-1;i>0;i--){let j=Math.floor(r()*(i+1));[a[i],a[j]]=[a[j],a[i]];}return a.slice(0,3);}
const CLUES=[
{id:'sleeve',name:'补过的水袖',art:'sleeve',text:'袖口藏着一截新线。师姐拿走水袖，是为了补好脱线的袖口，不是阻止你登台。',short:'水袖被拿走，是为了修补。'},
{id:'bill',name:'戏单背面',art:'encore',text:'班主写着：许先生今晚最后一次操琴。压轴之后，旧戏班将暂停演出。你第一次知道，今晚不只是一次替演。',short:'今晚是许先生最后一次操琴。'},
{id:'gong',name:'侧幕的锣签',art:'rescue',text:'锣签旁夹着师姐的字条：若我接不上，请让阿棠做身段，我在侧幕接锣。她早已给你留了位置。',short:'师姐希望与你共同完成压轴。'}];
function storyState(){return {trust:0,boss:0,courage:0,clues:[],choices:[],route:null,repaired:false};}
const DECISIONS=[
{title:'开锣前 · 谁来接这一折',speaker:'npc1',text:'梅园戏台开演在即。师姐柳云笙嗓音沙哑，班主把戏单递给你。你是替补阿棠，今夜第一次有机会站到台前。',choices:[
{id:'take',text:'我来接。师姐，请在侧幕看着我。',hint:'主动登台 · 信任 +2 / 勇气 +1',trust:2,boss:1,courage:1,face:3,reply:'你接过戏单。师姐替你理好袖口：“锣鼓还在，人就别慌。我在侧幕。”'},
{id:'together',text:'先陪师姐走一遍，再一起想办法。',hint:'共同准备 · 信任 +1',trust:1,boss:0,courage:0,face:1,reply:'你没有急着抢过戏单。师姐轻声说：“那先从收袖走起，咱们一起。”'},
{id:'obey',text:'我听班主安排，先把自己的事做好。',hint:'听从安排 · 信任 -1 / 班主 +1',trust:-1,boss:1,courage:0,face:0,reply:'班主点头，师姐把话咽了回去。第一折仍由你顶上，你们之间却多了一点距离。'}]},
{title:'幕间 · 水袖不见了',speaker:'npc0',text:'第一折落幕，备用水袖不见了。有人说看见师姐拿着它去了后院。你要怎样回应？',choices:[
{id:'ask',text:'拿着找到的线索，当面问师姐。',hint:'坦诚对话 · 信任 +2',trust:2,boss:0,courage:1,face:0,reply:'师姐摊开补好的袖口：“我怕你台上甩脱了，刚缝好。”你们终于把没说出口的话说开。'},
{id:'report',text:'先告诉班主，让班主来处理。',hint:'交给班主 · 信任 -2 / 班主 +1',trust:-2,boss:1,courage:0,face:2,reply:'班主把师姐叫到一旁。事情没有耽误演出，但师姐没有再看你。'},
{id:'hide',text:'不追问，用旧水袖继续演。',hint:'维持演出 · 关系不变',trust:0,boss:0,courage:0,face:3,reply:'你把疑问压在心里。旧水袖还可以用，只是下一次抬手时，你仍会想起这件事。'}]},
{title:'压轴之前 · 这次不按旧戏单走',speaker:'npc1',text:'班主终于承认：许先生演完今晚就封琴，戏班也将暂歇。压轴是最后一次机会。你可以照旧，也可以改写这一晚。',choices:[
{id:'truth',text:'把戏单背面的事说开，请大家共同谢幕。',hint:'需要「戏单背面」与另一条线索 · 公开秘密',trust:1,boss:0,courage:2,face:3,need:s=>s.clues.includes('bill')&&s.clues.length>=2,reply:'你没有替所有人作决定，而是把秘密交还给所有人。班主沉默片刻，亲手拉开了侧幕。'},
{id:'partner',text:'请师姐在侧幕接锣，我来完成身段。',hint:'需要信任 ≥ 2 · 共同完成',trust:2,boss:1,courage:1,face:1,need:s=>s.trust>=2,reply:'师姐握住锣签：“你起势，我接锣。最后这一折，我们一起。”'},
{id:'solo',text:'按原计划，由我独自挑起压轴。',hint:'独立承担 · 勇气 +2 · 压轴双指挑战',trust:0,boss:1,courage:2,face:3,reply:'你把戏单折好，走向上场门。班主没有再叮嘱，舞台上的每一个落点，都要由你自己接住。'},
{id:'yield',text:'把压轴让给前辈，我去侧幕帮衬。',hint:'选择退后 · 不等于失败',trust:1,boss:1,courage:0,face:0,reply:'你退到侧幕，接过道具和锣签。没有站在最亮的地方，也可以把一场戏托住。'}]}
];
function applyDecision(s,i,id){const d=DECISIONS[i]?.choices.find(c=>c.id===id);if(!d||(d.need&&!d.need(s)))return null;s.trust+=d.trust;s.boss+=d.boss;s.courage+=d.courage;s.choices.push({i,id,text:d.text});if(i===2)s.route=id;return d;}
function getEnding(s){return s.route==='truth'?'truth':s.route==='partner'?'partner':s.route==='solo'?'solo':'side';}
const ENDINGS={
truth:{name:'把秘密说开',subtitle:'你改变了整张戏单',face:1,text:'你把最后一场演出的消息告诉了所有人。许先生没有独自收琴，班主、师姐与你共同走到幕前。暂停演出的决定没有被魔法取消，但下一次相聚，终于成了大家共同的约定。'},
partner:{name:'并肩谢幕',subtitle:'你改变了彼此的位置',face:1,text:'你起势，师姐在侧幕接锣。最后一次收袖落定，师姐走到你身旁。你们没有争谁站在正中，而是把这一折完整地交给了台下。'},
solo:{name:'独挑一折',subtitle:'你选择了自己的登台',face:3,text:'压轴由你独自完成。班主把写着你名字的新戏单交给你。掌声属于今晚，也提醒你：下一次登台，仍要自己承担每一个选择。'},
side:{name:'侧幕余光',subtitle:'你选择托住别人的光',face:0,text:'你把压轴留给前辈，自己守在侧幕。谢幕时，你没有站在正中，但台上的每一次顺利转身，都有你在幕后接住。你选择的不是输赢，而是另一种参与。'}};
