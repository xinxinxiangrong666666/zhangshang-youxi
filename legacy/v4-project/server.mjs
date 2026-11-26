import http from 'node:http';import fs from 'node:fs';
const page=fs.readFileSync(new URL('./dist/index.html',import.meta.url));const buckets=new Map();
function json(res,status,data){res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(data));}
http.createServer(async(req,res)=>{
 if(req.url==='/api/dialogue'&&req.method==='POST'){
  const ip=req.socket.remoteAddress,t=Date.now(),b=buckets.get(ip)||{at:t,n:0};if(t-b.at>60000){b.at=t;b.n=0;}b.n++;buckets.set(ip,b);if(buckets.size>1000)buckets.delete(buckets.keys().next().value);if(b.n>20){json(res,429,{error:'rate limit'});return;}
  let body='';try{for await(const chunk of req){body+=chunk;if(body.length>8000){json(res,413,{error:'too large'});return;}}const q=JSON.parse(body),fallback=String(q.fallback||'').slice(0,240);if(!process.env.MODEL_URL||!process.env.MODEL_NAME){json(res,200,{text:fallback,ai:false});return;}
   const response=await fetch(process.env.MODEL_URL,{method:'POST',signal:AbortSignal.timeout(3500),headers:{'Content-Type':'application/json',...(process.env.MODEL_KEY?{Authorization:'Bearer '+process.env.MODEL_KEY}:{})},body:JSON.stringify({model:process.env.MODEL_NAME,max_tokens:120,messages:[{role:'system',content:'You write concise Chinese dialogue for a fictional opera troupe story. Reply with one line under 70 Chinese characters. Preserve the provided story outcome; do not add new events or change rules.'},{role:'user',content:JSON.stringify({scene:String(q.scene||'').slice(0,80),choice:String(q.choice||'').slice(0,120),trust:Number(q.trust)||0,original:fallback})}]})});if(!response.ok)throw Error('upstream');const j=await response.json(),text=String(j?.choices?.[0]?.message?.content||'').trim().slice(0,180);json(res,200,{text:text||fallback,ai:!!text});
  }catch{json(res,200,{ai:false});}return;
 }
 if(req.method!=='GET'&&req.method!=='HEAD'){res.writeHead(405);res.end();return;}res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});res.end(req.method==='HEAD'?'':page);
}).listen(Number(process.env.PORT)||8080,'0.0.0.0',()=>console.log('Game: http://localhost:'+(process.env.PORT||8080)));
