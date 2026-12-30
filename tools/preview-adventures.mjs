// node tools/preview-adventures.mjs — 将实际图层指令放到离线浏览器画布，便于逐帧检查道具位置。
import fs from 'node:fs';
import path from 'node:path';
const root=path.resolve(import.meta.dirname,'..');
const read=f=>fs.readFileSync(path.join(root,f),'utf8');
const sheets=Object.fromEntries(fs.readdirSync(root).filter(n=>/^(cat|midnight|fox)\d\.png$/.test(n))
  .map(n=>[n,'data:image/png;base64,'+fs.readFileSync(path.join(root,n)).toString('base64')]));
const page=`<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>釉团 · 奇遇手册</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#fbf6ee;color:#463138;font:15px "Microsoft YaHei UI",sans-serif}
main{max-width:960px;padding:28px 32px;margin:auto}header,nav,.album{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}
header{margin-bottom:20px}h1{font-size:25px;margin:0;letter-spacing:1px}small{display:block;color:#9d7664;font-size:13px;margin-top:6px}
button{cursor:pointer;font:inherit;border:1px solid #ecdcd2;background:#fffcf6;color:inherit;border-radius:24px;padding:8px 15px}
button[aria-pressed=true]{background:#503a45;color:white;border-color:#503a45}
section{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:14px}
article,.album{background:#fffdf9;border-radius:21px;box-shadow:0 3px 0 #eaded2;overflow:hidden;border:1px solid #f0e3d8}
article{text-align:center;padding:2px 0 15px;font-weight:bold}canvas{display:block;width:100%}
article:nth-child(3n+1){background:#ffebe3}article:nth-child(3n+2){background:#e7f3f4}article:nth-child(3n){background:#f0ebfa}
.album{margin-top:18px;padding:12px 24px}.album canvas{width:62px}.album span{display:block;text-align:center;font-size:13px}
@media(max-width:740px){main{padding:18px}section{grid-template-columns:repeat(2,minmax(0,1fr))}nav{gap:4px}button{font-size:13px;padding:6px 9px}}
</style><main><header><div><h1>釉团 · 奇遇手册</h1><small>桌面日常与随身小物</small></div>
<nav><button data-look="cat">原味釉团</button><button data-look="midnight">墨夜黑猫</button><button data-look="fox">赤焰小狐</button><button id="pause">暂停</button></nav></header>
<section></section><div class="album"><b>礼物收藏册</b></div></main>
<script>
window.addEventListener('error',e=>document.querySelector('small').textContent=e.message);
const desk={lang:'zh',settings:{size:138},readText:()=>${JSON.stringify(read('clips.json'))},storage:{get:(k,f)=>f},bar(){},menu(){},panel(){},on(){},layer(k,p){if(p)layers[k]=p;}};
const layers={}, sheets=${JSON.stringify(sheets)};
${read('main.js').replace(/<\/script/gi,'<\\/script')}
function render(ctx,ops,ox=0,oy=0){
 ctx.save();ctx.translate(ox,oy);ctx.lineCap='round';ctx.imageSmoothingQuality='high';
 for(const op of ops){
  const [kind,...p]=op.split(' '), [x,y,w,h,a,b,j]=p.map(Number);
  ctx.beginPath();ctx.fillStyle=ctx.strokeStyle=p.at(-1);
  if(kind==='circle'){ctx.arc(x,y,w,0,Math.PI*2);ctx.fill()}
  if(kind==='rect'){ctx.roundRect(x,y,w,h,a);ctx.fill()}
  if(kind==='line'){ctx.lineWidth=a;ctx.moveTo(x,y);ctx.lineTo(w,h);ctx.stroke()}
  if(kind==='sprite'){
   const im=sheets[p[7]],cw=im.width/a,ch=im.height/b;
   ctx.drawImage(im,j%a*cw,Math.floor(j/a)*ch,cw,ch,x,y,w,h);
  }
 }
 ctx.restore();
}
const board=(parent,w,h)=>{const c=document.createElement('canvas');c.width=w*2;c.height=h*2;parent.append(c);const g=c.getContext('2d');g.scale(2,2);return g};
const cards=[['音乐派对 · 鼓手','listen','drum'],['音乐派对 · 吉他','groove','guitar'],['背包出走','run_left','pack'],['闹别扭','idle','back'],
 ['晚安睡帽','idle','cap'],['做个好梦','sleep','dream'],['被抓包了','blink','oops'],['有礼物给你','wave','gift']].map(([label,clipId,prop])=>{
 const el=document.createElement('article');document.querySelector('section').append(el);
 const g=board(el,212,174);el.append(label);return {g,clipId,prop};
});
for(const [key,label] of goodies){
 const el=document.createElement('span');document.querySelector('.album').append(el);
 const g=board(el,62,62),ops=[];keepsake(ops,key,0,0,62);render(g,ops);el.append(label);
}
let time=0, paused=false, ready=false;
function drawCards(){
 if(!ready)return;
 size=132;screen={w:520,h:420,windows:[]};x=255;y=380;
 for(const {g,clipId,prop} of cards) {
  const c=clips[clipId]; now=time;action=clipId;state=prop==='dream'?'sleep':'rest';
  const id=frameAt(c,now%c.ms).id;
  const left=106-size*c.anchor[0]/320,top=163-size*c.anchor[1]/320;
  g.clearRect(0,0,212,174);
  g.fillStyle='#68484a15';g.beginPath();g.ellipse(106,159,50,6,0,0,Math.PI*2);g.fill();
  render(g,costume(prop,id),left,top);
  if(prop==='dream'||prop==='gift'){
   dream={until:Infinity,index:1};pendingGift=prop==='gift'?2:-1;giftUntil=Infinity;
   tokenFrame='';delete layers.token;drawToken();
   const p=layers.token;if(p)render(g,p.draw,prop==='dream'?111:151,prop==='dream'?1:92);
  }
 }
}
function choose(look){
 desk.settings.skin=look;
 for(const b of document.querySelectorAll('[data-look]'))b.setAttribute('aria-pressed',String(look===b.dataset.look));
 drawCards();
}
for(const b of document.querySelectorAll('[data-look]')) b.onclick=()=>choose(b.dataset.look);
choose(location.hash.slice(1)||'cat');
document.querySelector('#pause').onclick=e=>{paused=!paused;e.target.textContent=paused?'继续':'暂停'};
Promise.all(Object.entries(sheets).map(async([key,data])=>{const img=new Image();await new Promise((resolve,reject)=>{img.onload=resolve;img.onerror=reject;img.src=data});sheets[key]=img})).then(()=>{
 ready=true;drawCards();setInterval(()=>{if(!paused){time+=70;drawCards()}},70);
});
</script></html>`;
const out=path.join(root,'dist','adventures.html');
fs.mkdirSync(path.dirname(out),{recursive:true});fs.writeFileSync(out,page);console.log(out);
