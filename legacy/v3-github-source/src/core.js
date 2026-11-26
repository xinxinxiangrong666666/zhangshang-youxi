'use strict';
const VERSION='3.0.0',RULE='zsyx3-phrase1';
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
function makeChart(song,diff='normal',encore=false){
 let notes=[],id=0;const spb=60/song.bpm;
 song.events.forEach((e,k)=>{if(diff==='easy'&&e.b%1!==0)return;const lane=(e.d+e.p)%4,hold=e.dur>=2;notes.push({id:id++,t:e.b*spb,end:(e.b+(hold?e.dur*.9:0))*spb,lane,kind:e.end?'cheng':hold?'hold':e.b%4===2?'heavy':'tap',release:hold&&diff!=='easy',p:e.p,head:null,tail:null,done:false,holding:false});if(diff==='hard'&&e.end)notes.push({id:id++,t:e.b*spb,end:e.b*spb,lane:(lane+2)%4,kind:'heavy',release:false,p:e.p,head:null,tail:null,done:false,holding:false});});
 // Encore uses a pre-authored rhythmic variation of the existing final phrase, never adds random timing.
 if(encore){const extra=[];for(let n of notes){if(n.p===3&&n.kind!=='hold'&&n.kind!=='cheng'&&Math.abs(n.t/spb-Math.round(n.t/spb))<.01&&!notes.some(m=>m!==n&&Math.abs(m.t-n.t)<.01)){n.kind='heavy';extra.push({...n,id:id++,lane:(n.lane+2)%4});}}notes.push(...extra);}
 notes.sort((a,b)=>a.t-b.t||((a.kind==='cheng')-(b.kind==='cheng')));notes.forEach((n,i)=>n.id=i);
 return {notes,nodes:notes.reduce((s,n)=>s+(n.kind==='hold'?2:1),0),length:song.length,spb};
}
function newStats(){return {sum:0,count:0,perfect:0,great:0,good:0,miss:0,combo:0,maxCombo:0,heat:45,marks:0,build:0,phrases:0,offsets:[]};}
const VALUES={perfect:1,great:.78,good:.48,miss:0};
function judge(dt,assist=false){const d=Math.abs(dt);return d<=.06?'perfect':d<=.105?'great':d<=(assist?.21:.155)?'good':'miss';}
function score(s){return {accuracy:s.count?100*s.sum/s.count:0,score:s.count?Math.round(1e6*s.sum/s.count):0};}
function rng(seed){return()=>{seed|=0;seed=seed+0x6d2b79f5|0;let t=Math.imul(seed^seed>>>15,1|seed);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;};}
const CARDS=[
{id:'phrase',name:'一气呵成',route:'成句流',desc:'完整成句获得1枚印记；每句都值得认真收尾。'},
{id:'sleeve',name:'袖里乾坤',route:'水袖流',desc:'长按首尾均为精准或漂亮，获得1枚印记。'},
{id:'finale',name:'压轴登场',route:'压轴流',desc:'每折最后成势时消耗印记，每枚获得400构筑分。'},
{id:'rescue',name:'圆场有方',route:'救场辅助',desc:'本折首次失误后，下次完整成句额外恢复15热度。'},
{id:'focus',name:'凝神听拍',route:'成句流',desc:'每句首个精准获得80构筑分，不改变判定窗口。'},
{id:'encore',name:'再接一折',route:'压轴流',desc:'下一折最后一句升级为双指重拍挑战，全句无失误获得800构筑分。'}];
function offers(seed,round,owned){let a=CARDS.filter(c=>!owned.includes(c.id)||c.id==='encore'),r=rng(seed+round*12345);for(let i=a.length-1;i>0;i--){let j=Math.floor(r()*(i+1));[a[i],a[j]]=[a[j],a[i]];}return a.slice(0,3);}
const EVENTS=[
{title:'序 · 开锣之前',who:'sister',text:'梅园戏台今夜演原创小戏《月下折梅》。师姐嗓音沙哑，班主望向刚入班半年的你：这一折，谁来接？',choices:[['我来接，师姐在侧幕帮我提着。','主动担当 · 信任增加',2,1],['陪师姐再走一遍，再一起上台。','共同排练 · 信任增加',1,0],['听班主安排，我先做好自己的事。','听从安排 · 保持距离',-1,1]]},
{title:'幕间 · 水袖去了哪里',who:'sister',text:'第一折落幕，备用水袖不见了。有人说看见师姐拿着它去了后院。你会怎样做？',choices:[['当面问师姐，先听她解释。','坦诚沟通',2,0],['直接告诉班主，请班主处理。','交给班主 · 信任受损',-2,1],['先用旧水袖，演完再问。','不耽误演出',0,0]]},
{title:'压轴之前 · 最后一场琴',who:'master',text:'班主告诉你：今晚操琴的许先生，演完这一场便要封琴。压轴这一折，怎么演？',choices:[['请许先生先独奏，我以身段相和。','让出光彩',1,2],['照常演完，稳稳当当交出这一折。','稳妥完成',0,0],['把唱还给师姐，我来做身段。','需要信任 ≥ 2',3,1]]}];
function ending(st){return st.trust>=4&&st.boss>=2?'full':st.trust<=0?'side':'rush';}
const ENDINGS={full:['并肩谢幕','大幕缓缓落下。师姐与你并肩，班主把下一场戏单交到你手里。今晚留下的，不只有掌声，还有重新建立的信任。'],rush:['救场谢幕','戏终于演完了。侧幕的同伴向你点头，班主说：救下来了，往后的路还长。'],side:['侧幕谢幕','压轴由同伴接演，你在侧幕帮衬。戏班靠的不只是一个人的功夫，这一晚的选择，会留在下一场戏里。']};
