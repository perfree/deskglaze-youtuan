// 釉团 · DeskGlaze API 8。所有坐标均为所在屏幕的逻辑像素。
// 三款外观共用 320 坐标系、帧号与动作时序。图集已处理好方向和窗口裁切。
'use strict';
const clips = JSON.parse(desk.readText('clips.json'));
for (const c of Object.values(clips)) c.ms = c.frames.reduce((sum, f) => sum + f[1], 0);
const tr = (zh, en) => desk.lang === 'zh' ? zh : en;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const random = (a, b) => a + Math.random() * (b-a);
const pick = xs => xs[Math.floor(random(0, xs.length))];
const enabled = key => String(desk.settings[key] ?? 1) !== '0';
const energy = () => clamp(+desk.settings.energy || 1, 0.5, 1.8);
const lively = () => energy()>=1.35;
const rounded = x => Math.round(x * 10) / 10;
// 外观只从固定列表取值，任何设置或聊天内容都不能成为资源路径。
const skins=[
  {id:'cat',grid:4,name:tr('原味釉团','Classic'),species:'小猫',voice:'gentle',
    paw:['#AD6D55','#FFF0DA','#F49F91','#EE8E8C'],
    bubble:['#FFFCF4','#794D45','#E37775','#D7987E','#FFE7DA','#FCECE3','#563832'],
    notes:['#27B9C0','#FF9A49','#E06BAD','#9D8DF0','#FFB522']},
  {id:'midnight',grid:6,name:tr('墨夜黑猫','Midnight'),species:'黑猫',voice:'aloof',
    paw:['#8289AE','#25253B','#B19AD3','#CDBAEF'],
    bubble:['#F4F7FF','#33416B','#596ED7','#8292C5','#DBE5FF','#E6EDFF','#232D51'],
    notes:['#2FC9F0','#7E91FF','#A68AE7','#3D9DED','#F7BB50']},
  {id:'fox',grid:6,name:tr('赤焰小狐','Ember'),species:'小狐狸',voice:'playful',
    paw:['#DE8449','#412D2A','#FFB195','#F99778'],
    bubble:['#FFFBF1','#70422F','#CA5A27','#E6A164','#FFE3C7','#FCEBD9','#513327'],
    notes:['#F67235','#FFAA3F','#4CB39A','#F26950','#F9BB37']}
];
const skin=()=>skins.find(s=>s.id===desk.settings.skin) || skins[0];
function sprite(id,x,y,size,look=skin()) {
  const n=look.grid,count=n*n;
  return ['sprite',x,y,size,size,n,n,id%count,look.id+Math.floor(id/count)+'.png'].join(' ');
}
const intersects = (a,b) => a.x < b.x+b.w && b.x < a.x+a.w && a.y < b.y+b.h && b.y < a.y+a.h;
function frameAt(clip, elapsed) {
  let t = clip.loop ? elapsed % clip.ms : Math.min(clip.ms-1, elapsed);
  for (const [id, ms] of clip.frames) {
    if (t < ms) return {id, delay:ms-t};
    t -= ms;
  }
  return {id:clip.frames[0][0], delay:30};
}

// wanted 是本次活动的目标屏，kept 是主人选的常驻屏。拔掉后先回主位，插回后恢复。
let displays=[], kept=String(desk.storage.get('screen','') || ''), wanted=kept;
const screenOf = id => displays.find(v=>v.id===id);
function onDisplay(patch) {
  return patch && screen?.id ? {...patch,screen:screen.id} : patch;
}
function paint(name,patch) { desk.layer(name,onDisplay(patch)); }
function rememberScreen() {
  if (!screen.id) return;
  wanted=screen.home?'':screen.id;
  if (wanted!==kept) desk.storage.set('screen',kept=wanted);
  nextCross=now+Math.max(65000,75000/energy());
}
function changeScreen(target,dragging=false) {
  interaction++;
  if (!dragging) {
    erase();
    grab=game=visit=perch=null;
  } else {
    // 保留正在捕获鼠标的 HWND，图层随下一帧一起迁移。
    hidePaw();hideYarn();hideButterfly();clearEffects();hush();
  }
  screen=target;
  size=desktopSize();
  layoutRevision++;
  dockHint=lastPoked=gaze=lastTap=null;
  lastPos=lastPic='';
  if (!dragging) {
    sit(null,screen.w*.76);
    if (!sleepy()) relax(1900);
  }
}
let screen = null, now = Date.now(), tickId, size = 128, x = 0, y = 0;
let state = 'rest', action = 'idle', began = now, end = now, bubble = null;
let perch = null, game = null, grab = null, movement = null, lastPic = '', lastPos = '';
let hits = Number(desk.storage.get('found', 0)) || 0;
let pats = Number(desk.storage.get('pats', 0)) || 0;
let panelOpen = false, panelKey = '', quiet = false, restUntil = 0, autoSeekAt = now + 28000;
let napUntil = 0, napKind = '';
let visit=null, nextVisit=now+random(22000,40000)/energy(), playing=false;
let gaze=null, nextStroke=0, nextWheel=0;
let held=false;
let chase=null, nextHunt=now+6800, nextPounce=0, nextDance=0, lastTrick='';
let previousEnergy=energy();

function animate(mode, key, duration = clips[key].ms) {
  dockTrip=journey=null;
  chase=null;
  state = mode;
  action = key;
  began = now;
  end = now + duration;
  movement = null;
}
function relax(ms = lively()?random(720,1950):random(2500,5600)/energy()) {
  animate('rest','idle',ms);
}
function say(zh,en,ms=1700) {
  if (!enabled('talk') || visit || bubble?.chat) return;
  const text = tr(zh,en);
  bubble = {text,index:0,until:now+ms};
}
function hush() {
  if (editor && editor===bubble && editor.sessionId) {
    // 输入框没有键盘焦点变化时，拖拽、全屏或窗口遮挡也必须能撤销它。
    desk.run(dialogCommand+'-SessionId '+editor.sessionId+' -Close',{timeout:4}).catch(()=>{});
  }
  if (bubble) paint('message',null);
  bubble = null;
}
function erase() {
  dockTrip=dockHint=journey=null;
  hideYarn();
  hidePaw();
  chase=null;
  hideButterfly();
  if (held) { paint('held',null); held=false; }
  clearEffects();
  if (lastPic) paint('kitten',{w:0,h:0,draw:[]});
  lastPic = lastPos = '';
  hush();
}

// 稳定的窗口标识 + 沿边比例。从布局事件重新计算，避免把坐标增量累计成误差。
const windows = () => screen.windows || [];
const getWin = id => windows().find(w => w.id === id);
// 宿主按句柄返回矩形，不携带 Z 序。只有猫身和脚下的窄条都空着才算可用。
function occupied(box,except=null) {
  return windows().some(w=>w!==except && intersects(box,w));
}
function openLane(w,l,r,px) {
  const blockers=windows().filter(b=>b!==w && b.y<w.y+3 && b.y+b.h>w.y-size*.95);
  if (!blockers.length) return {l,r,y:w.y};
  let best=null, distance=Infinity;
  function consider(a,b) {
    if (a>b) return;
    const d=Math.abs(px-clamp(px,a,b));
    if (d<distance) { distance=d; best={l:a,r:b,y:w.y}; }
  }
  for (const b of blockers.sort((a,b)=>a.x-b.x)) {
    consider(l,Math.min(r,b.x-size*.56-2));
    l=Math.max(l,b.x+b.w+size*.50+2);
    if (l>r) break;
  }
  consider(l,r);
  return best;
}
function area() {
  const {bar,dock} = screen;
  let l=2, r=screen.w-2, t=2, b=screen.h-3;
  if (bar?.low) b=Math.min(b,bar.y-2);
  else if (bar) t=Math.max(t,bar.y+bar.h+2);
  if (dock && dock.pos!==0) {
    if (dock.x < screen.w/2) l=Math.max(l,dock.x+dock.w+2);
    else r=Math.min(r,dock.x-2);
  }
  return {l,r,t,b};
}
function fits(box) {
  const a=area();
  return box.x>=a.l && box.y>=a.t && box.x+box.w<=a.r && box.y+box.h<=a.b &&
    ![screen.island,screen.dock].some(b=>b && intersects(box,b));
}
function desktopSize() {
  return Math.floor(Math.min(clamp(+desk.settings.size||128,72,208),screen.w*.55,screen.h*.55));
}
// 一条平台给出脚底中心能走到的区间。底板外侧要给身体和尾巴留空。
// Dock 本身可以略微探出头，但脚底中心始终在真实底板上。
function floors() {
  const a=area(), d=screen.dock, l=a.l+size*.48, r=Math.max(l,a.r-size*.55);
  if (!d || d.pos!==0 || d.w<=0 || d.h<=0 || d.y>=a.b || d.x+d.w<=a.l || d.x>=a.r)
    return [{l,r,y:a.b,kind:'floor'}];
  const paths=[
    {l,r:Math.min(r,d.x-size*.55-3),y:a.b,kind:'left'},
    {l:Math.max(l,d.x),r:Math.min(r,d.x+d.w),y:d.y-2,kind:'dock'},
    {l:Math.max(l,d.x+d.w+size*.48+3),r,y:a.b,kind:'right'}
  ].filter(p=>p.r>=p.l);
  return paths.length ? paths : [{l,r,y:d.y-2,kind:'dock'}];
}
function ground(px) {
  const paths=floors();
  // 松手点只要落在有足够空间的侧面，就回到底边，不吸到 Dock 顶上。
  const d=screen.dock;
  const kind = d && (px<d.x?'left':px>d.x+d.w?'right':'dock');
  return paths.find(p=>p.kind===kind) || paths.reduce((best,p)=>
    Math.abs(clamp(px,p.l,p.r)-px)<Math.abs(clamp(px,best.l,best.r)-px)?p:best);
}
function floorRange(w,px=x) {
  if (!w) return ground(px);
  const a=area(), foot=w.y;
  let l=Math.max(a.l,w.x)+size*.48, r=Math.min(a.r,w.x+w.w)-size*.55;
  if (r<l || foot-size*.92<a.t || foot>a.b || w.h<48) return null;
  const d=screen.dock;
  if (d?.pos===0 && foot>d.y-2) {
    const available=floors().filter(p=>p.kind!=='dock' && p.r>=l && p.l<=r);
    if (!available.length) return null;
    const p=available.find(v=>v.l<=px && px<=v.r) || available[0];
    l=Math.max(l,p.l);r=Math.min(r,p.r);
  }
  const island=screen.island;
  if (island && foot-size*.95<island.y+island.h && foot>island.y) {
    const lo=island.x-size*.55-6, hi=island.x+island.w+size*.48+6;
    if (l<=lo && (r<hi || px<(lo+hi)/2)) r=Math.min(r,lo);
    else l=Math.max(l,hi);
    if (r<l) return null;
  }
  return openLane(w,l,r,px);
}
function support() {
  if (visit) return visit.path;
  const win=perch && getWin(perch.id);
  return win && floorRange(win) || ground(x);
}
function sit(w,wantedX) {
  const p=floorRange(w,wantedX);
  if (!p) return false;
  x=clamp(wantedX,p.l,p.r);
  y=p.y;
  perch=w ? {id:w.id,ratio:(x-w.x)/w.w} : null;
  return true;
}

// 顶栏 items 的坐标相对于 bar.x，灵动岛用屏幕坐标。
// 路段两端预留整张精灵图的位置，坐姿和跑姿锚点不同。
function topPaths() {
  const b=screen.bar, island=screen.island;
  if (!b || b.low || (!Array.isArray(b.items) && !Array.isArray(b.parts)) || b.h<20 || b.w<24 || screen.full) return [];
  const width=Math.floor(Math.min(desktopSize(),b.h-2));
  let gaps=[[Math.max(0,b.x)+5,Math.min(screen.w,b.x+b.w)-5]];
  function block(lo,hi) {
    const next=[];
    for (const [a,z] of gaps) {
      if (lo>a) next.push([a,Math.min(z,lo)]);
      if (hi<z) next.push([Math.max(a,hi),z]);
    }
    gaps=next;
  }
  for (const i of b.parts||[]) if (partRect(i)) block(i.x-7,i.x+i.w+7);
  for (const i of b.items||[]) block(b.x+i.x-7,b.x+i.x+i.w+7);
  if (island) block(island.x-12,island.x+island.w+12);
  const d=screen.dock;
  if (d && b.y<d.y+d.h && b.y+b.h>d.y) block(d.x-5,d.x+d.w+5);
  return gaps.map(([a,z])=>({
    l:a+width*.51,r:z-width*.58,y:b.y+b.h/2+width*.45,width,
    island:!!island && !island.open &&
      (Math.abs(z-island.x)<=26 || Math.abs(a-island.x-island.w)<=26)
  })).filter(p=>p.l<=p.r);
}
function leaveTop() {
  if (!visit) return;
  const back=visit.back;
  visit=null;
  size=desktopSize();
  sit(null,clamp(back,0,1)*screen.w);
  relax(2500);
}
function barStops(paths) {
  const stops=[];
  for (const part of screen.bar?.parts||[]) {
    if (!partRect(part) || !partId(part) || !['clock','app','plugin','bell','start'].includes(part.kind)) continue;
    for (const p of paths) {
      const a=p.l-p.width*.51-part.x-part.w, b=part.x-p.r-p.width*.58;
      if (a>=6 && a<=18) stops.push({p,part,right:false});
      if (b>=6 && b<=18) stops.push({p,part,right:true});
    }
  }
  return stops;
}
function goTop(manual=false,nearX=null,kind='') {
  nextVisit=now+random(65000,125000)/energy();
  const paths=topPaths();
  if (!paths.length) {
    if (manual) say('顶栏没有空位啦','No space on the bar');
    return false;
  }
  let p, stopAt;
  if (nearX!=null) {
    p=paths.find(v=>v.l<=nearX && nearX<=v.r);
    if (!p) return false;
  } else {
    const byIsland=paths.filter(v=>v.island);
    const roomy=paths.filter(v=>v.r-v.l>v.width*1.5);
    const stops=barStops(paths);
    if (kind==='clock') stopAt=stops.find(s=>s.part.kind==='clock');
    else if (!kind) {
      stopAt=stops.find(s=>s.part.kind==='app' && s.part.id===lastPoked);
      if (!stopAt && (!byIsland.length || Math.random()<.65)) stopAt=pick(stops);
    }
    if (kind && !stopAt && !(kind==='island' && byIsland.length)) return false;
    if (stopAt?.part.id===lastPoked) lastPoked=null;
    p=stopAt?.p || pick(byIsland.length ? byIsland : roomy.length ? roomy : paths);
  }
  visit={path:p,part:stopAt?.part,right:stopAt?.right,until:now+(manual?23500:random(10000,17000)),back:x/screen.w,manual};
  size=p.width;
  const toRight=stopAt?.right ?? (screen.island ? p.r<=screen.island.x : Math.random()<.5);
  const stop=toRight?p.r:p.l;
  x=nearX ?? clamp(stop+(toRight?-1:1)*size*3.4,p.l,p.r);
  y=p.y;
  game=perch=null;
  hush();
  if (nearX==null && Math.abs(x-stop)>=10) run(stop);
  else relax(1800);
  return true;
}
function checkTop() {
  if (!visit) return;
  const next=topPaths().find(p=>x>=p.l && x<=p.r);
  if (!next || (!visit.manual && !enabled('top'))) return leaveTop();
  size=next.width;
  y=next.y;
  visit.path=next;
  if (visit.part) {
    const stop=barStops([next]).find(s=>s.part.id===visit.part.id && s.part.kind===visit.part.kind && s.right===visit.right);
    if (!stop) return leaveTop();
    const goal=stop.right?next.r:next.l;
    if (state==='run') movement.to=goal;
    else if (Math.abs(x-goal)>10) run(goal);
    else x=goal;
  }
  // 图标挪过来时立刻刹车，不跨过新出现的按钮或岛。
  if (state==='run' && (movement.to<next.l || movement.to>next.r)) relax(1600);
}
function home(message) {
  leaveTop();
  game = grab = null;
  hush();
  sit(null, screen.w*.76);
  relax(3400);
  if (message) say(...message);
}
function goPerch() {
  leaveTop();
  const options = windows().filter(w => floorRange(w));
  if (!options.length) return home(['把窗口往下挪一点吧','Make room above a window']);
  const more = options.filter(w => w.id !== perch?.id);
  const w = pick(more.length ? more : options);
  sit(w, w.x+w.w*.45);
  animate('emote','wave');
  say('这里风景真好','Nice view!');
}
function edgePosition(site) {
  const w = getWin(site.id);
  if (!w || w.w < 110 || w.h < 85) return null;
  const edge = site.edge, k = site.ratio;
  const vertical = edge === 'left' || edge === 'right';
  const extent = vertical ? w.h : w.w;
  const pad = Math.max(28, size*.41);
  if (extent < 2*pad) return null;
  const u = clamp(k*extent, pad, extent-pad);
  const px = w.x + (vertical ? edge === 'right' ? w.w : 0 : u);
  const py = w.y + (vertical ? u : edge === 'bottom' ? w.h : 0);
  // 仅在外侧留出头和爪子的实际面积。上沿右侧留给窗口控制按钮。
  if (edge === 'top' && w.w > 230 && px+size*.35 > w.x+w.w-125) return null;
  const region = vertical
    ? {x:px-(edge==='left' ? .66 : .04)*size,y:py-.40*size,w:.70*size,h:.80*size}
    : {x:px-.39*size,y:py-(edge==='top' ? .68 : .06)*size,w:.78*size,h:.74*size};
  return fits(region) && !occupied(region,w) ? {x:px,y:py} : null;
}
function chooseSite(last) {
  const choices = [];
  for (const w of windows()) {
    for (const edge of ['top','left','right','bottom']) {
      for (const ratio of [.25,.5,.74]) {
        const site = {id:w.id,edge,ratio};
        const p = edgePosition(site);
        if (!p) continue;
        const penalty = (site.id === last?.id ? 4 : 0) + (edge === last?.edge ? 1 : 0);
        choices.push({site,penalty});
      }
    }
  }
  if (!choices.length) return null;
  const min = Math.min(...choices.map(v=>v.penalty));
  return pick(choices.filter(v=>v.penalty===min)).site;
}
function reveal() {
  const site = chooseSite(game.site);
  if (!site) {
    const manual = game.manual;
    home(manual ? ['给窗口边缘留点空位吧','Leave some space around a window'] : null);
    return;
  }
  game.site = site;
  game.round++;
  const p = edgePosition(site);
  x = p.x; y = p.y;
  animate('show','show_'+site.edge);
}
function seek(manual) {
  leaveTop();
  hush();
  perch = null;
  game = {manual,round:0,score:0,site:null};
  autoSeekAt = now + random(60000,130000)/energy();
  reveal();
}
function retreat(found) {
  if (found) {
    rememberMoment('刚才捉迷藏被找到了');
    game.score++;
    desk.storage.set('found',++hits);
  }
  animate('hide','hide_'+game.site.edge);
}
function nextWindow() {
  grab = null;
  if (game.score >= 5 || game.round >= (game.manual ? 15 : 3)) {
    const score = game.score, manual = game.manual;
    home();
    if (manual || score) {
      animate('emote','wave');
      say(score >= 5 ? '五次都找到我啦！' : '找到我 '+score+' 次', score >= 5 ? 'You found me five times!' : 'Found '+score+' times',2400);
    }
  } else {
    animate('between','idle',random(350,750));
    erase();
  }
}

// 桌面行为。位移基于经过时间，帧序列和位置使用同一时钟。

// media 只使用宿主的播放布尔值。听歌按美术帧时长循环，无需音频采样。
function listening() { return playing && enabled('listen') && !quiet && !screen.saver; }
function startMusic() {
  nextDance=now+random(4200,8800);
  animate('listen','listen',Infinity);
}
function autoMusic() {
  if (!screen || screen.full || grab || game) return;
  if (!listening()) {
    if (state==='listen') relax();
    return;
  }
  if (lively() && state==='listen' && !visit && !screen.idle && !bubble?.chat && now>=nextHunt &&
      enabled('effects') && enabled('roam')) {
    nextHunt=now+random(24500,38500);
    if (beginChase()) return;
  }
  if (lively() && state==='listen' && now>=nextDance && !visit && !screen.idle && !bubble?.chat) {
    animate('emote','groove');
    if (Math.random()<.35) heartsUntil=now+850;
    return;
  }
  if (state==='rest' || (sleepy() && napKind!=='manual' && napKind!=='ai') || state==='greeting') startMusic();
}
function pointerEvent(e) {
  if (!enabled('pointer') || grab || game || quiet || sleepy() || bubble?.chat || screen.saver || screen.idle) return;
  if (e.type==='far') { gaze=null; return; }
  // near 是矩形距离事件，即便鼠标在另一个窗口内也会发过来。
  if (e.type==='near' && !visit && occupied({x:e.x,y:e.y,w:1,h:1})) { gaze=null; return; }
  if (e.type==='wheel') {
    if (!e.delta || now<nextWheel || state==='fall') return;
    nextWheel=now+850;
    if (e.delta>0) animate('emote',visit?'wave':'jump');
    else animate('emote','peekaboo');
    return;
  }
  if (e.type!=='near' || !Number.isFinite(e.x) || !Number.isFinite(e.y)) return;
  const d=screen.dock;
  if (d && enabled('dockplay') && e.x>=d.x && e.x<=d.x+d.w && e.y>=d.y && e.y<d.y+d.h) {
    const icon=dockIcons(d).find(i=>e.x>=i.x && e.x<i.x+i.w && e.y>=i.y && e.y<i.y+i.h);
    dockHint={key:dockKey(d),x:e.x,id:icon?.id,at:now};
    return;
  }
  if (!['rest','listen','preview'].includes(state) && !(lively() && state==='emote' && !chase && action!=='jump')) return;
  const dx=(e.x-x)/size, dy=(y-e.y)/size;
  const had=gaze && now-gaze.at<750;
  const onHead=dx>-.36 && dx<.32 && dy>.36 && dy<.90;
  let strokes=had && onHead ? gaze.strokes : 0;
  let side=had && onHead ? gaze.side : 0;
  if (onHead && Math.abs(dx)>.065 && Math.sign(dx)!==side) {
    side=Math.sign(dx);
    strokes++;
  }
  const moved=had && Math.abs(gaze.px-e.x)>size*.18;
  gaze={side,strokes,at:now,id:dx<-.12?4:dx>.12?6:5,px:e.x};
  if (lively() && !visit && moved && Math.abs(dx)>1.16 && Math.abs(dx)<3.35 &&
      dy>0 && dy<1.75 && now>=nextPounce && fits({x:e.x,y:e.y,w:1,h:1})) {
    if (listening() && !enabled('roam')) {
      nextPounce=now+3600;
      heartsUntil=now+850;
      return animate('emote','groove');
    }
    if (beginChase(e.x)) { nextPounce=now+5600; return; }
  }
  if (strokes>=3 && now>=nextStroke) {
    nextStroke=now+2600;
    gaze=null;
    desk.storage.set('pats',++pats);
    heartsUntil=now+1550;
    rememberMoment('刚被轻轻摸了摸头');
    animate('emote',listening()?'groove':lively()?pick(['tail','wave','peekaboo']):'tail');
    say('呼噜噜～','Purrr...');
  }
}

// 前脚到达边缘后再过渡到另一高度。运动中底板尺寸变化时重新选落点。
function crossDock(paths,index,dir) {
  const a=paths[index], b=paths[index+dir];
  if (!b || (a.kind!=='dock' && b.kind!=='dock')) return false;
  const from=dir>0?a.r:a.l, to=dir>0?b.l:b.r;
  if (Math.abs(from-x)>size*.25) return false;
  animate('hop','jump');
  movement={from:x,to,base:y,goal:b.y,kind:b.kind,origin:a.kind,width:size};
  return true;
}
function stepHop() {
  const m=movement;
  const rails=floors(), target=rails.find(p=>p.kind===m.kind);
  const origin=rails.find(p=>p.kind===m.origin);
  if (size!==m.width || !origin || origin.y!==m.base || m.from<origin.l || m.from>origin.r ||
      !target || target.y!==m.goal || m.to<target.l || m.to>target.r) {
    sit(null,x);relax(1200);return;
  }
  const progress=clamp((now-began-305)/510,0,1);
  // 上台阶时先抬脚，下台阶时先跨过边缘。
  const across=clamp(progress*1.6-(m.base>m.goal ? .60 : 0),0,1);
  x=m.from+(m.to-m.from)*across;
  const apex=Math.min(m.base,m.goal)-Math.min(size*.65,Math.max(0,Math.min(m.base,m.goal)-area().t-size));
  // 到 Dock 外侧时，脚必须高过底板边缘。
  const during=progress<.5?1-2*progress:2*progress-1;
  y=apex+((progress<.5?m.base:m.goal)-apex)*during*during;
  if (now>=end) { sit(null,m.to); if (dockTrip) dockStep(dockTrip); else if (journey) nextLeg(journey); else relax(1450); }
}

// 两块屏幕的原点为物理像素，图层与移动速度则用各自的逻辑像素。
let journey=null, nextCross=now+45000/energy();
function seam(a,b) {
  if (![a.left,a.top,a.scale,b.left,b.top,b.scale].every(Number.isFinite) || a.scale<=0 || b.scale<=0) return null;
  const dir=Math.abs(a.left+a.w*a.scale-b.left)<4?1:Math.abs(b.left+b.w*b.scale-a.left)<4?-1:0;
  if (!dir) return null;
  const bottom=d=>d.top+(d.bar?.low?d.bar.y-3:d.h-3)*d.scale;
  const top=d=>d.top+((d.bar&&!d.bar.low?d.bar.y+d.bar.h:0)+size)*d.scale;
  const foot=Math.min(bottom(a),bottom(b));
  return foot>Math.max(top(a),top(b))?{dir,out:(foot-a.top)/a.scale,into:(foot-b.top)/b.scale}:null;
}
function travel(manual) {
  const pool=displays.filter(v=>v!==screen && !v.full && (manual || !v.idle && !v.saver));
  if (!pool.length) return false;
  const next=manual ? displays.slice(displays.indexOf(screen)+1).concat(displays).find(v=>pool.includes(v))
    : pick(pool.filter(v=>seam(screen,v))) || pick(pool);
  const link=seam(screen,next);
  if (screen.full || !link) {
    // 上下排布或不相邻的屏幕没有左右通道，在目标屏跳落。
    wanted=next.home?'':next.id;
    changeScreen(next);
    if (manual) rememberScreen();
    animate('fall','land',530);
    movement={feet:Math.max(area().t+size,y-size*1.6)};
  } else {
    if (visit || game || perch || sleepy() || dockTrip || state==='hop' || state==='cross') home();
    hush();
    nextLeg({...link,target:next.id,manual});
  }
  nextCross=now+random(64000,100000)/energy();
  return true;
}
function nextLeg(j) {
  const rails=floors(), i=rails.findIndex(p=>p.kind===ground(x).kind);
  const p=rails[i], edge=j.dir>0?p.r:p.l;
  if (Math.abs(x-edge)>10) run(edge);
  else if (rails[i+j.dir]) {
    x=edge;
    if (!crossDock(rails,i,j.dir)) return relax();
  } else {
    animate('cross',j.dir>0?'run_right':'run_left',clamp(210+Math.abs(j.out-y)*.78,210,800));
    movement={from:x,to:j.dir>0?screen.w:0,base:y,goal:j.out};
  }
  journey=j;
}
function stepAcross(j) {
  const t=clamp((now-began)/(end-began),0,1);
  x=movement.from+(movement.to-movement.from)*t;
  y=movement.base+(movement.goal-movement.base)*t-Math.sin(Math.PI*t)*size*.20;
  if (t<1) return;
  if (j.arrived) {
    sit(null,movement.to);
    run(clamp(x+j.dir*size*2.6,ground(x).l,ground(x).r));
    return;
  }
  const target=screenOf(j.target);
  wanted=target.home?'':target.id;
  changeScreen(target);
  if (j.manual) rememberScreen();
  const start=j.dir>0?0:screen.w;
  sit(null,start);
  const to=x, goal=y;
  animate('cross',j.dir>0?'run_right':'run_left',clamp(210+Math.abs(j.into-goal)*.78,210,800));
  movement={from:start,to,base:j.into,goal};
  x=start;y=j.into;
  journey={...j,arrived:true};
}
// API 8 的图标和顶栏组件共享屏幕坐标。只在本次运行中记住编号，不取应用名。
let dockTrip=null, dockHint=null, yarnVisible=false, pawVisible=false, lastPoked=null;
let nextDock=now+48000/energy();
const partRect=i=>i && [i.x,i.y,i.w,i.h].every(Number.isFinite) && i.w>0 && i.h>0;
const partId=i=>Number.isInteger(i.id) && i.id>0 && i.id<=4294967295;
const midX=i=>i.x+i.w/2, midY=i=>i.y+i.h/2;
function dockKey(d) { return d && [d.pos,d.x,d.y,d.w,d.h,size].join('/'); }
function dockIcons(d) {
  if (!Array.isArray(d?.items)) return [];
  return d.items.filter(i=>partRect(i) && partId(i) && ['app','group'].includes(i.kind) &&
    midX(i)>0 && midX(i)<screen.w && midY(i)>0 && midY(i)<screen.h);
}
function canPoke() { return enabled('poke') && typeof desk.dock?.poke==='function'; }
function sideBox(d,icon) {
  const a=area();
  const box={x:d.pos===1?a.l:a.r-size,y:Math.round(midY(icon)-size*.5),w:size,h:size};
  return fits(box) && !occupied(box)?box:null;
}
function dockRoute(manual) {
  const d=screen?.dock;
  if (!partRect(d) || ![0,1,2].includes(d.pos) || !enabled('dockplay') ||
      screen.full || screen.saver || screen.idle || quiet || visit || game || grab ||
      (!manual && (!enabled('roam') || perch))) return null;
  const icons=dockIcons(d);
  const hint=dockHint && enabled('pointer') && now-dockHint.at<12000 ? dockHint : null;
  const preferred=icons.find(i=>i.id===hint?.id);
  const base={key:dockKey(d),manual,phase:'start',size,pos:d.pos,hit:0};
  if (d.pos) {
    if (!canPoke()) return null;
    const usable=icons.filter(i=>sideBox(d,i));
    const icon=usable.includes(preferred)?preferred:pick(usable);
    return icon?{...base,ids:[icon.id],side:d.pos===1?'right':'left',zone:sideBox(d,icon)}:null;
  }
  const p=floors().find(r=>r.kind==='dock');
  if (!p || d.h<12) return null;
  const from=ground(x);
  const step=from.kind==='left'?1:from.kind==='right'?-1:0;
  const edge=step>0?from.r:from.l;
  const start=step>0?p.l:step<0?p.r:x;
  const top=p.y-size*(step?1.65:.97);
  function route(to,second,ids) {
    const left=Math.min(x,to,second)-size*.47, right=Math.max(x,to,second)+size*.54;
    const zone={x:left,y:top,w:right-left,h:Math.max(from.y,p.y)-top};
    if (top<area().t || occupied(zone) || screen.island && intersects(zone,screen.island)) return null;
    return {...base,to,second,ids,step,edge,zone};
  }
  if (Array.isArray(d.items)) {
    // 最近指过的图标优先，其次从能跑到的几个图标中选一个。空列表不能猜编号。
    const pool=icons.filter(i=>midX(i)>=p.l && midX(i)<=p.r)
      .sort((a,b)=>Math.abs(midX(a)-start)-Math.abs(midX(b)-start));
    const first=preferred || pick(pool.slice(0,4));
    for (const icon of [first,...pool]) {
      if (!icon || !pool.includes(icon)) continue;
      const to=midX(icon);
      const other=pool.filter(i=>i.id!==icon.id && Math.abs(midX(i)-to)<=size*1.8)
        .sort((a,b)=>Math.abs(midX(a)-to)-Math.abs(midX(b)-to))[0];
      const trip=(other && route(to,midX(other),[icon.id,other.id])) || route(to,to,[icon.id]);
      if (trip) return trip;
    }
    return null;
  }
  // 缺少明细的布局只保留本地玩球动画，绝不按估计位置拨图标。
  if (p.r-p.l<60) return null;
  const spacing=clamp(d.h*.83,36,82);
  const l=p.l+Math.min(spacing*.55,(p.r-p.l)/4), r=p.r-(l-p.l);
  const target=hint?.key===dockKey(d)?hint.x:start+(start<(l+r)/2?1:-1)*spacing*random(1,3);
  const to=clamp(target,l,r);
  return route(to,clamp(to+(to<(l+r)/2?1:-1)*spacing,l,r),null);
}
function trackDock(t) {
  const d=screen.dock;
  if (!t.ids) return t.key===dockKey(d) && !Array.isArray(d?.items);
  if (!d || d.pos!==t.pos || size!==t.size) return false;
  const icons=dockIcons(d);
  const index=t.phase==='catch'||t.phase==='peek'?1:0;
  const icon=icons.find(i=>i.id===t.ids[index]);
  if (!icon) return false;
  t.icon=icon;
  if (t.side) {
    t.zone=sideBox(d,icon);
    return canPoke() && !!t.zone;
  }
  const p=floors().find(r=>r.kind==='dock');
  if (!p || midX(icon)<p.l || midX(icon)>p.r) return false;
  // 图标放大、排序、回弹都会更新 space。只跟随原编号，绝不改拨旁边的图标。
  if (t.phase==='edge'||t.phase==='hop') return t.key===dockKey(d);
  const goal=midX(icon);
  if (Math.abs(p.y-y)>1 || Math.abs(goal-(index?t.second:t.to))>size*1.25) return false;
  if (index) t.second=goal; else t.to=goal;
  const other=icons.find(i=>i.id===t.ids[1]);
  if (!index && other) t.second=midX(other);
  const left=Math.min(x,goal)-size*.47;
  t.zone={x:left,y:p.y-size*.97,w:Math.abs(goal-x)+size*1.01,h:size*.97};
  if (screen.island && intersects(t.zone,screen.island)) return false;
  if (state==='run') movement.to=goal;
  else if (!grab && !t.hit) x=goal;
  return true;
}
function startDock(manual=false) {
  const trip=dockRoute(manual);
  if (!trip) return false;
  nextDock=now+random(63000,115000)/energy();
  if (perch) sit(null,x);
  dockStep(trip);
  return true;
}
function dockStep(t) {
  if (t.side) {
    if (t.phase==='start') { animate('emote','show_'+t.side); t.phase='show'; }
    else if (t.phase==='show') { animate('emote','peek_'+t.side,1560); t.phase='tap'; }
    else if (t.phase==='tap') { animate('emote','hide_'+t.side); t.phase='exit'; }
    else return relax();
  } else if (t.phase==='start' && t.step && Math.abs(x-t.edge)>1) {
    run(t.edge);
    t.phase='edge';
  } else if ((t.phase==='start'||t.phase==='edge') && t.step) {
    const paths=floors();
    const i=paths.findIndex(p=>p.kind===ground(x).kind);
    if (!crossDock(paths,i,t.step)) return relax();
    t.phase='hop';
  } else if (['start','edge','hop'].includes(t.phase)) {
    run(t.to);
    t.phase='approach';
  } else if (t.phase==='approach') {
    animate('emote','peek_top',1480);
    t.phase='tap';
  } else if (t.phase==='tap' && (!t.ids || t.ids.length>1)) {
    run(t.second);
    t.phase='catch';
    t.hit=0;
  } else if (t.phase==='catch') {
    animate('emote','peek_top',1290);
    t.phase='peek';
  } else {
    heartsUntil=now+1050;
    rememberMoment(t.hit?'刚伸爪拨了拨 Dock 图标':'刚趴在 Dock 边拨弄小球');
    return animate('emote',listening()?'groove':'wave');
  }
  dockTrip=t;
}
function hidePaw() {
  if (pawVisible) paint('paw',null);
  pawVisible=false;
}
function drawPaw() {
  const t=dockTrip, icon=t?.icon;
  if (!icon || !canPoke() || !['tap','peek'].includes(t.phase) || grab) {
    hidePaw(); return Infinity;
  }
  const ms=now-began, contact=500;
  if (ms<180 || ms>940) { hidePaw();return ms<180?180-ms:Infinity; }
  const dx=t.pos===1?-1:t.pos===2?1:0, dy=t.side?0:1;
  const reach=ms<contact?1-(1-(ms-180)/320)**2:1-clamp((ms-contact-90)/350,0,1)**2;
  const r=clamp(size*.096,7,12);
  const slide=(t.phase==='peek'?-1:1)*clamp((t.side?icon.h:icon.w)*.28,5,16);
  // 只在接触瞬间拨一次。宿主负责弹簧动画和图标点击区域。
  if (!t.hit && ms>=contact) {
    t.hit=icon.id;
    lastPoked=icon.id;
    desk.dock.poke(icon.id,onDisplay({x:t.side?dx*3:slide,y:t.side?slide:3}));
  }
  if (!enabled('effects')) { hidePaw();return 32; }
  const rim=t.side?(dx<0?t.zone.x:t.zone.x+size):y;
  const ex=t.side?midX(icon)-dx*icon.w*.42:midX(icon);
  const ey=t.side?midY(icon):midY(icon)-icon.h*.42;
  const sx=t.side?rim-dx*r*1.5:x+(t.phase==='peek'?-1:1)*size*.16;
  const sy=t.side?midY(icon)+size*.09:rim-r*.8;
  const px=sx+(ex-sx)*reach, py=sy+(ey-sy)*reach;
  const l=Math.floor(Math.min(sx,px)-r*2),top=Math.floor(Math.min(sy,py)-r*2);
  const draw=[], op=(...a)=>draw.push(a.map(v=>typeof v==='number'?rounded(v):v).join(' '));
  const [outline,fur,pad,toe]=skin().paw;
  for(const [width,color] of [[1.6,outline],[1.3,fur]]) {
    op('line',sx-l,sy-top,px-l,py-top,r*width,color);
    op('circle',px-l,py-top,r*width*.69,color);
  }
  op('circle',px-l-dx*r*.14,py-top-dy*r*.14,r*.42,pad);
  for(const a of [-.92,0,.92]) {
    const u=dx*Math.cos(a)-dy*Math.sin(a),v=dy*Math.cos(a)+dx*Math.sin(a);
    op('circle',px-l+r*u*.64,py-top+r*v*.64,r*.18,toe);
  }
  paint('paw',{x:l,y:top,w:Math.ceil(Math.abs(px-sx)+r*4+2),h:Math.ceil(Math.abs(py-sy)+r*4+2),
    level:'top',hit:false,draw});
  pawVisible=true;
  return 24;
}
function hideYarn() {
  if (yarnVisible) paint('yarn',null);
  yarnVisible=false;
}
function drawYarn() {
  const t=dockTrip;
  if (!t || t.side || (t.ids && canPoke()) || !enabled('effects') || !['tap','catch','peek'].includes(t.phase)) {
    hideYarn();return Infinity;
  }
  const k=clamp((now-began)/(end-began),0,1);
  const flight=t.phase==='tap'?clamp((k-.38)*1.9,0,1):1;
  const direction=Math.sign(t.second-t.to);
  const lead=direction*Math.min(size*.18,Math.abs(t.second-t.to)*.34);
  const px=t.to+lead+(t.second-t.to-2*lead)*flight;
  const bounce=Math.abs(Math.sin(flight*Math.PI*2))*(1-flight)*30;
  const py=screen.dock.y-11-bounce-(t.phase==='peek'?Math.sin(k*Math.PI)*3:0);
  const box={x:Math.round(px)-10,y:Math.round(py)-10,w:20,h:20};
  if (!fits(box) || occupied(box)) { hideYarn(); return 60; }
  const a=flight*9+k*2, dx=rounded(5*Math.cos(a)), dy=rounded(5*Math.sin(a));
  const draw=['circle 10 10 9 #AC5063','circle 10 10 7.6 #FF8894',
    'line '+(10-dx)+' '+(10-dy)+' '+(10+dx)+' '+(10+dy)+' 2 #FFD7BD',
    'circle 7 6 2 #FFF5E7'];
  paint('yarn',{...box,hit:false,level:'desktop',draw});
  yarnVisible=true;
  return 40;
}

function run(target=null,allowHop=false) {
  if (visit) {
    const p=visit.path;
    if (p.r-p.l<10) return animate('emote','tail');
    if (target==null) {
      const sign=x<(p.l+p.r)/2 ? 1 : -1;
      target=clamp(x+sign*size*random(2,4),p.l,p.r);
    }
  } else if (!perch && allowHop) {
    const paths=floors(), current=ground(x);
    const index=paths.findIndex(p=>p.kind===current.kind);
    const toward=x>(current.l+current.r)/2?1:-1;
    if (paths.length>1 && crossDock(paths,index,toward)) return;
  }
  const a = support();
  if (perch && a.r-a.l < size*.68) sit(null,x);
  const p = support();
  const dir = x > (p.l+p.r)/2 ? -1 : 1;
  const goal = target ?? clamp(x+dir*random(1.4,4.2)*size,p.l,p.r);
  const distance = Math.abs(goal-x);
  if (distance < 10) return animate('emote','tail');
  const speed=visit?1.42:lively()?random(2.0,2.65):energy()<.8?1.07:1.42;
  const duration = Math.max(230,1000*distance/(size*speed));
  animate('run',goal < x ? 'run_left' : 'run_right',duration);
  movement = {from:x,to:goal,fast:lively()&&!visit};
}
// 用同一条可见路线做「看一眼 → 追过去 → 扑一下」。每次行动只记住落点，
// 不保留鼠标轨迹。改窗口、关闭互动或开始聊天时取消剩下的动作。
function chaseAllowed() {
  if (!chase || quiet || game || visit || screen.idle || screen.saver || bubble?.chat ||
      (listening() && !chase.music) ||
      (!chase.manual && (!lively() || !enabled('roam'))) ||
      (chase.pointer && !enabled('pointer')) || (!chase.pointer && !enabled('effects'))) return false;
  const p=support();
  return chase.floor===y && chase.size===size && chase.to>=p.l && chase.to<=p.r &&
    fits(chase.zone) && !occupied(chase.zone);
}
function beginChase(px=null,manual=false) {
  const p=support(), pointer=px!==null;
  const dir=pointer?Math.sign(px-x):x<(p.l+p.r)/2?1:-1;
  // 给光标留出半个身位，避免猫跑到鼠标下截走下一次点击。
  const to=clamp(pointer?px-dir*size*.78:x+dir*size*random(1.65,3.2),p.l,p.r);
  if ((to-x)*dir<size*(pointer ? .34 : .85) || p.r-p.l<size*.70) return false;
  const zone={x:Math.min(x,to)-size*.47,y:y-size*1.54,w:Math.abs(to-x)+size*1.01,h:size*1.54-1};
  const plan={dir,to,floor:y,size,zone,pointer,manual,music:listening(),phase:'watch',start:now};
  chase=plan;
  if (!chaseAllowed()) { chase=null; return false; }
  gaze=null;
  animate('emote','idle',pointer?230:580);
  chase=plan;
  return true;
}
function continueChase() {
  const plan=chase;
  if (plan.phase==='watch') {
    run(plan.to);
    if (state!=='run') return;
    plan.phase='dash';
  } else if (plan.phase==='dash') {
    animate('emote','jump');
    plan.phase='pounce';
  } else {
    if (plan.pointer) heartsUntil=now+1100;
    return animate('emote',listening()?'groove':pick(['tail','wave']));
  }
  chase=plan;
}
let butterflyVisible=false, butterflyFrame=-1;
function hideButterfly() {
  if (butterflyVisible) paint('butterfly',null);
  butterflyVisible=false;
  butterflyFrame=-1;
}
function drawButterfly() {
  if (!chase || chase.pointer) { hideButterfly(); return Infinity; }
  const t=now-chase.start, frame=Math.floor(t/40);
  if (frame===butterflyFrame) return 40-t%40;
  const reach=chase.phase==='pounce'?clamp((now-began-270)/720,0,1):0;
  // 先在鼻尖前盘旋，追上时折返，跃起后向上飞走。
  const wing=.5+.5*Math.sin(t*.032);
  const drift=chase.phase==='watch'?t/580:1;
  const cx=x+chase.dir*size*(.48+drift*.29-.67*reach+.06*Math.cos(t*.013));
  const cy=y-size*(.85+.11*Math.sin(t*.009)+reach*.54);
  const unit=clamp(size*.15,12,20)*(1-reach**3);
  const box={x:Math.round(cx)-26,y:Math.round(cy)-26,w:52,h:52};
  if (unit<2 || !fits(box) || occupied(box)) { hideButterfly(); return 40; }
  const draw=[];
  const dot=(u,v,r,color)=>draw.push(['circle',rounded(26+u*unit),rounded(26+v*unit),rounded(r*unit),color].join(' '));
  for (const s of [-1,1]) {
    const a=s*(.18+.33*wing);
    dot(a*.78,.21,.25,'#CB6285');
    dot(a*.78,.21,.18,'#FFAFB0');
    dot(a,-.22,.24+.14*wing,'#A45775');
    dot(a,-.22,.16+.14*wing,'#FF91A1');
    dot(a*1.1,-.31,.085,'#FFF5DA');
    dot(s*.20,-.53,.058,'#774354');
  }
  draw.push('line 26 '+rounded(26-unit*.28)+' 26 '+rounded(26+unit*.32)+' '+rounded(unit*.16)+' #72465B');
  dot(0,-.29,.136,'#72465B');
  dot(-chase.dir*.98,.48,.05+.06*wing,'#FFAA38');
  paint('butterfly',{...box,hit:false,level:'desktop',draw});
  butterflyFrame=frame; butterflyVisible=true;
  return 40-t%40;
}

function nap(kind) {
  leaveTop();
  napKind = kind;
  napUntil = kind === 'manual' ? Infinity : now + random(18000,45000);
  animate('doze','doze');
}
function wake() {
  rememberMoment('刚刚睡醒');
  restUntil = now + 8000;
  animate('wake','wake');
  say('睡饱啦','Good morning!');
}
function sleepy() { return state === 'doze' || state === 'sleep'; }
function pet() {
  if (sleepy()) return wake();
  if (state === 'show' || state === 'peek') return retreat(true);
  if (game) return;
  desk.storage.set('pats',++pats);
  heartsUntil=now+1550;
  rememberMoment('刚被摸了摸头');
  animate('emote',listening()?'groove':pick(['wave','tail','peekaboo','jump']));
  say(...pick([['呼噜噜～','Purrr...'],['再摸一下嘛','One more pat?'],['喵！','Meow!'],['星星给你','A star for you']]));
}
function drop(px,py) {
  const feet = py+size*.80;
  const candidates = enabled('perch') ? windows().filter(w => {
    const r = floorRange(w,px);
    return r && w.y >= feet-size*.23 && px >= r.l-size*.14 && px <= r.r+size*.14;
  }).sort((a,b)=>a.y-b.y) : [];
  sit(candidates[0] || null,px);
  const height = Math.max(0,y-feet);
  animate('fall','land',clamp(Math.sqrt(height/1500)*1000,125,900));
  movement = {feet:Math.min(feet,y)};
  hush();
}
function decide() {
  if (quiet) return relax(5000);
  if (visit) {
    if (listening()) return startMusic();
    if (!visit.part && enabled('roam') && Math.random()<.54) return run();
    return animate('emote',pick(['tail','wave','blink']));
  }
  if (listening()) return startMusic();
  if (enabled('nap') && (screen.idle || screen.saver) && now>restUntil) return nap('idle');
  if (screen.idle || screen.saver) return relax(5500);
  if (enabled('seek') && now>=autoSeekAt && windows().length && !perch) {
    if (chooseSite(null)) return seek(false);
    autoSeekAt=now+18000;
  }
  const r = Math.random();
  if (lively()) {
    if (now>=nextHunt && enabled('roam')) {
      nextHunt=now+random(19000,34000);
      if (beginChase()) return;
    }
    if (enabled('roam') && r<.48) return run(null,r<.19);
    if (enabled('nap') && r>.987 && now>restUntil) return nap('short');
    lastTrick=pick(['jump','peekaboo','tail','wave','blink'].filter(v=>v!==lastTrick));
    return animate('emote',lastTrick);
  }
  if (enabled('roam') && r<.38) return run(null,r<.15);
  if (enabled('nap') && r>.92 && now>restUntil) return nap('short');
  animate('emote',pick(['blink','blink','tail','jump','wave','peekaboo']));
}
function advance() {
  if (journey && grab && !grab.moved) return;
  if (journey) {
    const dest=screenOf(journey.target);
    const link=dest && !journey.arrived && seam(screen,dest);
    if (!dest || dest.full || (!journey.arrived && (!link || link.dir!==journey.dir ||
        link.out!==journey.out || link.into!==journey.into)) ||
        (!journey.manual && (quiet || !enabled('roam') || !enabled('cross') || screen.idle || screen.saver))) {
      sit(null,x);relax(1200);
    }
  }
  if (state==='cross' && journey) return stepAcross(journey);
  if (displays.length>1 && now>=nextCross && enabled('cross') && enabled('roam') &&
      !quiet && !screen.idle && !screen.saver && !grab && !bubble && !panelOpen && !game &&
      !perch && !visit && !chat.autoBusy && !chat.pending && ['rest','listen'].includes(state)) {
    nextCross=now+15000;
    if (travel(false)) return;
  }
  if (dockTrip && (!trackDock(dockTrip) || !enabled('dockplay') || quiet ||
      screen.idle || screen.saver || occupied(dockTrip.zone) || (!dockTrip.manual && !enabled('roam')))) {
    sit(null,x); relax(1400);
  }
  if (state==='hop') return stepHop();
  if (chase && !chaseAllowed()) relax();
  // 聊天时保留眨眼、听歌和回答动作，让输入框和猫留在原地。
  if ((bubble?.chat || chat.autoBusy) && !grab && !game && !dockTrip && !chase &&
      ['rest','emote','listen','greeting'].includes(state)) {
    autoMusic();
    if (now>=end) relax();
    return;
  }
  if (visit && !grab && (now>=visit.until || screen.saver || screen.idle)) leaveTop();
  if (!dockTrip && now>=nextDock && !grab && !game && !visit && !bubble && !panelOpen &&
      !quiet && enabled('dockplay') && enabled('roam') && screen.dock &&
      ['rest','listen'].includes(state)) {
    nextDock=now+18000;
    if (startDock()) return;
  }
  if (!visit && !quiet && !game && !perch && !grab && !screen.idle && !screen.saver &&
      enabled('top') && now>=nextVisit && ['rest','listen'].includes(state)) goTop();
  autoMusic();
  if (state==='run') {
    const a = support(), t = clamp((now-began)/(end-began),0,1);
    const travel=movement.fast?t*t*(3-2*t):t;
    x = clamp(movement.from+(movement.to-movement.from)*travel,a.l,a.r);
    const w = perch && getWin(perch.id);
    if (w) perch.ratio=(x-w.x)/w.w;
  }
  if (now < end || (grab && !grab.moved)) return;
  if (visit?.part && state==='run') return animate('emote',visit.part.kind==='clock'?'wave':'tail');
  if (journey) return nextLeg(journey);
  if (dockTrip) return dockStep(dockTrip);
  if (chase) return continueChase();
  switch (state) {
    case 'show': return animate('peek','peek_'+game.site.edge,game.manual ? 5500 : 3600);
    case 'peek': return retreat(false);
    case 'hide': return nextWindow();
    case 'between': return reveal();
    case 'pickup': return animate('drag','drag',Infinity);
    case 'fall': return animate('landed','land',clips.land.ms-205);
    case 'landed':
      if (lively() && !quiet && !screen.saver && !screen.idle) {
        heartsUntil=now+860;
        return animate('emote',listening()?'groove':pick(['wave','tail']));
      }
      return relax();
    case 'doze': return animate('sleep','sleep',Infinity);
    case 'rest': return decide();
    default: return relax();
  }
}
function updateLayout() {
  if (visit) return checkTop();
  size=desktopSize();
  if (state==='hop' || state==='cross') return;
  if (state==='pickup' || state==='drag' || state==='between') return;
  if (game) {
    const pos = edgePosition(game.site);
    if (!pos) return nextWindow();
    x = pos.x; y = pos.y;
    return;
  }
  const w = perch && getWin(perch.id);
  const target=w ? w.x+w.w*perch.ratio : x;
  const lane=w && floorRange(w,target);
  if (perch && (!lane || occupied({x:target-size*.5,y:w.y-size*.95,w:size*1.06,h:size*.95+3},w))) {
    const wasAsleep = sleepy();
    hush();
    gaze=null;
    sit(null,x);
    if (!wasAsleep) relax(1600);
  } else {
    const oldX = x;
    sit(w,target);
    if (state==='run' && !w) {
      const p=ground(x);
      if (movement.to>p.r || movement.to<p.l || Math.abs(x-oldX)>1) relax(1000);
    }
    if (state==='run' && w) {
      movement.from+=x-oldX;
      movement.to+=x-oldX;
      if (movement.to<lane.l || movement.to>lane.r) relax(1000);
    }
  }
}

// 独立的鼠标穿透层。动效与精灵共用时钟，限制刷新率，按屏幕空间选择飘动方向。
let effectKey='', heartsUntil=0;
function clearEffects() {
  if (effectKey) paint('effects',null);
  effectKey='';
}
function drawEffects(left,top) {
  const kind=now<heartsUntil?'heart':action==='listen'||action==='groove'||(chase && listening())?'music':
    state==='sleep'?'sleep':action==='jump'?'spark':'';
  if (!kind || !enabled('effects') || screen.saver || grab || visit || game ||
      occupied({x:x-size*.24,y:top+size*.17,w:size*.48,h:size*.56})) {
    clearEffects();
    return Infinity;
  }
  const interval=kind==='sleep'?150:80;
  const frame=Math.floor(now/interval), delay=interval-now%interval;
  const key=[kind,frame,screen.id,left,top,size,skin().id].join('/');
  if (effectKey===key) return delay;
  const n=kind==='spark'?5:kind==='sleep'?2:3;
  const period=kind==='sleep'?3200:kind==='music'?2040:1370;
  const w=Math.min(screen.w,Math.ceil(size*2)),h=Math.min(screen.h,Math.ceil(size*1.4));
  const ox=clamp(Math.round(left-size*.5),0,screen.w-w);
  const oy=clamp(Math.round(top-size*.4),0,screen.h-h);
  const draw=[];
  const colors=skin().notes;
  for (let i=0;i<n;i++) {
    const phase=(frame*interval/period+i/n)%1;
    const side=(i%2===0 ? 1 : -1)*(left+size*1.4>screen.w ? -1 : 1);
    const px=left+size*(.5+side*(.47+.18*phase+.07*Math.sin(phase*7+i)));
    const py=top+size*((kind==='sleep' ? .68 : .52)-phase*.78);
    const unit=clamp(size/7.2,11,22)*(.45+.55*Math.sin(Math.PI*phase));
    const box={x:px-unit*.8,y:py-unit*.8,w:unit*1.6,h:unit*1.6};
    if (!fits(box) || occupied(box)) continue;
    const a=px-ox,b=py-oy,u=unit,c=colors[i];
    const op=(name,...values)=>draw.push([name,...values.map(v=>typeof v==='number'?rounded(v):v)].join(' '));
    const line=(x1,y1,x2,y2,t,color)=>op('line',a+x1*u,b+y1*u,a+x2*u,b+y2*u,Math.max(1,t*u),color);
    if (kind==='music') {
      op('circle',a-.22*u,b+.31*u,u*.21,c);
      line(-.07,.3,-.07,-.43,.13,c);
      if (i%2===0) {
        line(-.07,-.42,.46,-.54,.17,c);
        line(.46,-.54,.46,.18,.13,c);
        op('circle',a+.31*u,b+.19*u,u*.21,c);
      } else {
        line(-.07,-.42,.34,-.22,.16,c);
        line(.34,-.22,.38,-.06,.12,c);
      }
    } else if (kind==='heart') op('icon',a-u/2,b-u/2,u,'EB52',i===1?'#FF98A1':'#EC597F');
    else if (kind==='sleep') op('text',a-u,b-u,u*2,u*2,u,'c','#7599ED',i?'Z':'z');
    else {
      line(-.4,0,.4,0,.17,c);
      line(0,-.48,0,.48,.17,c);
    }
  }
  if (draw.length) {
    paint('effects',{x:ox,y:oy,w,h,level:'desktop',hit:false,draw});
    effectKey=key;
  } else clearEffects();
  return delay;
}

// 图层。静止时只在帧期限到达时唤醒，移动同一帧只提交新的位置。
// 漫画气泡使用桌面层。候选框包括小尖角和投影，碰到窗口、Dock、顶栏或岛就换边。
const tip=15;
const glyphWidth=ch=>/[iljft.,:;!' ]/.test(ch)?5.8:/[mwWM@%]/.test(ch)?14:/[a-z0-9]/.test(ch)?9:ch.codePointAt(0)<128?11:15.6;
function wrapSpeech(text,width) {
  // QuickJS 没有 DOM 测量接口。为中文标点、组合字符和 emoji 预留宽度。
  const lines=[];
  let line='',used=0;
  for (const ch of text) {
    const n=glyphWidth(ch);
    if (line && used+n>width && !/[\u0300-\u036f\ufe0e\ufe0f\u200d]/.test(ch) && !line.endsWith('\u200d')) {
      const cut=/[a-zA-Z0-9]/.test(ch) ? line.lastIndexOf(' ')+1 : 0;
      const keep=cut>line.length*.4 ? cut : /^[，。！？、：；）》」]/.test(ch) ? line.length-[...line].pop().length : line.length;
      lines.push(line.slice(0,keep).trimEnd());
      line=line.slice(keep);
      used=[...line].reduce((s,c)=>s+glyphWidth(c),0);
    }
    if (ch!==' ' || line) { line+=ch; used+=n; }
  }
  if (line) lines.push(line);
  return lines;
}
function speechBox(text,chatting) {
  const a=area(), faceX=Math.round(x), faceY=Math.round(y-size*.54);
  const short=chatting?0:Math.ceil([...text].reduce((v,c)=>v+glyphWidth(c),48));
  for (const width of chatting ? [278,242,214,182] : [Math.max(92,Math.min(short,286))]) {
    const lines=wrapSpeech(text,width-(chatting?34:45));
    const rows=Math.min(chatting?4:2,lines.length);
    const height=chatting ? 83+rows*21 : 20+rows*20;
    const body={width,height,lines,rows,pages:Math.ceil(lines.length/rows)};
    // 面颊的两侧优先。下沿有 Dock 时可向上挪，再试正上方。
    for (const side of ['right','left','above','below']) {
      const vertical=side==='above'||side==='below', right=side==='right';
      const w=width+(vertical?0:tip), h=height+(vertical?tip:0);
      const bx=vertical?clamp(faceX-Math.round(w*.5),a.l,a.r-w):right?Math.ceil(x+size*.52):Math.floor(x-size*.42-w);
      const by=vertical?(side==='above'?Math.floor(y-size*.96-h):Math.ceil(y+size*.08)):
        clamp(faceY-Math.round(height*.7),a.t,a.b-h);
      for (const offset of vertical ? [0,-Math.round(width*.31),Math.round(width*.31)] : [0, -18,18,-36,36]) {
        const box={x:Math.round(bx+(vertical?offset:0)),y:Math.round(by+(vertical?0:offset)),w,h};
        const aim=vertical?faceX-box.x:faceY-box.y;
        const span=vertical?width:height;
        if (aim<6 || aim>span+6 || !fits(box) || occupied(box)) continue;
        const ax=right?tip:0, ay=side==='below'?tip:0;
        return {...box,...body,ax,ay,side,vertical,aim:clamp(aim,19,span-21),
          input:{x:box.x+ax+16,y:box.y+ay+height-40,w:width-32,h:25}};
      }
    }
  }
  return null;
}
function comicInk(b,p,dots) {
  const ink=[], op=(...args)=>ink.push(args.join(' '));
  const {width:w,height:h,ax:l,ay:t,side,aim,vertical}=p;
  const [paper,edge,rose,shadow,hover,field,inkColor]=skin().bubble;
  const pos=side==='right'||side==='below';
  const base=vertical?(pos?t:t+h-3):(pos?l:l+w);
  // 画布只有描边折线。用逐渐变细的短线填出漫画尖角，并抹掉它与圆角框之间的接缝。
  function tail(color,inset) {
    for (let i=0;i<=tip-2-inset;i++) {
      const z=base+(pos?-1:1)*i;
      const mid=aim+(vertical?0:i*.38), radius=(tip-i)*.69-inset;
      if (radius<=0) break;
      const lo=rounded(mid-radius),hi=rounded(mid+radius);
      if (vertical) op('line',lo,z,hi,z,1.8,color);
      else op('line',z,lo,z,hi,1.8,color);
    }
  }
  op('rect',l,t+3,w,h-3,17,shadow);
  op('rect',l,t,w,h-3,17,edge);
  tail(edge,0);
  op('rect',l+1.9,t+1.9,w-3.8,h-6.8,15.2,paper);
  tail(paper,2);
  if (vertical) op('rect',aim-8,base-1,16,3,0,paper);
  else op('rect',base-1,aim-8,3,16,0,paper);
  const dot=(a,b,r)=>op('circle',l+a,t+b,r,rose);
  const py=b.chat?19:h/2-1;
  dot(21,py+3,4.4);
  for(const [a,d] of [[14,0],[18,-5],[24,-5],[28,0]]) dot(a,py+d,2.1);
  if (b.chat) {
    op('text',l+35,t+6,76,24,12.5,'l',edge,tr('釉团','Youtuan'));
    op('icon',l+w-30,t+12,12,'E711',edge);
    if (p.pages>1) {
      op('icon',l+w-107,t+12,12,'E76B',b.index?edge:'#DEBEB2');
      op('text',l+w-94,t+7,37,22,11.5,'c',edge,(b.index+1)+'/'+p.pages);
      op('icon',l+w-56,t+12,12,'E76C',b.index+1<p.pages?edge:'#DEBEB2');
    }
    op('rect',l+11,t+h-44,w-22,33,13,b.hover||editor===b?hover:field);
    if (b.wait) {
      for (let i=0;i<3;i++) op('circle',l+w/2-10+i*10,t+h-27-(dots===i?3:0),2.9,rose);
    } else {
      op('text',l+22,t+h-40,w-78,25,12.5,'l',edge,
        editor===b?tr('正在打开输入框','Opening…'):!chat.session?tr('打开聊天设置','Chat settings'):tr('回复釉团…','Reply to Youtuan…'));
      op('circle',l+w-29,t+h-27.5,12,rose);
      op('icon',l+w-35,t+h-33.5,12,'E724','#FFFFFF');
    }
  }
  const first=b.index*p.rows;
  p.lines.slice(first,first+p.rows).forEach((line,i)=>
    op('text',l+(b.chat?16:37),t+(b.chat?30+i*21:7+i*20),w-(b.chat?30:43),23,b.chat?14:13,'l',inkColor,line));
  return ink;
}
const dialogCommand='powershell.exe -NoLogo -NoProfile -NonInteractive -STA -File ".\\dialog.ps1" ';
let editor=null, lastTap=null, layoutRevision=0;
function showComic(text,wait=false) {
  // 模型文字只能出现在单行 text 指令末尾，不能带画布分隔符。
  const safe=text.replace(/[;\x00-\x1f\x7f|\u2028\u2029]/g,c=>c===';'?'；':c==='|'?'｜':' ');
  bubble={chat:true,index:0,text:safe,wait,until:now+(wait?40000:Math.min(26000,11000+90*[...safe].length))};
}
function drawSpeech() {
  if (!bubble) return Infinity;
  const b=bubble;
  if (!enabled('talk') || now>=b.until || visit) { hush(); return Infinity; }
  const layout=[x,y,size,layoutRevision].join('/');
  if (!b.box || b.layout!==layout) {
    if (b.chat && occupied({x:x-size*.4,y:y-size*.88,w:size*.87,h:size*.86})) {
      hush(); return Infinity;
    }
    const p=speechBox(b.text,b.chat);
    if (!p || (editor===b && b.box && (p.input.x!==b.box.input.x || p.input.y!==b.box.input.y ||
        p.input.w!==b.box.input.w || b.scale!==screen.scale))) {
      hush(); return Infinity;
    }
    b.box=p; b.scale=screen.scale; b.layout=layout;
    b.index=clamp(b.index,0,p.pages-1);
  }
  const p=b.box, dots=b.wait?Math.floor(now/260)%3:0;
  const key=[p.width,p.height,p.side,p.aim,b.index,dots,!!b.hover,editor===b,skin().id].join('/');
  const pos=[screen.id,p.x,p.y].join(',');
  if (b.key!==key || b.pos!==pos) {
    const patch={x:p.x,y:p.y};
    if (b.key!==key) Object.assign(patch,{w:p.w,h:p.h,hit:true,level:'desktop',draw:comicInk(b,p,dots)});
    paint('message',patch);
    b.key=key; b.pos=pos;
  }
  if (b.hover && !b.wait) b.until=Math.max(b.until,now+4000);
  return Math.min(b.wait?260:Infinity,b.until-now);
}
function chatTab() {
  page=1;
  panel(true);
  if (!panelOpen) desk.open(':plugin:youtuan');
}
async function replyHere() {
  if (!screen || screen.full || grab || editor || chat.prompting || chat.pending || chat.autoBusy) return;
  if (!enabled('talk') || chatProblem() || !chat.session) return chatTab();
  now=Date.now();
  if (game || visit) home();
  if (state==='hop' || state==='cross') sit(null,x);
  if (!quiet && !bubble?.chat) {
    heartsUntil=now+950;
    animate('emote',listening()?'groove':pick(['wave','tail']));
  } else if (!['rest','listen'].includes(state)) relax();
  if (!bubble?.chat) showComic(chat.history.at(-1)?.reply||tr('喵，我在听呢！','Meow, I’m listening!'));
  const b=bubble, generation=chat.generation;
  b.until=now+65000;
  editor=b;
  tick();
  if (bubble!==b || !b.box) { editor=null; return chatTab(); }
  const input=b.box.input;
  // 只传逻辑坐标、语言和取消标识。用户输入走宿主的 stdout 管道，不拼进命令行或落盘。
  const dims=[input.x,input.y,input.w,input.h,screen.w,screen.h].map(Math.round);
  let result,failed=false;
  try {
    if (!dims.every(Number.isSafeInteger)) throw Error('Invalid box');
    b.sessionId=Date.now();
    const origin=[screen.left,screen.top];
    const display=origin.every(Number.isSafeInteger)?' -MonitorX '+origin[0]+' -MonitorY '+origin[1]:'';
    const theme=skin().id==='cat'?'':' -Skin '+skin().id;
    const cmd=dialogCommand+dims.join(' ')+' '+tr('zh','en')+' -SessionId '+b.sessionId+display+theme;
    result=JSON.parse(await desk.run(cmd,{timeout:60}));
    if (!['send','cancel'].includes(result?.action)) throw Error('Invalid input');
  } catch { failed=true; }
  finally { editor=null; }
  if (bubble!==b || generation!==chat.generation || screen.full || grab) return;
  now=Date.now();
  b.until=now+8500;
  b.hover=false;
  tick();
  if (failed) return chatTab();
  const msg=result.action==='send' && typeof result.text==='string' && result.text.trim();
  if (msg && [...msg].length<=240) return sendChat(msg);
}
function speechEvent(e) {
  const b=bubble,p=b?.box;
  if (!p) return;
  const lx=e.x-p.x-p.ax,ly=e.y-p.y-p.ay;
  const zone=()=> {
    if (lx<0 || lx>p.width || ly<0 || ly>p.height) return '';
    if (b.chat && ly<32) {
      if (lx>p.width-41) return 'close';
      if (p.pages>1 && lx>p.width-119) return lx>p.width-75?'next':'prev';
    }
    return 'reply';
  };
  if (e.type==='enter' || e.type==='leave') {
    b.hover=e.type==='enter';
    if (b.hover) b.until=Math.max(b.until,now+4500);
  } else if (e.type==='down' && e.button===0) {
    b.press=zone();
  } else if (e.type==='up' && e.button===0 || e.type==='wheel') {
    const act=e.type==='wheel'?(e.delta>0?'prev':'next'):zone()===b.press?b.press:'';
    b.press='';
    if (act==='close') hush();
    else if (!b.wait && !editor) {
      if (act==='reply') return replyHere();
      if (act==='prev' || act==='next') {
        b.index=clamp(b.index+(act==='next'?1:-1),0,p.pages-1);
        b.until=now+14000;
      }
    }
  }
  tick();
}

function draw() {
  if (state==='between') return end-now;
  const c = clips[action], dt = Math.max(0,now-began);
  const stride=state==='run' && movement.fast ? 1.46 : 1;
  const frame = frameAt(c,state==='landed' ? dt+205 : state==='fall' ? 0 : dt*stride);
  if (gaze && (now-gaze.at>1000 || !enabled('pointer'))) gaze=null;
  if (state==='rest' && gaze && !quiet) frame.id=gaze.id;
  if (chase?.phase==='watch') frame.id=chase.dir>0?6:4;
  let foot = y;
  if (action==='groove' && lively() && !visit && !quiet) {
    foot-=Math.min(size*.075,Math.max(0,y-area().t-size)) * Math.sin(dt*Math.PI/370)**2;
  }
  if (state==='fall') foot = movement.feet+(y-movement.feet)*clamp(dt/(end-began),0,1)**2;
  if (action==='jump' && state!=='hop' && !visit) {
    const t = clamp((dt-305)/510,0,1);
    foot -= 4*t*(1-t)*clamp(y-area().t-size*.9,0,size*.55);
  }
  const sideBoxNow=dockTrip?.side && dockTrip.zone;
  const left=sideBoxNow?sideBoxNow.x:rounded(x-c.anchor[0]*size/320);
  const top=sideBoxNow?sideBoxNow.y:rounded(foot-c.anchor[1]*size/320);
  // 桌宠和气泡默认在应用窗口之下。拖动时原生窗口正捕获鼠标，不能切换
  // 它的层级（宿主会重建 HWND）。用透明的第 45 格保留捕获，另画可穿透的拎起姿势。
  const level=grab ? grab.level : visit ? 'top' : 'desktop';
  const carrying=!!grab?.moved && level==='desktop';
  const near=enabled('pointer') && !game && !quiet && !carrying ? Math.round(size*(lively()&&!visit?2.8:.8)) : 0;
  // 趴在底板上时裁掉底边，图标区域始终接收鼠标。
  const visibleH=dockTrip && !dockTrip.side && screen.dock && y<=screen.dock.y ? clamp(Math.floor(screen.dock.y-top),1,size) : size;
  const pos = [screen.id,left,top].join(','), pic = [skin().id,size,frame.id,near,level,carrying,visibleH].join('/');
  if (held && !carrying) { paint('held',null); held=false; }
  if (pic!==lastPic || pos!==lastPos) {
    const patch = {x:left,y:top};
    if (pic!==lastPic) Object.assign(patch,{w:size,h:visibleH,hit:true,near,level,draw:[sprite(carrying?45:frame.id,0,0,size)]});
    paint('kitten',patch);
    if (carrying) {
      const overlay={x:left,y:top};
      if (pic!==lastPic) Object.assign(overlay,{w:size,h:size,hit:false,level:'top',draw:[sprite(frame.id,0,0,size)]});
      paint('held',overlay);
      held=true;
    }
    lastPos=pos; lastPic=pic;
  }
  let delay = Math.min(frame.delay/stride,end-now,drawButterfly(),drawYarn(),drawPaw());
  if (lively() && action==='groove' && !visit && !quiet) delay=Math.min(delay,32);
  if (state==='run' || state==='cross' || state==='fall' || action==='jump' && dt>=300 && dt<815)
    delay = Math.min(delay,screen.saver ? 36 : 16);
  if (visit) delay=Math.min(delay,visit.until-now);
  delay=Math.min(delay,drawEffects(left,top));
  return Math.min(delay,drawSpeech());
}
function tick() {
  clearTimeout(tickId);
  now=Date.now();
  if (!screen || screen.full) return;
  if (grab && now-grab.since>60000 && now-grab.last>30000) {
    if (grab.moved) { rememberScreen();drop(x,y); }
    grab=null;
  }
  if (state==='sleep' && now>=napUntil && !(napKind==='idle' && (screen.idle || screen.saver))) wake();
  advance();
  const delay = draw();
  maybeInitiate();
  syncMenu();
  if (panelOpen) panel();
  const previewDelay=panelOpen && page===3 ? previewFrame().delay : Infinity;
  tickId=setTimeout(tick,clamp(Math.min(grab && !grab.moved ? 80 : delay,previewDelay),8,1000));
}

function menu() {
  const commands = [
    ['speak','和釉团聊天','Chat with Youtuan'],
    ['wardrobe','试衣间','Wardrobe'],
    ['pet','摸摸头','Pet'],
    ['jump','跳一下','Jump'],
    ['butterfly','扑蝴蝶','Chase a butterfly'],
    ['dockplay','去 Dock 玩','Play by the Dock'],
    ['run','跑一圈','Run'],
    ['nap',sleepy()?'叫醒釉团':'睡一觉',sleepy()?'Wake up':'Sleep'],
    ['top',visit?'离开顶栏':'去顶栏溜达',visit?'Leave top bar':'Visit top bar'],
    ['listen','听歌动作','Headphones'],
    ['game',game?'结束捉迷藏':'窗口捉迷藏',game?'Finish game':'Hide and seek'],
    ['perch','坐上窗沿','Sit on window'],
    ['home','回到桌面','Back to desktop'],
    ['quiet',quiet?'恢复自动活动':'暂停自动活动',quiet?'Resume roaming':'Pause roaming']
  ];
  if (displays.length>1) commands.splice(1,0,['nextscreen','去下一块屏幕','Move to next display']);
  return commands.map(([act,zh,en])=>({text:tr(zh,en),act}));
}
let menuKey='';
function syncMenu() {
  const key = [!!game,sleepy(),quiet,!!visit,displays.length].join(',');
  if (key===menuKey) return;
  menuKey=key;
  desk.menu(menu());
}
// 互动区固定三列，卡片短标签与右键菜单的完整描述分别排版。
let page=0;
const pages=[tr('陪我玩','Play'),tr('聊天','Chat'),tr('偏好设置','Settings'),tr('试衣间','Skins')];
const previews=[
  ['idle',tr('待机','Idle')],['wave',tr('挥爪','Wave')],['run_right',tr('跑步','Run')],
  ['listen',tr('听歌','Music')],['sleep',tr('睡觉','Sleep')]
];
let previewIndex=0, previewStart=now;
function previewFrame() {
  const clip=clips[previews[previewIndex][0]];
  return frameAt(clip,Math.max(0,Date.now()-previewStart)%clip.ms);
}
function wardrobe() {
  const selected=skin(), id=previewFrame().id;
  const data=[
    {tag:'columns',cols:3,items:skins.map(look=>{
      const active=selected===look;
      const draw=['rect 0 0 90 111 14 '+(active?'accent':'track'),
        'rect 2 2 86 107 12 '+look.bubble[0],sprite(id,7,6,76,look),
        'text 1 82 88 23 13 c '+look.bubble[1]+' '+look.name];
      if (active) draw.push('circle 78 12 9 accent','icon 72 6 12 E73E #FFFFFF');
      return [{tag:'canvas',act:'skin_'+look.id,w:90,size:111,draw}];
    })},
    {tag:'gap'},
    {tag:'select',options:previews.map(v=>v[1]),value:previews[previewIndex][1],act:'skin_preview'},
    {tag:'row',icon:'E73E',text:selected.name,right:tr('已穿戴','Equipped')},
    {tag:'slider',icon:'E740',text:tr('桌宠大小','Pet size'),act:'size',min:72,max:208,step:8,
      value:clamp(+desk.settings.size||128,72,208),right:clamp(+desk.settings.size||128,72,208)+' px'}
  ];
  if (aiEnabled()) {
    const match=selected.voice===styleId();
    data.push({tag:'row',icon:'E8BD',text:tr('推荐性格 · ','Voice · ')+styleLabels[styleIds.indexOf(selected.voice)],
      right:match?tr('使用中','In use'):tr('应用','Apply'),...(match?{}:{act:'match_voice'})});
  }
  return data;
}
const energies=[tr('悠闲','Relaxed'),tr('适中','Normal'),tr('活泼','Playful')];
const levels=['0.55','1','1.6'];
const switches=[
  ['roam','E7C1','随机跑动','Roam'],
  ['cross','E7F8','自动跨屏跑动','Roam across displays'],
  ['dockplay','E7F4','在 Dock 边玩耍','Dock play'],
  ['poke','E7C9','伸爪拨动图标','Poke Dock icons'],
  ['top','E74A','偶尔去顶栏散步','Visit the top bar'],
  ['pointer','E962','鼠标靠近与抚摸','Pointer and strokes'],
  ['listen','E7F6','跟我一起听歌','Listen along'],
  ['nap','E708','自动打盹','Auto nap'],
  ['seek','E721','主动捉迷藏','Start hide-and-seek'],
  ['perch','E8A7','松手落在窗沿','Land on windows'],
  ['talk','E8F2','对话气泡','Speech bubbles'],
  ['effects','E734','音符与互动动效','Notes and effects']
];
function options() {
  const size=clamp(+desk.settings.size||128,72,208);
  return [
    {tag:'slider',icon:'E740',text:tr('桌宠大小','Pet size'),act:'size',min:72,max:208,step:8,value:size,right:size+' px'},
    {tag:'select',text:tr('活跃度','Energy'),options:energies,value:energies[levels.indexOf(String(energy()))] || energies[1],act:'energy'},
    {tag:'gap'},
    ...switches.map(([name,icon,zh,en])=>({tag:'switch',icon,text:tr(zh,en),check:enabled(name),act:'pref_'+name}))
  ];
}
function controls() {
  const cards=[
    ['pet',14,'摸摸头','Pet'],
    ['run',31,'跑一圈','Run'],
    ['jump',37,'跳一下','Jump'],
    ['nap',sleepy()?5:21,sleepy()?'叫醒':'睡一觉',sleepy()?'Wake up':'Sleep'],
    ['listen',103,'听音乐','Music'],
    ['game',16,game?'结束游戏':'捉迷藏',game?'End game':'Hide & seek']
  ];
  const shortcuts=[
    ['top',visit?'E74B':'E74A',visit?'下顶栏':'去顶栏',visit?'Come down':'Top bar'],
    ['perch','E8A7','坐窗沿','Window'],
    ['home','E80F','回桌面','Home'],
    ['quiet',quiet?'E768':'E769',quiet?'继续':'安静',quiet?'Resume':'Pause']
  ];
  return [
    {tag:'columns',cols:3,items:cards.map(([act,id,zh,en])=>[
      {tag:'canvas',act,size:72,w:85,draw:[
        sprite(id,16,0,53),'text 0 52 85 20 13 c fg '+tr(zh,en)
      ]}
    ])},
    ...shortcuts.map(([act,icon,zh,en])=>({tag:'cell',cols:4,act,icon,right:tr(zh,en)})),
    {tag:'row',icon:'E7C9',act:'dockplay',text:tr('去 Dock 玩','Play by the Dock')},
    ...(displays.length>1?[{tag:'row',icon:'E7F8',act:'nextscreen',
      text:tr('去下一块屏幕','Move to next display'),right:(displays.indexOf(screen)+1)+' / '+displays.length}]:[])
  ];
}
// 聊天和主动搭话分别授权。最近四轮对话和临时密钥只存在当前插件实例内。
const styleIds=['gentle','playful','aloof','custom'];
const styleLabels=[tr('温柔','Gentle'),tr('活泼','Playful'),tr('傲娇','Aloof'),tr('自定义','Custom')];
const chat={
  session:null, history:[], pending:'', error:'', generation:0, server:'', voice:'',
  schedule:'', next:Infinity, last:0, autoBusy:false, moment:null, prompting:false, temporary:false
};
const aiEnabled=()=>String(desk.settings.ai)==='1';
const styleId=()=>styleIds.includes(desk.settings.style)?desk.settings.style:'gentle';
const persona=()=>String(desk.settings.persona||'').trim();
const modelName=()=>String(desk.settings.model||'').trim();
const shortText=(s,n)=>[...s].length>n?[...s].slice(0,n-1).join('')+'…':s;
const intervals=[5,15,30,60];
const intervalLabels=intervals.map(n=>n+tr(' 分钟',' min'));
const interval=()=>intervals.includes(+desk.settings.interval)?+desk.settings.interval:15;
const proactive=()=>aiEnabled() && String(desk.settings.proactive)==='1';
const autonomy=()=>aiEnabled() && String(desk.settings.autonomy)==='1';
const autoEnabled=()=>proactive() || autonomy();
let interaction=0, recentMove='';
function rememberMoment(text) {
  if (autoEnabled() && chat.session) chat.moment={at:now,text};
}
function planChat() {
  // 在原有动画时钟上检查到期时间。错过的时段不补发，也不积攒调用次数。
  chat.next=autoEnabled() && chat.session ?
    Math.max(Date.now()+60000,chat.last ? chat.last+interval()*60000 : 0) : Infinity;
}
function autoReady() {
  if ((!autonomy() && !(proactive() && enabled('talk'))) || !chat.session || !screen || screen.full ||
      screen.idle || screen.saver || quiet || grab || visit || game || bubble ||
      !['listen','rest'].includes(state)) return false;
  const cat={x:x-size*.43,y:y-size*.94,w:size*.96,h:size*.94};
  return !editor && !occupied(cat) && (autonomy() || !!speechBox('喵'.repeat(18),true));
}
function maybeInitiate() {
  if (now<chat.next || panelOpen || chat.pending || chat.autoBusy || chat.prompting || chat.error || chatProblem() || !autoReady()) return;
  sendChat(null,true);
}
function openingPrompt() {
  const hour=new Date(Date.now()).getHours();
  const time=hour<6?'深夜':hour<11?'早晨':hour<14?'中午':hour<18?'下午':'晚上';
  const detail=chat.moment && Date.now()-chat.moment.at<5*60000 ? chat.moment.text : '';
  const scene=listening()?'戴着耳机听歌':perch?'趴在窗沿':'在桌面休息';
  return '现在是'+time+'，'+skin().species+scene+'。'+detail+'。请以釉团的口吻主动搭句话，可以延续刚才的话题，'+
    '也可以从自己的小事聊起，不要重复提醒。最多一句，尽量在18字内。'+
    (desk.lang==='zh'?'用中文。':'Reply in English.')+'如果不适合开口，只回复 [skip]。';
}
function endpoint() {
  const base=String(desk.settings.endpoint||'').trim().replace(/\/+$/,'');
  // 不接受 URL 中的账号、查询串、片段或非本机明文地址。
  const match=/^(https?):\/\/([a-z0-9.-]+)(?::(\d{1,5}))?(\/[a-z0-9_./~-]*)?$/i.exec(base);
  if (!match || (match[3] && (+match[3]<1 || +match[3]>65535))) return '';
  if (match[1].toLowerCase()==='http' && !['127.0.0.1','localhost'].includes(match[2].toLowerCase())) return '';
  return base.endsWith('/chat/completions') ? base : base+'/chat/completions';
}
// 只持久化 DPAPI 密文或用户确认过的免密选择。恢复时不解密、不联网。
// 完整接口 URL 同时用于匹配记录和 DPAPI 绑定。不同的服务无法复用密钥。
const savedKey='aiConnection';
const validBlob=b=>typeof b==='string' && b.length>=128 && b.length<=8192 &&
  b.length%4===0 && /^[A-Za-z0-9+/]+={0,2}$/.test(b);
function savedConnection() {
  const c=desk.storage.get(savedKey,null);
  if (!c || c.v!==1 || c.site!==endpoint() || !c.site) return null;
  if (c.kind!=='anonymous' && !(c.kind==='dpapi' && validBlob(c.blob))) return null;
  const record={v:1,site:c.site,kind:c.kind,paused:!!c.paused,last:Number(c.last)||0};
  if (c.kind==='dpapi') record.blob=c.blob;
  return record;
}
function writeConnection(c) {
  try {
    if (c) desk.storage.set(savedKey,c);
    else desk.storage.remove(savedKey);
    return true;
  } catch {
    chat.error=tr('本地保存失败，请检查存储空间。','Could not update local storage.');
    return false;
  }
}
function startConnection(c) {
  clearChat(true);
  chat.session=c;
  const t=Date.now();
  chat.last=Math.max(chat.last,Number.isFinite(c.last) ? Math.min(t,c.last) : 0);
  planChat();
}
function rememberConnection(kind,blob) {
  const c={v:1,site:endpoint(),kind,paused:false,last:chat.last};
  if (kind==='dpapi') c.blob=blob;
  if (writeConnection(c)) startConnection(c);
}
function pauseConnection() {
  const c=chat.session?.kind && savedConnection();
  clearChat(true);
  if (c) writeConnection({...c,paused:true});
}
function credentialCommand(site,blob) {
  // DeskGlaze 直接创建进程。只传校验过的地址和密文，命令行永远不含明文密钥。
  if (!site || site!==endpoint() || (blob!==undefined && !validBlob(blob))) throw Error('Invalid binding');
  const mode=blob===undefined?'Prompt':'Unlock';
  const cmd='powershell.exe -NoLogo -NoProfile -NonInteractive -STA -File ".\\vault.ps1" -Mode '+
    mode+' -Site "'+site+'" -Language '+tr('zh','en');
  return blob===undefined?cmd:cmd+' -Blob '+blob;
}
async function promptCredential() {
  if (chat.prompting || chat.pending || chat.autoBusy || chatProblem()) return;
  const site=endpoint(), generation=++chat.generation;
  chat.prompting=true;
  chat.error='';
  panel(true);
  try {
    const raw=(await desk.run(credentialCommand(site),{timeout:60})).trim();
    if (generation!==chat.generation || site!==endpoint()) return;
    if (raw==='CANCEL') return;
    const blob=raw.startsWith('DPAPI:') && raw.slice(6);
    if (!validBlob(blob)) throw Error('Save failed');
    rememberConnection('dpapi',blob);
  } catch {
    if (generation===chat.generation)
      chat.error=tr('未能保存。请检查 Windows PowerShell 与脚本权限，或使用临时密钥。','Unable to save. Check Windows PowerShell or use a temporary key.');
  } finally {
    if (generation===chat.generation) chat.prompting=false;
    panel(true);
  }
}
async function unlockCredential(c) {
  const raw=(await desk.run(credentialCommand(c.site,c.blob),{timeout:12})).trim();
  if (!/^KEY:[\x21-\x7e]{1,2048}$/.test(raw)) throw Error('Cannot unlock');
  return raw.slice(4);
}

function clearChat(disconnect) {
  recentMove='';
  chat.generation++;
  chat.prompting=chat.temporary=false;
  chat.autoBusy=false;
  chat.moment=null;
  chat.pending=chat.error='';
  chat.history=[];
  if (disconnect) chat.session=null;
  if (bubble?.chat) hush();
  planChat();
}
function refreshChatConfig() {
  const server=JSON.stringify([aiEnabled(),endpoint(),modelName()]);
  const voice=JSON.stringify([styleId(),persona()]);
  if (chat.server!==server) {
    clearChat(true);
    const saved=savedConnection();
    if (aiEnabled() && modelName() && saved && !saved.paused) startConnection(saved);
  } else if (chat.voice!==voice) clearChat(false);
  chat.server=server;
  chat.voice=voice;
  const schedule=[proactive(),autonomy(),interval(),enabled('talk')].join(',');
  if (schedule!==chat.schedule) {
    if (chat.autoBusy) { chat.generation++; chat.autoBusy=false; if (bubble?.wait) hush(); }
    if (!autoEnabled()) chat.moment=null;
    chat.schedule=schedule;
    planChat();
  }
}
refreshChatConfig();

function chatPanel() {
  const settings={tag:'row',icon:'E713',text:tr('接口、模型和自定义风格','Model and personality'),right:tr('设置','Settings'),open:':settings:youtuan'};
  const info=text=>({tag:'text',size:12.5,dim:true,text});
  const data=[
    {tag:'switch',icon:'E8F2',text:tr('AI 聊天','AI chat'),check:aiEnabled(),act:'chat_toggle'},
    {tag:'select',options:styleLabels,value:styleLabels[styleIds.indexOf(styleId())],act:'chat_style'},
    settings
  ];
  if (aiEnabled()) {
    data.push({tag:'switch',act:'chat_actions',icon:'E8A7',text:tr('听懂动作指令','Act on requests'),check:enabled('aiact')},
      {tag:'switch',act:'chat_auto',icon:'E823',text:tr('主动搭话','Start chats'),check:proactive()},
      {tag:'switch',act:'chat_autonomy',icon:'E734',text:tr('AI 自主行动','AI chooses activities'),check:autonomy()});
    if (autoEnabled()) {
      data.push({tag:'select',act:'chat_interval',options:intervalLabels,value:intervalLabels[intervals.indexOf(interval())]},
        info(enabled('talk') || autonomy() ? tr('两项共用调用间隔，可能计费。','Shared interval. Provider fees may apply.')
          : tr('对话气泡已关，主动搭话暂停。','Enable speech bubbles to resume greetings.')));
    }
  }
  data.push({tag:'gap'});
  const saved=savedConnection();
  const hasSaved=!!desk.storage.get(savedKey,null);
  const forget={tag:'row',icon:'E74D',act:'chat_forget',text:tr('删除本机保存的连接','Forget saved connection')};
  const problem=chatProblem();
  if (problem) return data.concat([
    {tag:'row',bold:true,icon:'E946',text:tr('和釉团聊聊天','Chat with Youtuan')},info(problem),
    info(tr('手动发送或主动搭话时，会把对话和风格发给指定服务。','Messages and automatic greetings share chat and style with your provider.')),
    ...(hasSaved?[forget]:[])
  ]);
  if (chat.prompting) return data.concat([info(tr('请在 Windows 密钥窗口中确认。','Check the Windows key dialog.'))]);
  if (!chat.session) {
    data.push(
      {tag:'row',icon:'E72E',bold:true,text:tr('确认服务地址','Check your provider')},
      {tag:'text',size:12.5,text:endpoint()},
      {tag:'text',size:12.5,text:tr('模型  ','Model  ')+modelName()}
    );
    if (chat.temporary) {
      data.push(info(tr('输入时可见，重启后失效。留空提交可返回。','Visible while typing. Leave blank to go back.')),
        {tag:'input',icon:'E8D7',text:tr('仅本次使用的 API 密钥','Temporary API key'),act:'chat_connect'},
        {tag:'button',icon:'E8FB',text:tr('仅本次连接','Connect once'),act:'chat_connect'});
    } else {
      if (saved) data.push({tag:'row',icon:'E768',act:'chat_resume',text:tr('恢复已保存的连接','Resume saved connection')});
      if (hasSaved && !saved) data.push(info(tr('已保存其他连接。重新保存将替换旧记录。','Saving will replace your previous connection.')));
      data.push(info(tr('密钥由当前 Windows 账户加密。保存后自动重连。','Your Windows account protects the saved key. Reconnects on startup.')),
        {tag:'button',icon:'E72E',text:tr('加密保存密钥','Save key'),act:'chat_secure'},
        {tag:'button',icon:'E8FB',text:tr('免密连接','No key'),act:'chat_anonymous'},
        {tag:'row',icon:'E8D7',text:tr('仅本次使用临时密钥','Use a temporary key'),act:'chat_once'});
    }
  } else {
    const prev=chat.history[chat.history.length-1];
    if (chat.pending || prev?.user) data.push(
      {tag:'row',icon:'E77B',text:tr('我','Me'),bold:true},
      {tag:'text',text:chat.pending||prev.user,size:13}
    );
    data.push(
      {tag:'row',icon:'EB52',color:'#E87684',text:tr('釉团','Youtuan'),bold:true},
      {tag:'text',size:13,text:chat.pending||chat.autoBusy?tr('正在想怎么回答你…','Thinking…'):
        prev?.reply||tr('喵，我在听。今天过得怎么样？','Meow, I’m listening. How was your day?')},
      {tag:'gap'}
    );
    if (enabled('talk') && !chat.pending && !chat.autoBusy)
      data.push({tag:'row',act:'speak',icon:'E8F2',text:tr('在釉团身边聊天','Chat by Youtuan'),right:tr('单击釉团','Click pet')});
    if (!chat.pending && !chat.autoBusy) data.push(
      {tag:'input',act:'chat_send',icon:'E8F2',text:tr('和釉团说句话，回车发送','Message Youtuan, then press Enter')},
      {tag:'button',act:'chat_send',icon:'E724',text:tr('发送','Send')}
    );
    data.push(
      {tag:'button',act:'chat_clear',icon:'E74D',text:tr('清空','Clear')},
      {tag:'button',act:'chat_end',icon:'E8D7',text:tr('断开','End')}
    );
    if (proactive() && !chat.pending && !chat.autoBusy)
      data.push({tag:'row',icon:'E734',act:'chat_now',text:tr('让釉团先说一句','Ask Youtuan to start')});
    if (autonomy() && !chat.pending && !chat.autoBusy)
      data.push({tag:'row',icon:'E768',act:'chat_pick',text:tr('现在让釉团选个动作','Choose an activity now')});
    if (!chat.pending && !chat.autoBusy) {
      const current=chat.session.kind==='dpapi'?tr('密钥已加密 · 自动重连','Encrypted · auto reconnect'):
        chat.session.kind==='anonymous'?tr('免密 · 自动重连','Keyless · auto reconnect'):tr('仅本次连接','Session only');
      data.push({tag:'row',icon:'E72E',text:current,act:'chat_secure',right:tr('更换密钥','Set key')});
    }
  }
  if (hasSaved && !chat.session && !chat.temporary) data.push(forget);
  if (chat.error) data.push({tag:'text',size:12.5,text:chat.error});
  return data;
}
function chatProblem() {
  if (!aiEnabled()) return tr('打开 AI 聊天后，设置兼容 Chat Completions 的接口地址和模型名称。','Enable chat and set a Chat Completions endpoint and model.');
  if (!endpoint()) return tr('请填写 HTTPS 接口地址或本机 HTTP 地址，包含版本路径。','Use an HTTPS or local HTTP base URL including the API version.');
  if (!modelName()) return tr('请在设置里填入模型名称，核对接口地址。','Set your model ID and check your endpoint in Settings.');
  if (styleId()==='custom' && !persona()) return tr('请在设置里写下你希望釉团如何说话，例如「像一位爱讲冷笑话的朋友」。','Describe a custom voice in Settings, e.g. “A friend who loves puns.”');
  return '';
}
function personality() {
  const styles={
    gentle:skin().id==='fox'?'温柔细心，会倾听，偶尔轻声哼唧。':'温柔细心，会倾听，偶尔轻声说喵。',
    playful:'活泼好奇，喜欢小小的玩笑和俏皮的'+skin().species+'语气。',
    aloof:'有点傲娇，嘴硬心软，关心对方，不挖苦人。',
    custom:persona()
  };
  return '你是桌宠'+skin().species+'釉团（Youtuan）。用对方的语言简短自然地回答，一到两句话。'+
    '不声称能读取用户屏幕或控制电脑。说话风格为「'+styles[styleId()]+'」。'+
    '开头可用一个动作标记 [wave]、[heart]、[jump]、[tail] 或 [peek]，接着写纯文本。';
}
function showReply(reply,mood) {
  if (!screen || screen.full || grab || game || sleepy() || visit ||
      !['rest','listen','greeting','emote','run','preview','wake'].includes(state)) return;
  now=Date.now();
  const motion={wave:'wave',heart:'tail',jump:'jump',tail:'tail',peek:'peekaboo'}[mood]||
    (styleId()==='playful'||lively()?pick(['wave','jump','tail','peekaboo']):'wave');
  if (!quiet && mood==='heart') heartsUntil=now+1650;
  if (!quiet) animate('emote',listening()?'groove':motion);
  if (enabled('talk')) showComic(reply);
  tick();
}
function chatAction(act,text='') {
  if (page!==1) return;
  if (act==='chat_toggle' && ['0','1'].includes(text)) return desk.set('ai',text);
  if (act==='chat_auto' && ['0','1'].includes(text)) return desk.set('proactive',text);
  if (act==='chat_actions' && ['0','1'].includes(text)) return desk.set('aiact',text);
  if (act==='chat_autonomy' && ['0','1'].includes(text)) return desk.set('autonomy',text);
  if (act==='chat_interval' && intervalLabels.includes(text)) return desk.set('interval',String(intervals[intervalLabels.indexOf(text)]));
  if (act==='chat_style' && styleLabels.includes(text)) return desk.set('style',styleIds[styleLabels.indexOf(text)]);
  if (act==='chat_forget') {
    clearChat(true);
    writeConnection(null);
  } else if (act==='chat_end') pauseConnection();
  else if (act==='chat_clear') clearChat(false);
  else if (chatProblem()) return;
  else if (act==='chat_secure') return promptCredential();
  else if (act==='chat_resume' && !chat.session) {
    const saved=savedConnection();
    if (saved) rememberConnection(saved.kind,saved.blob);
  } else if (act==='chat_anonymous' && !chat.session) rememberConnection('anonymous');
  else if (act==='chat_once' && !chat.session) chat.temporary=true;
  else if (act==='chat_connect' && !chat.session && chat.temporary) {
    const token=text.trim();
    if (!token) chat.temporary=false;
    else if (!/^[\x21-\x7e]{1,2048}$/.test(token)) chat.error=tr('请检查密钥格式。','Check the key format.');
    else startConnection({token});
  } else if (act==='chat_now' && proactive() && chat.session && !chat.pending && !chat.autoBusy) {
    return sendChat(null);
  } else if (act==='chat_pick' && autonomy() && chat.session && !chat.pending && !chat.autoBusy) {
    return sendChat(null,false,true);
  } else if (act==='chat_send' && chat.session && !chat.pending && !chat.autoBusy && text.trim()) {
    const msg=text.trim();
    if ([...msg].length>240) chat.error=tr('一次最多发送 240 个字。','Keep your message within 240 characters.');
    else return sendChat(msg);
  }
  panel(true);
}
// 模型只能选一个已知的宠物动作。模型文字不传给菜单、命令行或系统设置。
const moves={
  sleep:'睡觉',wake:'醒来',seek:'窗口捉迷藏',dock:'和 Dock 图标玩',run:'跑一圈',
  butterfly:'扑蝴蝶',top:'去顶栏',clock:'去时钟旁边',island:'去灵动岛旁边',cross:'跑到另一块屏幕',perch:'坐窗沿',home:'回桌面',listen:'戴耳机',
  wave:'挥爪',heart:'爱心',jump:'跳一下',tail:'摇尾巴',peek:'捂眼偷看'
};
const expressions=['wave','heart','jump','tail','peek'];
function requestedMove(text) {
  // 明确短指令优先，即使兼容模型只给了普通台词也能执行。否定句和叙述不套用。
  const s=text.trim().toLowerCase().replace(/^(?:釉团|墨夜黑猫|赤焰小狐|小狐狸|黑猫|小猫咪?|猫咪|[，, ])+/,'')
    .replace(/^(?:请你|请|你|快点|快|赶紧|陪我|我们|一起|来|去)+/,'').replace(/[吧呀啦哦嘛啊呢！!。~～ ]+$/,'');
  const keys=[
    ['sleep',/^(?:睡觉|睡一觉|睡会儿?|睡一会儿?|打个盹|休息一下|go to sleep|sleep)$/],
    ['wake',/^(?:醒来?|醒醒|起床|wake up)$/],
    ['seek',/^(?:玩(?:个|一下)?)?(?:捉迷藏|躲猫猫|躲起来|藏起来|hide and seek)$/],
    ['dock',/^(?:拨一拨|拨动|拨拨|拍一拍|拍|玩玩|玩|和|找|到)?dock(?:栏)?(?:上|边|旁|的)?(?:图标)?(?:玩|玩玩|玩耍|玩一下|玩球)?$/i],
    ['butterfly',/^(?:抓|扑|追)(?:小)?蝴蝶$/],['top',/^(?:上)?顶栏(?:玩|散步)?$/],
    ['clock',/^(?:到)?(?:顶栏)?时钟旁(?:边)?$/],['island',/^(?:到)?灵动岛旁(?:边)?$/],
    ['cross',/^(?:跑|溜|换)?(?:到|去)?(?:另一[个块台]?屏幕?|副屏|下[个块]屏幕?|另一个显示器|另一台显示器)$/],
    ['perch',/^(?:坐|趴)(?:在|到|上)?窗沿(?:上)?$/],['home',/^(?:回来|回家|回到?桌面)$/],
    ['run',/^跑(?:一圈|两圈|跑|一下|步)$/],['listen',/^(?:听歌|听音乐|戴耳机)$/],
    ['jump',/^跳(?:一下|一跳|起来)$/],['tail',/^摇(?:摇)?尾巴$/],['wave',/^挥(?:挥)?(?:手|爪)$/]
  ];
  return keys.find(([,match])=>match.test(s))?.[0];
}
function choices(automatic) {
  if (!automatic) return Object.keys(moves);
  const list=expressions.slice();
  if (!listening() && enabled('nap')) list.push('sleep');
  if (enabled('roam')) {
    list.push('run');
    if (enabled('effects')) list.push('butterfly');
    if (dockRoute(false)) list.push('dock');
    if (enabled('cross') && now>=nextCross && displays.some(v=>v!==screen && !v.full && !v.saver && !v.idle)) list.push('cross');
  }
  if (enabled('top') && !perch && topPaths().length) list.push('top');
  if (enabled('seek') && chooseSite(null)) list.push('seek');
  if (enabled('perch') && windows().some(w=>floorRange(w))) list.push('perch');
  if (perch) list.push('home');
  return list;
}
function movePrompt(list,automatic,silent) {
  const tags=list.map(id=>'['+id+']'+moves[id]).join('、');
  if (!automatic) return '如果最后一条消息明确要求你做动作，开头输出对应的单个标记，然后一句回应。'+
    '不要把用户自己的计划、否定、引述或过去的对话当成指令。可选：'+tags+'。例如“去睡觉”回复“[sleep] 晚安喵”。';
  return '你可以为自己选一个动作。开头只选一个标记：'+tags+'，或 [skip] 保持原样。'+
    (silent?'只输出标记，不要说话。':'标记后可附一句简短台词，也可以只做动作。');
}
function decisionContext() {
  const detail=chat.moment && Date.now()-chat.moment.at<300000 ? chat.moment.text : '';
  return '现在约'+new Date(Date.now()).getHours()+'点。'+(listening()?'正在听歌':perch?'在窗沿上':'在桌面上')+
    '，活跃度'+(lively()?'活泼':energy()<.8?'悠闲':'适中')+'。'+detail+
    (recentMove?'。上次选了'+moves[recentMove]+'，可以换个花样。':'');
}
function performMove(id,automatic) {
  if (!screen || screen.full || grab || editor || state==='fall' || state==='hop') return false;
  if (automatic && (quiet || screen.idle || screen.saver || sleepy() || visit || game || !choices(true).includes(id))) return false;
  if (id==='wake') {
    if (!sleepy()) return false;
    hush(); wake(); return true;
  }
  if (id==='home') { home();return true; }
  if (game) home();
  if (visit) leaveTop();
  if (sleepy()) relax();
  if (id==='seek' && !chooseSite(null)) return false;
  if (id==='perch' && !windows().some(w=>floorRange(w))) return false;
  if (id==='cross') return travel(!automatic);
  if (id==='top' && !topPaths().length) return false;
  if (id==='dock' && !dockRoute(!automatic)) return false;
  if (id==='butterfly' && (!enabled('effects') || quiet)) return false;
  hush();
  gaze=null;
  if (id==='sleep') nap(automatic?'ai':'manual');
  else if (id==='seek') seek(!automatic);
  else if (id==='dock') return startDock(!automatic);
  else if (id==='butterfly') return beginChase(null,!automatic);
  else if (id==='perch') goPerch();
  else if (id==='top') return goTop(!automatic);
  else if (id==='clock'||id==='island') return goTop(!automatic,null,id);
  else if (id==='listen') animate('preview','listen',clips.listen.ms*2);
  else if (id==='run') run();
  else if (expressions.includes(id)) {
    if (id==='heart') heartsUntil=now+1600;
    animate('emote',{wave:'wave',heart:'tail',jump:'jump',tail:'tail',peek:'peekaboo'}[id]);
  } else return false;
  return true;
}
function acceptResponse(clean,ctx) {
  const {user,background,automatic,silent,list,waiting,turn}=ctx;
  now=Date.now();
  if (!user && (clean==='[skip]' || turn!==interaction || (background && (panelOpen || !autoReady())))) return;
  const mark=clean.match(/^\[([a-z]+)\]\s*/);
  const tag=mark && Object.prototype.hasOwnProperty.call(moves,mark[1])?mark[1]:'';
  let reply=shortText((tag?clean.slice(mark[0].length):clean).trim(),240);
  const direct=user && enabled('aiact') && requestedMove(user);
  const blocked=user && /别|不要|不许|不用|禁止|不能|不想|我(?:要|想|该|准备|打算)(?:去)?睡|don't|do not/i.test(user.replace(/要不要/g,''));
  const allowed=turn===interaction && (!waiting || bubble===waiting) && (user?enabled('aiact'):automatic && autonomy());
  const chosen=allowed && !blocked && !/^\[[a-z]+\]/.test(reply) &&
    (direct || (list.includes(tag) && (automatic || !expressions.includes(tag)) && tag));
  const acted=chosen && performMove(chosen,automatic);
  if (acted && direct && tag && tag!==direct && !expressions.includes(tag)) reply='';
  if (acted) recentMove=chosen;
  if (silent) {
    if (waiting && bubble===waiting) hush();
    if (!background && !acted) say('我想先歇一会儿','Taking a breather');
    tick(); return;
  }
  if (chosen && !acted) {
    reply=chosen==='seek'?tr('给我留些窗沿空隙，我才藏得住呀。','Leave me a little space around a window.') :
      chosen==='dock'?tr('要露出 Dock，还要有空地让我跑过去哦。','I need a clear path to the Dock.') :
      chosen==='cross'?tr('没有其他可用的屏幕啦。','No other available display.') :
      chosen==='wake'?tr('已经醒啦！','I’m awake!'):
      tr('现在不太方便，给我留一点空地再试试吧。','I need an open spot to do that.');
  }
  if (acted && !reply && !user) { tick(); return; }
  if (acted && !reply) reply=tr('好呀，'+moves[chosen]+'！','Okay!');
  if (!reply) { chat.error=tr('未收到文字回复，请检查模型格式。','No text reply. Check the model format.'); return; }
  chat.history=chat.history.concat({user,reply}).slice(-4);
  if (acted) {
    if (!game && !visit) {
      const line=shortText(reply.replace(/[;|\u2028\u2029]/g,' '),24);
      say(line,line,3200);
    }
    tick();
  } else if (turn===interaction && (!waiting || bubble===waiting || chosen)) {
    showReply(reply,expressions.includes(tag) && !blocked?tag:null);
  }
}
async function sendChat(user,background=false,pickNow=false) {
  if (!chat.session || editor || chat.pending || chat.autoBusy || chat.prompting || chatProblem()) return;
  if (pickNow && (!screen || screen.full || quiet || screen.idle || screen.saver || grab || game || visit || sleepy())) return;
  const generation=++chat.generation;
  const connection=chat.session;
  const turn=interaction;
  const automatic=autonomy() && (background || pickNow);
  const silent=automatic && (pickNow || !proactive() || !enabled('talk') || !speechBox('喵'.repeat(18),true));
  const list=automatic || (user && enabled('aiact')) ? choices(automatic) : [];
  const policy=list.length?movePrompt(list,automatic,silent):'';
  const messages=[{role:'system',content:(silent?'你是桌宠'+skin().species+'釉团。':personality())+policy}];
  for (const item of silent?[]:chat.history) {
    messages.push({role:'user',content:item.user||'请主动搭话。'});
    messages.push({role:'assistant',content:item.reply});
  }
  messages.push({role:'user',content:user||(silent?decisionContext():openingPrompt()+(automatic?decisionContext():''))});
  const headers={'Content-Type':'application/json'};
  chat.pending=user||'';
  chat.autoBusy=!user;
  chat.error='';
  let waiting=null;
  if (!background && !silent && screen && !screen.full && !grab && !visit && !game && enabled('talk') &&
      ['rest','run','emote','greeting','listen','wake','preview'].includes(state)) {
    now=Date.now();
    if (state==='run' || state==='preview' || state==='wake') relax();
    showComic(tr('让我想一想喵','Let me think…'),true);
    waiting=bubble;
    tick();
    if (!waiting.key) waiting=null;
  }
  panel(true);
  try {
    if (connection.kind==='dpapi') {
      let token;
      try { token=await unlockCredential(connection); }
      catch {
        if (generation!==chat.generation) return;
        const visible=waiting && bubble===waiting;
        pauseConnection();
        chat.error=tr('无法解密，自动连接已暂停。请用原 Windows 账户重试或重新保存。','Cannot unlock. Retry with the original Windows account or replace the key.');
        if (visible) showReply(chat.error);
        panel(true);
        return;
      }
      if (generation!==chat.generation || connection.site!==endpoint()) return;
      if (background && (turn!==interaction || panelOpen || !autoReady())) {
        chat.autoBusy=false;
        planChat();
        panel(true);
        return;
      }
      headers.Authorization='Bearer '+token;
    } else if (connection.token) headers.Authorization='Bearer '+connection.token;
    chat.last=Date.now();
    planChat();
    if (connection.kind && autoEnabled()) writeConnection({...connection,last:chat.last});
    const result=await fetch(endpoint(),{method:'POST',headers,
      body:JSON.stringify({model:modelName(),messages,stream:false,max_tokens:silent?80:180})});
    if (generation!==chat.generation) return;
    if (!result.ok) {
      if (result.status===401 || result.status===403) {
        const visible=waiting && bubble===waiting;
        pauseConnection();
        chat.error=tr('认证失败，请重新输入密钥。','Authentication failed. Check your key.');
        if (visible) showReply(chat.error);
      } else chat.error=tr('请求失败，请检查模型和接口。','Check your model and endpoint.')+' HTTP '+Number(result.status);
    } else {
      const data=await result.json();
      if (generation!==chat.generation) return;
      const content=data?.choices?.[0]?.message?.content;
      const clean=typeof content==='string'?content.replace(/[\x00-\x1f\x7f]/g,' ').replace(/\s+/g,' ').trim():'';
      if (!clean) chat.error=tr('未收到文字回复，请检查模型格式。','No text reply. Check the model format.');
      else acceptResponse(clean,{user,background,automatic,silent,list,waiting,turn});
    }
  } catch {
    if (generation!==chat.generation) return;
    chat.error=tr('连接超时或回复格式有误，请检查服务。','Connection or response error. Check the service.');
  }
  chat.pending='';
  chat.autoBusy=false;
  if (waiting && bubble===waiting) {
    if (chat.error) showReply(chat.error);
    else hush();
  }
  panel(true);
}

function panel(force=false) {
  const key=[page,skin().id,page===3?previewFrame().id:null,state,hits,pats,quiet,!!perch,game?.score,!!visit,visit?.path.island,
    displays.length,displays.indexOf(screen),!!journey,!!dockTrip].join(',');
  if (!force && key===panelKey) return;
  panelKey=key;
  const status = game ? tr('找到 '+game.score+' / 5','Found '+game.score+' / 5') :
    journey ? tr('跨屏跑动','Crossing') : dockTrip ? tr('在 Dock 玩','Dock play') :
    sleepy() ? tr('睡着了','Sleeping') : quiet ? tr('安静陪伴','Paused') :
    state==='listen' || state==='preview' ? tr('一起听歌','Listening') :
    visit ? (visit.path.island ? tr('灵动岛旁','By the island') : tr('顶栏散步','Top bar')) :
    perch ? tr('在窗沿上','On a window') : tr('在桌面上','On desktop');
  const title = tr('釉团','Youtuan');
  const id=game?16:sleepy()?21:state==='listen'||state==='preview'?103:0;
  const count=n=>n>9999?'9999+':String(n);
  desk.panel([
    {tag:'canvas',size:82,w:320,act:'pet',draw:[
      sprite(id,0,0,82),
      'text 94 9 100 30 20 l fg '+title,
      'rect 198 11 116 26 13 track',
      'text 200 11 112 26 12.5 c fg '+status,
      'icon 95 52 14 EB52 #E87684',
      'text 116 46 91 26 12.5 l fg2 '+tr('摸头 ','Pats ')+count(pats),
      'icon 208 52 14 E721 accent',
      'text 229 46 91 26 12.5 l fg2 '+tr('找到 ','Found ')+count(hits)
    ]},
    ...(typeof desk.set==='function' ? [
      {tag:'select',options:pages,value:pages[page],act:'page'}
    ] : [{tag:'row',icon:'E713',text:pages[2],open:':settings:youtuan'}]),
    {tag:'gap'},
    ...(page===3 ? wardrobe() : page===2 ? options() : page===1 ? chatPanel() : controls())
  ]);
}

desk.on('media', e=>{
  // 不读取或存储歌名、歌手等元数据。
  const on=e.playing===true || e.playing===1;
  if (playing===on) return;
  playing=on;
  if (!screen || screen.full) return;
  tick();
});
desk.on('space', s=>{
  now = Date.now();
  layoutRevision++;
  const initial = !screen, wasFull = screen?.full, oldIdle=screen?.idle;
  displays=Array.isArray(s.screens)?s.screens.filter(v=>v?.id && v.w>0 && v.h>0):[];
  const desired=grab?.moved?screen.id:wanted;
  s=screenOf(desired) || displays.find(v=>v.home) || displays[0] || s;
  if (!initial && screen.id!==s.id) changeScreen(s);
  if (editor && (screen.left!==s.left || screen.top!==s.top || screen.w!==s.w || screen.h!==s.h)) hush();
  screen=s;
  syncMenu();
  if (s.full) {
    if (journey) relax();
    interaction++;
    clearTimeout(tickId);
    grab=gaze=null;
    leaveTop();
    erase();
    if (panelOpen) panel();
    return;
  }
  if (initial) x=s.w*.76;
  if (wasFull && (game || state==='pickup' || state==='drag' || state==='fall')) home();
  updateLayout();
  if (oldIdle && !s.idle && sleepy() && napKind==='idle' && !s.saver) wake();
  if (s.idle && !oldIdle && game && !game.manual) home();
  if (s.idle && enabled('nap') && !listening() && !quiet && !grab && !game && (!oldIdle || now>restUntil) && (state==='rest' || state==='run')) nap('idle');
  if (initial) {
    animate('greeting','wave');
    say('你好，我是釉团','Hi, I’m Youtuan');
  }
  tick();
});
desk.on('layer', e=>{
  if (!screen || screen.full) return;
  now=Date.now();
  const dragging=e.name==='kitten' && grab && (e.type==='move'||e.type==='up') && e.button===0;
  if (!dragging && e.screen && e.screen!==screen.id) return;
  if (dragging && e.over && Number.isFinite(e.over.x) && Number.isFinite(e.over.y)) {
    const target=screenOf(e.over.screen);
    if (target && !target.full) {
      if (target!==screen) changeScreen(target,true);
      e={...e,x:e.over.x,y:e.over.y};
    } else if (e.screen!==screen.id) {
      if (e.type==='move') return;
      e={...e,x,y};
    }
  }
  if (e.name==='message') return speechEvent(e);
  if (e.name!=='kitten') return;
  if (['near','far','wheel'].includes(e.type)) {
    if (e.type==='wheel' && (state==='hop'||state==='cross')) return;
    pointerEvent(e);
    tick();
    return;
  }
  if (e.button!==0) return;
  if (e.type==='down') {
    interaction++;
    if (chat.autoBusy) {
      chat.generation++;
      chat.autoBusy=false;
      if (bubble?.wait) hush();
      planChat();
      panel(true);
    }
    gaze=null;
    grab={screen:screen.id,x:e.x,y:e.y,since:now,last:now,moved:false,level:visit?'top':'desktop'};
  } else if (grab && (e.type==='move' || e.type==='up' && (grab.moved || grab.screen!==screen.id) && e.over)) {
    grab.last=now;
    if (!grab.moved) {
      if (grab.screen===screen.id && Math.hypot(e.x-grab.x,e.y-grab.y)<5) return;
      lastTap=null;
      if (bubble?.chat) hush();
      game=perch=visit=null;
      size=desktopSize();
      grab.moved=true;
      animate('pickup','pickup');
      say('飞起来啦！','Wheee!',1200);
    }
    x=clamp(e.x,size*.38,screen.w-size*.43);
    const island=screen.island;
    const avoid = island && x+size*.43>island.x && x-size*.38<island.x+island.w;
    const top=Math.max(area().t,avoid?island.y+island.h:0);
    y=clamp(e.y,top+size*.105,screen.h-size*.84);
  }
  if (e.type==='up' && grab) {
    const moved=grab.moved;
    const click=Math.hypot(e.x-grab.x,e.y-grab.y)<5;
    grab=null;
    if (moved) {
      rememberScreen();
      const b=screen.bar;
      if (!(b && e.y<=b.y+b.h+3 && goTop(true,e.x))) drop(x,y);
    }
    else if (click && state!=='fall') {
      if (state==='hop' || state==='cross') sit(null,x);
      if (aiEnabled() && !game && !sleepy()) {
        lastTap=null;
        if (!editor && !chat.pending && !chat.autoBusy && !chat.prompting) return replyHere();
      } else {
        if (lastTap && now-lastTap.at<=420 && Math.hypot(e.x-lastTap.x,e.y-lastTap.y)<12 && !game) {
          lastTap=null;
          return replyHere();
        }
        lastTap=game||sleepy()?null:{x:e.x,y:e.y,at:now};
        pet();
      }
    }
  } else if (!grab) return;
  tick();
});
desk.on('act',({act,text})=>{
  if (act==='wardrobe') {
    page=3;previewStart=Date.now();panel(true);
    if (!panelOpen) desk.open(':plugin:youtuan');
    return;
  }
  if (act==='skin_preview') {
    const index=previews.findIndex(v=>v[1]===text);
    if (index<0) return;
    previewIndex=index;previewStart=Date.now();
    panel(true);
    if (panelOpen && screen && !screen.full) tick();
    return;
  }
  if (act==='match_voice' && aiEnabled()) return desk.set('style',skin().voice);
  const chosen=skins.find(s=>act==='skin_'+s.id);
  if (chosen) return desk.set('skin',chosen.id);
  if (act==='speak') return replyHere();
  if (act==='page') {
    page=Math.max(0,pages.indexOf(text));
    if (page===3) previewStart=Date.now();
    return panel(true);
  }
  if (act.startsWith('chat_')) return chatAction(act,text);
  if (act==='size' && Number.isFinite(+text)) return desk.set('size',clamp(Math.round(+text/8)*8,72,208));
  if (act==='energy' && energies.includes(text)) return desk.set('energy',levels[energies.indexOf(text)]);
  if (switches.some(([name])=>act==='pref_'+name) && ['0','1'].includes(text))
    return desk.set(act.slice(5),text);
  if (act==='nextscreen' && screen && !grab && displays.length>1) {
    now=Date.now();
    interaction++;
    if (!travel(true)) say('其他屏幕正在全屏','Other displays are fullscreen');
    return tick();
  }
  if (!screen || screen.full || grab) return;
  now=Date.now();
  interaction++;
  if (bubble?.chat && act!=='pet') hush();
  if (state==='hop' || state==='cross') { sit(null,x); relax(); }
  if (act==='quiet') {
    quiet=!quiet;
    if (quiet && (game || state==='run' || visit)) home();
    if (quiet && sleepy() && napKind!=='manual') wake();
    say(quiet?'陪你安静一会儿':'一起玩吧',quiet?'Quiet time':'Let’s play');
  } else if (act==='game') {
    if (game) home();
    else seek(true);
  } else if (act==='home') home(['回来啦','I’m back!']);
  else {
    if (game) home();
    if (act==='top') visit?leaveTop():goTop(true);
    if (act==='listen') animate('preview','listen',clips.listen.ms*2);
    if (act==='perch') goPerch();
    if (act==='run') run();
    if (act==='dockplay' && !startDock(true)) say('需要露出 Dock 和空地哦','I need room by the Dock');
    if (act==='jump') animate('emote','jump');
    if (act==='butterfly') {
      leaveTop();
      if (quiet) say('先恢复自动活动吧','Resume play first');
      else if (!enabled('effects')) say('打开互动动效吧','Enable effects first');
      else if (!beginChase(null,true)) say('给我留点空地吧','I need a little room');
      else nextHunt=now+24000;
    }
    if (act==='nap') sleepy()?wake():nap('manual');
    if (act==='pet') pet();
  }
  tick();
  panel();
});
desk.on('set',()=>{
  now=Date.now();
  refreshChatConfig();
  panelKey='';
  if (panelOpen) panel(true);
  if (!screen || screen.full) return;
  if (energy()!==previousEnergy) {
    previousEnergy=energy();
    if (lively() && !grab && !game && !visit && !quiet && !sleepy() && !bubble?.chat &&
        !screen.idle && !screen.saver && ['rest','listen','emote','run','greeting'].includes(state)) {
      nextHunt=now+2800;
      heartsUntil=now+1200;
      animate('emote',listening()?'groove':'jump');
    }
  }
  if (!enabled('seek') && game && !game.manual) home();
  if (!enabled('nap') && sleepy() && napKind!=='manual') wake();
  if (!enabled('roam') && state==='run') relax();
  updateLayout();
  tick();
});
desk.on('show',()=>{panelOpen=true;panel(true);});
desk.on('hide',()=>{panelOpen=false;});
desk.bar({icon:'E734',text:tr('釉团','Youtuan')});
syncMenu();
panel();
