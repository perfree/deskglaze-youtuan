// node tools/preview-skins.mjs [path] · offline comparison, no host or network required.
import fs from 'node:fs';
import path from 'node:path';
const root=path.resolve(import.meta.dirname,'..');
const clips=JSON.parse(fs.readFileSync(path.join(root,'clips.json')));
const looks=[['cat',4],['midnight',6],['fox',6]].map(([key,n])=>({
  n,files:Array.from({length:Math.ceil(104/(n*n))},(_,i)=>
    'data:image/png;base64,'+fs.readFileSync(path.join(root,key+i+'.png')).toString('base64'))
}));
const labels={idle:'待机',blink:'眨眼',tail:'摇尾巴',wave:'挥爪',peekaboo:'捂眼偷看',doze:'打哈欠',sleep:'熟睡',wake:'睡醒',run_left:'向左跑',run_right:'向右跑',jump:'跳跃',pickup:'拎起',drag:'悬空摆动',land:'落地',listen:'听歌',groove:'跟拍摇摆'};
for(const [edge,side] of Object.entries({top:'上',left:'左',right:'右',bottom:'下'})){
  for(const [phase,verb] of Object.entries({show:'探出',peek:'张望',hide:'藏起'}))labels[phase+'_'+edge]=side+'沿'+verb;
}
const html=`<!DOCTYPE html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>釉团 · 全动作预览</title>
<style>
*{box-sizing:border-box}body{--bg:#f2f5fa;--paper:#fff;--ink:#202a42;--line:#d5ddeb;--muted:#5a6983;margin:0;background:var(--bg);color:var(--ink);font:15px/1.5 "Microsoft YaHei UI",sans-serif}
body.dark{--bg:#141824;--paper:#222939;--ink:#edf4ff;--muted:#c1cee4;--line:#3a485d}
main{max-width:940px;margin:auto;padding:6vh 20px}header,nav,footer{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap}
h1{font-size:26px;margin:0}small,footer{color:var(--muted);font-size:13px}
section{display:grid;grid-template-columns:repeat(3,1fr);margin:22px 0 16px;background:var(--paper);border-radius:20px;overflow:hidden;border:1px solid var(--line)}article{text-align:center;padding-bottom:18px}article+article{border-left:1px solid var(--line)}canvas{display:block;width:100%;height:auto}
button{font:inherit;color:inherit;padding:7px 14px;border-radius:11px;background:var(--paper);border:1px solid var(--line);cursor:pointer}
button:hover{border-color:#6788fb}button[aria-pressed=true]{background:#4966d7;color:white;border-color:#4966d7}
#list{display:flex;flex-wrap:wrap;gap:8px;margin:22px 0}input{flex:1;min-width:100px;accent-color:#4966d7}#frame{min-width:88px;text-align:right;font-variant-numeric:tabular-nums}
@media(max-width:560px){main{padding:20px 10px}h1{font-size:20px}button{padding:6px 9px}article{font-size:13px}#list{gap:6px}}
</style>
<main><header><div><small>DESKGLAZE · YOUTUAN</small><h1>釉团 · 全动作预览</h1></div><button id="theme">深色背景</button></header>
<section><article><canvas width="520" height="510"></canvas>原味釉团</article><article><canvas width="520" height="510"></canvas>墨夜黑猫</article><article><canvas width="520" height="510"></canvas>赤焰小狐</article></section>
<nav><button id="play">暂停</button><button id="next">下一帧</button><input aria-label="动作进度" type="range" id="time" min="0" value="0"><span id="frame"></span></nav>
<div id="list"></div><footer>三款外观同步循环播放同一段动作。暂停后可拖动进度条或逐帧查看。</footer></main>
<script>
const clips=${JSON.stringify(clips)},labels=${JSON.stringify(labels)},looks=${JSON.stringify(looks)};
const $=q=>document.querySelector(q),ctx=[...document.querySelectorAll('canvas')].map(c=>c.getContext('2d'));
let key='wave',t=0,total=1,playing=true,last=performance.now(),index=0;
function draw(){
  const clip=clips[key];let r=t;index=0;
  while(index<clip.frames.length-1 && r>=clip.frames[index][1])r-=clip.frames[index++][1];
  const id=clip.frames[index][0];
  $('#frame').textContent=(index+1)+' / '+clip.frames.length+' 帧';$('#time').value=Math.floor(t);
  ctx.forEach((g,i)=>{
    const {n,files}=looks[i],sheet=files[Math.floor(id/(n*n))];
    const x=id%n*224,y=Math.floor(id/n)%n*224;
    const edge=/^(show|hide|peek)_/.test(key),held=key==='pickup'||key==='drag';
    let l=edge||held?68:260-clip.anchor[0]*1.2,top=edge?65:held?24:456-clip.anchor[1]*1.2;
    if(key==='jump'){const k=Math.min(1,Math.max(0,(t-305)/510));top-=320*k*(1-k)}
    if(key==='land')top-=78*Math.max(0,1-t/205);
    if(key==='groove')top-=22*Math.sin(t*Math.PI/370)**2;
    g.clearRect(0,0,520,510);g.imageSmoothingQuality='high';
    if(edge){
      g.fillStyle=getComputedStyle(document.body).getPropertyValue('--line');
      if(key.endsWith('_top')||key.endsWith('_bottom'))g.fillRect(38,top+clip.anchor[1]*1.2,444,4);
      else g.fillRect(l+clip.anchor[0]*1.2,44,4,426);
    }
    g.drawImage(sheet,x,y,224,224,Math.round(l),Math.round(top),384,384);
  })
}
function play(v){playing=v;last=performance.now();$('#play').textContent=v?'暂停':'播放'}
function choose(k){
  key=k;total=clips[k].frames.reduce((a,b)=>a+b[1],0);t=0;$('#time').max=total-1;
  for(const b of $('#list').children)b.setAttribute('aria-pressed',String(b.dataset.key===k));
  play(true);draw();
}
for(const [k,label] of Object.entries(labels)){
  const b=document.createElement('button');b.textContent=label;b.dataset.key=k;b.onclick=()=>choose(k);$('#list').append(b)
}
$('#theme').onclick=()=>{$('#theme').textContent=document.body.classList.toggle('dark')?'浅色背景':'深色背景';draw()};
$('#play').onclick=()=>play(!playing);
$('#time').oninput=()=>{play(false);t=+$('#time').value;draw()};
$('#next').onclick=()=>{play(false);t=clips[key].frames.slice(0,index+1).reduce((a,b)=>a+b[1],0)%total;draw()};
function loop(now){if(playing&&now-last>=16){t=(t+now-last)%total;last=now;draw()}requestAnimationFrame(loop)}
Promise.all(looks.flatMap(look=>look.files.map(async(src,i)=>{
 const im=new Image;im.src=src;await im.decode();look.files[i]=im;
}))).then(()=>{choose('wave');window.ready=true;requestAnimationFrame(loop)});
</script></html>`;
fs.writeFileSync(process.argv[2]||'dist-skins.html',html);
