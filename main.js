// 釉团 · DeskGlaze API 8。所有坐标均为所在屏幕的逻辑像素。
// 三款外观共用 320 坐标系、帧号与动作时序。图集已处理好方向和窗口裁切。
'use strict';
const clips = JSON.parse(desk.readText('clips.json'));
for (const c of Object.values(clips)) c.ms = c.frames.reduce((sum, f) => sum + f[1], 0);
const tr = (zh, en) => desk.lang === 'zh' ? zh : en;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const random = (a, b) => a + Math.random() * (b-a);
const pick = xs => xs[Math.floor(random(0, xs.length))];
// 普通插件最多 32 个宿主字段。「奇遇」的独立开关随插件数据保存。
const funPrefs={...desk.storage.get('funPrefs',{})};
const enabled = key => String(desk.settings[key] ?? funPrefs[key] ?? (key==='pin'?0:1)) !== '0';
const petLevel = () => enabled('pin') ? 'top' : 'desktop';
const catLevel = () => visit ? 'top' : petLevel();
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
    stopWand();
    grab=game=visit=perch=null;
  } else {
    // 保留正在捕获鼠标的 HWND，图层随下一帧一起迁移。
    hidePaw();hideYarn();hideButterfly();clearEffects();clearToken();hideFeather();hush();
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
let previousEnergy=energy(), sequence=null;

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
  clearToken();hideFeather();still=null;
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
  // 置顶时普通窗口不遮挡玩具与气泡。依附窗沿和捉迷藏仍要求目标窗口可见。
  if (!except && enabled('pin')) return false;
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
  visit={path:p,napAt:now+3200,part:stopAt?.part,right:stopAt?.right,until:now+(manual?23500:random(10000,17000)),back:x/screen.w,manual};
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
  if (state==='islandNap' && screen.island?.open) {
    leaveTop();animate('emote','jump');say('哎呀，岛醒啦！','The island woke up!');return;
  }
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

// 听歌按美术帧时长循环，无需音频采样。
function listening() { return playing && enabled('listen') && !quiet && !screen.saver; }
function startMusic() {
  nextDance=now+random(4200,8800);
  animate('listen','listen',Infinity);
}
function autoMusic() {
  if (!screen || screen.full || grab || game || wand || outing || sequence) return;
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
  if (wand) { waveWand(e);return; }
  if (e.type==='far') { gaze=still=null; return; }
  if (e.type==='near') still=null;
  if (e.type==='near' && dockTrip?.sneak && enabled('mischief') && ['tap','peek'].includes(dockTrip.phase) &&
      Math.hypot(e.x-(dockTrip.side?midX(dockTrip.zone):x),e.y-(dockTrip.side?midY(dockTrip.zone):y-size*.5))<size*1.1) {
    hidePaw();sit(null,x);animate('caught','blink',2400);
    say('我可什么都没碰哦','Who, me?');rememberMoment('偷偷玩图标被主人发现了');return;
  }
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
  if (!['rest','listen','preview','sulk'].includes(state) && !(lively() && state==='emote' && !chase && action!=='jump')) return;
  const dx=(e.x-x)/size, dy=(y-e.y)/size;
  if (state==='sulk') {
    if (Math.abs(dx)<.34 && dy>.35 && dy<.9) soothe();
    return;
  }
  if (enabled('eggs') && !visit && !perch && !outing) still={x:e.x,y:e.y,at:now};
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
function travel(manual,destination=null) {
  const pool=displays.filter(v=>v!==screen && !v.full && (manual || !v.idle && !v.saver));
  if (!pool.length) return false;
  const next=destination || (manual ? displays.slice(displays.indexOf(screen)+1).concat(displays).find(v=>pool.includes(v))
    : pick(pool.filter(v=>seam(screen,v))) || pick(pool));
  if (!pool.includes(next)) return false;
  const link=seam(screen,next);
  if (screen.full || !link) {
    // 上下排布或不相邻的屏幕没有左右通道，在目标屏跳落。
    wanted=next.home?'':next.id;
    changeScreen(next);
    if (manual && !outing) rememberScreen();
    animate('fall','land',530);
    movement={feet:Math.max(area().t+size,y-size*1.6)};
  } else {
    if (visit || game || perch || sleepy() || dockTrip || state==='hop' || state==='cross') home();
    hush();
    nextLeg({...link,target:next.id,manual,temporary:!!outing});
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
    if (enabled('eggs') && !j.looked && !quiet) {
      j.looked=true;animate('scout',j.dir>0?'peek_left':'peek_right',640);journey=j;return;
    }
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
  if (j.manual && !j.temporary) rememberScreen();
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
  trip.sneak=!!(!manual && trip.ids && enabled('mischief') && canPoke());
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
  const hug=t.sneak && enabled('eggs');
  const reach=hug && ms>=350 && ms<=720?1:ms<contact?1-(1-(ms-180)/320)**2:1-clamp((ms-contact-90)/350,0,1)**2;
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
  if (hug && reach>.8) {
    const shift=r*1.24;
    op('circle',px-l+dy*shift,py-top+dx*shift,r*.72,outline);
    op('circle',px-l+dy*shift,py-top+dx*shift,r*.59,fur);
    op('circle',px-l+dy*shift,py-top+dx*shift,r*.34,pad);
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
  paint('yarn',{...box,hit:false,level:petLevel(),draw});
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
  const t=now-chase.start, frame=petLevel()+Math.floor(t/40);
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
  paint('butterfly',{...box,hit:false,level:petLevel(),draw});
  butterflyFrame=frame; butterflyVisible=true;
  return 40-t%40;
}

function nap(kind) {
  leaveTop();
  dream=null;dreamAt=now+5100;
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
  if (state==='sulk') return soothe();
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
      sequence=outing=null;sit(null,x);relax(1200);
    }
  }
  if (state==='cross' && journey) return stepAcross(journey);
  if (wand && !chase) { if (now>=end) relax(900); return; }
  if (!sequence && !outing && displays.length>1 && now>=nextCross && enabled('cross') && enabled('roam') &&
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
  if (!sequence && !outing && !dockTrip && now>=nextDock && !grab && !game && !visit && !bubble && !panelOpen &&
      !quiet && enabled('dockplay') && enabled('roam') && screen.dock &&
      ['rest','listen'].includes(state)) {
    nextDock=now+18000;
    if (startDock()) return;
  }
  if (!sequence && !outing && !visit && !quiet && !game && !perch && !grab && !screen.idle && !screen.saver &&
      enabled('top') && now>=nextVisit && ['rest','listen'].includes(state)) goTop();
  autoMusic();
  if (state==='run') {
    const a = support(), t = clamp((now-began)/(end-began),0,1);
    const travel=movement.fast?t*t*(3-2*t):t;
    x = clamp(movement.from+(movement.to-movement.from)*travel,a.l,a.r);
    const w = perch && getWin(perch.id);
    if (w) perch.ratio=(x-w.x)/w.w;
  }
  if (grab && !grab.moved) return;
  if (state==='run' && now>=end && movement.peek) return animate('edge','peek_'+movement.peek,3200);
  if (state==='run' && now>=end && movement.cuddle) return animate('cuddle','sleep',4600);
  if (outing && !journey && !['fall','landed'].includes(state)) return stepOuting();
  if (sequence && !journey && !chase && !dockTrip && (state==='rest' || now>=end && state!=='fall')) {
    if (nextAction()) return;
  }
  if (now < end) return;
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
      if (enabled('moods') && lifts>=3 && !quiet && !screen.saver && !screen.idle) {
        lifts=0;animate('sulk','idle',24000);say('哼，摸摸头才好','Hmph! Pet me?');rememberMoment('被连续拎起，有一点闹别扭');return;
      }
      if (lively() && !quiet && !screen.saver && !screen.idle) {
        heartsUntil=now+860;
        return animate('emote',listening()?'groove':pick(['wave','tail']));
      }
      return relax();
    case 'stretch': return animate('emote','jump');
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
  const key=[kind,frame,screen.id,left,top,size,skin().id,petLevel()].join('/');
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
    paint('effects',{x:ox,y:oy,w,h,level:petLevel(),hit:false,draw});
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
  const layout=[x,y,size,layoutRevision,petLevel()].join('/');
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
  const key=[p.width,p.height,p.side,p.aim,b.index,dots,!!b.hover,editor===b,skin().id,petLevel()].join('/');
  const pos=[screen.id,p.x,p.y].join(',');
  if (b.key!==key || b.pos!==pos) {
    const patch={x:p.x,y:p.y};
    if (b.key!==key) Object.assign(patch,{w:p.w,h:p.h,hit:true,level:petLevel(),draw:comicInk(b,p,dots)});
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
  noteInteraction();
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

// 随身道具与收藏册共用一套绘制指令。100 单位画布，所有颜色来自本地色板。
function brush(draw,ox,oy,width) {
  const k=width/100;
  const add=(...a)=>draw.push(a.map(v=>typeof v==='number'?rounded(v):v).join(' '));
  return {
    dot:(x,y,r,c)=>add('circle',ox+x*k,oy+y*k,r*k,c),
    box:(x,y,w,h,r,c)=>add('rect',ox+x*k,oy+y*k,w*k,h*k,r*k,c),
    line:(x,y,u,v,t,c)=>add('line',ox+x*k,oy+y*k,ox+u*k,oy+v*k,Math.max(.8,t*k),c)
  };
}
const goodies=[
  ['flower','小雏菊','Daisy'],['fish','糖果鱼','Candy fish'],['star','流星糖','Star'],
  ['leaf','四叶草','Clover'],['bell','小铃铛','Bell'],['moon','月亮饼','Mooncake']
];
function keepsake(draw,id,ox,oy,w,t=0) {
  const {dot,line,box}=brush(draw,ox,oy,w);
  const dark='#75404C',rose='#FF8A94',light='#FFF5D4',gold='#FFC550',green='#58BA90';
  const orbit=(n,r,f)=>{for(let i=0;i<n;i++) {
    const a=2*Math.PI*i/n;f(50+Math.sin(a)*r,49-Math.cos(a)*r,i);
  }};
  if (id==='flower'||id==='leaf') {
    const leafy=id==='leaf';
    line(48,50,58,87,7,'#28776A');line(58,81,75,72,9,green);
    for(const edge of [true,false]) orbit(leafy?4:6,22,(x,y)=>{
      dot(x,y-7,(leafy?21:17)-(edge?0:4),edge?(leafy?'#327B66':'#C75569'):(leafy?green:'#FFCCCE'));
    });
    dot(50,42,15,dark);dot(50,42,12,gold);dot(46,38,4,light);
  } else if (id==='fish') {
    for(const side of [-1,1]) {
      const v=50+side*17+4*Math.sin(t);
      line(34,50,14,v,19,dark);line(34,50,14,v,12,rose);
    }
    box(27,22,65,56,27,dark);box(31,26,57,48,23,'#68CFDD');
    line(49,32,43,63,7,light);dot(71,46,5,dark);dot(76,57,4,rose);
    line(54,55,47,60,7,'#268C9A');
  } else if (id==='star') {
    for(const outer of [true,false]) orbit(5,33,(x,y)=>line(50,50,x,y,outer?21:13,outer?dark:gold));
    dot(50,49,22,gold);dot(43,49,3.6,dark);dot(57,49,3.6,dark);dot(47,30,4,light);
  } else if (id==='bell') {
    dot(50,21,14,dark);dot(50,21,9,rose);dot(50,57,35,dark);dot(50,57,31,gold);
    box(14,48,72,12,6,dark);box(17,50,66,7,4,light);dot(50,73,7,dark);
    line(50,72,50,90,4,dark);dot(36,39,6,light);
  } else {
    orbit(10,30,(x,y)=>dot(x,y,12,'#B9673F'));dot(50,49,37,'#F3A453');
    dot(50,49,30,light);dot(59,41,24,'#F3A453');dot(67,30,6,light);
  }
}
function propName() {
  if (grab || game || visit || quiet || screen.saver || !enabled('effects')) return '';
  if (state==='sulk') return 'back';
  if (outing && ['run','cross','pack','hop'].includes(state)) return 'pack';
  if (enabled('party') && (state==='preview' || listening()) && ['listen','groove'].includes(action) && now<partyUntil) return instrument;
  if (enabled('daily') && period()==='night' && ['rest','greeting','doze','sleep','goodnight'].includes(state)) return 'cap';
  if (state==='caught') return 'oops';
  return '';
}
function costume(kind,id) {
  const draw=[sprite(id,0,0,size)];
  if (!kind) return draw;
  const {dot,line,box}=brush(draw,0,0,size);
  const [edge,fur,pad]=skin().paw,[mint,pink]=skin().notes;
  const ink='#623447', cream='#FFF4CF', gold='#FFCB61';
  const beat=Math.sin(now/96), bounce=2*beat;
  if (kind==='guitar') {
    const y=78+bounce;
    line(50,y,75,y-21,8,ink);line(50,y,76,y-22,4,gold);dot(76,y-22,4,ink);
    for(const [color,d] of [[ink,0],[pink,2]]) {
      dot(33,y,12-d,color);dot(45,y-4,10-d,color);
    }
    dot(41,y-2,5,ink);line(30,y+3,71,y-18,1,cream);
    dot(57,y-11,4,edge);dot(57,y-11,3,fur);dot(32,y-4+bounce,4,edge);dot(32,y-4+bounce,3,fur);
  } else if (kind==='drum') {
    box(26,73,40,21,6,ink);box(28,75,36,16,5,pink);
    for(const x of [31,45,59]) line(x,77,x+3,90,2,gold);
    box(23,70,46,9,5,ink);box(25,71,42,6,3,cream);
    for(const s of [-1,1]) {
      const v=65+s*beat*8;
      line(46+s*20,63,46+s*6,v,3,ink);dot(46+s*6,v,3.3,gold);
      dot(46+s*20,63,5,edge);dot(46+s*20,63,4,fur);
    }
  } else if (kind==='pack') {
    const l=action==='run_left'?52:23, y=48+bounce;
    box(l+7,y-6,11,11,5,ink);box(l,y,26,29,7,ink);box(l+2,y+2,22,25,6,'#D67752');
    box(l+2,y+2,22,12,5,gold);box(l+10,y+10,6,7,2,ink);
    line(l+4,y+22,l+20,y+22,3,cream);
  } else if (kind==='back') {
    // 背对主人坐下，耳尖、围巾和摆动的尾巴跟随当前皮肤。
    draw.length=0;
    const [outline,shadow,base,lit,tuft,tip,tailGlow,ribbon]={
      cat:['#91564B','#F4BCAE','#FFE6D3','#FFF9ED','#FFFDF4','#58CDE2','#BFFFE9','#43B9A2'],
      midnight:['#171529','#26263F','#373755','#4B4C6D','#8687AC','#1856DD','#48E7F7','#6373C8'],
      fox:['#603032','#B84628','#E46230','#FF9354','#FFCF94','#FFE3CA','#FFFCF1','#177C73']
    }[skin().id];
    const sway=Math.sin(now/430);
    // 围巾在后颈打结；尾巴按弧线逐渐变细，摆动时根部留在原位。
    for(const [color,d] of [[outline,0],[shadow,1.5],[base,3],[lit,5]]) {
      box(23+d,55+d,45-d*2,39-d*1.55,18-d*.6,color);
      for(const s of [-1,1]) dot(45+s*19,86-d*.5,8-d*.48,color);
    }
    const tail=(i,d,c)=>{
      const t=i/22;
      const r=9+4*Math.sin(t*Math.PI)-Math.pow(t,5)*8.2-d;
      if (r>0) dot(47+34*Math.sin(t*1.93)+4*t*sway-d*.38,86-50*t*t-d*.57,r,c);
    };
    for (const d of [0,1.6,3.8,6]) for(let i=0;i<=22;i++) {
      const red=skin().id==='fox' && i<12;
      tail(i,d,d===0?outline:red?(d<3?shadow:base):d<3?tip:d<5?tailGlow:tuft);
    }
    for(const [color,d] of [[outline,0],[shadow,1.4],[base,3.3],[lit,5.8]]) {
      const ear=skin().id==='fox' && d>0?'#4C3037':color;
      for(const s of [-1,1]) {
        for(let i=0;i<11;i++) dot(44+s*(26-i*.7),13+i*2,Math.max(.1,4+i*1.06-d*.62),ear);
        dot(44+s*27,46,8-d*.65,color);
        dot(44+s*24,54,8-d*.66,color);
      }
      box(11+d,17+d*.46,66-2*d,47-1.75*d,23-d*.5,color);
    }
    for(const s of [-1,1]) {
      line(44+s*25,15,44+s*26,24,1.6,tuft);
      for(let i=0;i<3;i++) line(44+s*25,39+i*6,44+s*(30-i),37+i*7,3,lit);
      line(44+s*22,65,44+s*8,68,5,outline);
      line(44+s*22,65,44+s*8,68,3,ribbon);
      line(44+s*3,68,44+s*10,74,6,outline);
      line(44+s*3,68,44+s*10,74,4,ribbon);
    }
    dot(44,68,5,outline);dot(44,68,3.5,gold);dot(43,67,1.5,cream);
    for(const i of [-1,0,1]) {
      line(44+i*8,22,44+i*7,28+(i?0:4),4,base);
      line(44+i*8,22,44+i*7,25,2,shadow);
    }
    line(28,25,35,22,2,tuft);dot(25,28,1.4,tuft);
    line(78,14,84,8,2.3,pink);line(80,21,90,20,2.3,pink);
  } else if (kind==='cap') {
    const x=sleepy()?31:43,y=sleepy()?49:23;
    dot(x,y-5,12,'#6956A8');line(x,y-10,x+15,y-8,8,'#8776C7');
    dot(x+17,y-7,5,cream);box(x-15,y-4,31,8,4,'#B5A6E6');dot(x-4,y-9,2.6,gold);
  } else if (kind==='oops') {
    dot(77,26,4,'#51B9DA');line(77,20,77,26,4,'#51B9DA');dot(76,25,1,cream);
  }
  return draw;
}

// 礼物只在真正领取后入册。把未领的一份也保留下来，避免切屏或重启时丢失。
const albumKey='keepsakes';
const book=desk.storage.get(albumKey,null);
const counts=goodies.map((_,i)=>clamp(Math.floor(Number(book?.counts?.[i])||0),0,9999));
let pendingGift=Number.isInteger(book?.pending) && goodies[book.pending]?book.pending:-1;
let giftUntil=0, giftPress=false, giftAt=now+150000, dreamAt=Infinity, dream=null, tokenFrame='';
function saveAlbum() { desk.storage.set(albumKey,{counts:counts.slice(),pending:pendingGift}); }
function offerGift() {
  if (!enabled('gifts')) return false;
  if (pendingGift<0) {
    const missing=goodies.map((_,i)=>i).filter(i=>!counts[i]);
    pendingGift=missing.length?pick(missing):Math.floor(Math.random()*goodies.length);
    saveAlbum();
  }
  giftUntil=now+16000;
  giftAt=now+random(720000,1200000);
  animate('present','wave',2300);
  say('点一下礼物，送给你！','Tap your gift!',2400);
  return true;
}
function collectGift() {
  if (pendingGift<0) return;
  const index=pendingGift, [,zh,en]=goodies[index];
  counts[index]=Math.min(9999,counts[index]+1);
  pendingGift=-1;giftUntil=0;saveAlbum();clearToken();
  rememberMoment('主人收下了我送的'+zh);
  if (screen && !screen.full && !grab && !sleepy() && !game && !visit && !quiet) {
    heartsUntil=now+1600;
    say('收好啦 · '+zh,en+' collected');
  }
  tick();panel(true);
}
function clearToken() {
  if (tokenFrame) paint('token',null);
  tokenFrame='';giftPress=false;
}
function drawToken() {
  const gift=pendingGift>=0 && now<giftUntil && enabled('gifts') && ['present','rest','listen','emote'].includes(state);
  const asleep=dream && state==='sleep' && now<dream.until && enabled('dreams');
  if ((!gift && !asleep) || grab || quiet || screen.saver || game || visit || bubble?.chat || !enabled('effects')) {
    clearToken();return Infinity;
  }
  const w=clamp(Math.round(size*(gift ? .44 : .69)),40,100);
  const v=gift?pendingGift:dream.index;
  const body={x:x-size*.4,y:y-size*.8,w:size*.84,h:size*.79};
  const pos=gift?[[.62,.27],[-.62,.27],[0,1.25]]:[[.32,1.18],[-.32,1.18],[.78,.63],[-.78,.63]];
  const box=pos.map(([a,b])=>({x:Math.round(x+size*a-w/2),y:Math.round(y-size*b-w/2),w,h:w}))
    .find(p=>fits(p) && !occupied(p) && (!bubble?.box || !intersects(p,bubble.box)));
  if (!box || occupied(body)) {clearToken();return 220;}
  const k=[v,gift,petLevel(),screen.id,box.x,box.y,w,Math.floor(now/115)].join('/');
  if (tokenFrame===k) return 115;
  const draw=[],dy=2*Math.sin(now/290);
  const {dot,box:rect}=brush(draw,0,dy,w);
  if (gift) {
    dot(50,50,43,'#A8605B');dot(50,50,39,'#FFF4D8');
    dot(77,18,10,'#FFBC50');dot(75,16,4,'#FFFFE5');
  } else {
    for (const [c,d] of [['#8274B3',0],['#FFF9F3',3]]) {
      rect(4+d,9+d,92-d*2,66-d*2,32-d,c);
      dot(36,76,10-d,c);dot(24,88,6-d*.6,c);
    }
  }
  keepsake(draw,goodies[v][0],w*.16,dy+w*(gift ? .16 : .08),w*.68,now/200);
  paint('token',{...box,hit:gift,level:petLevel(),draw});tokenFrame=k;
  return 115;
}

let wand=null, featherShown=false;
function hideFeather() {
  if (featherShown) paint('feather',null);
  featherShown=false;
}
function stopWand() {
  wand=null;hideFeather();
  if (chase?.wand) relax();
}
function waveWand(e) {
  if (e.type==='far') {wand.point=null;hideFeather();return;}
  if (e.type!=='near' || !Number.isFinite(e.x) || !Number.isFinite(e.y)) return;
  const box={x:Math.round(e.x)-28,y:Math.round(e.y)-14,w:56,h:72};
  if (!fits(box) || occupied(box)) {wand.point=null;hideFeather();return;}
  wand.point=box;
  wand.until=now+28000;
  if (chase || now<wand.next) return;
  const dx=e.x-x;
  if (Math.abs(dx)<size*.62 && Math.abs(e.y-y+size*.6)<size) {
    wand.next=now+1550;heartsUntil=now+950;
    animate('emote','jump');
  } else if (beginChase(e.x,true)) {
    chase.wand=true;wand.next=now+1100;
  } else gaze={id:dx>0?6:4,at:now};
}
function drawFeather() {
  const box=wand?.point;
  if (!box || !fits(box) || occupied(box)) {hideFeather();return Infinity;}
  const draw=[],{line,dot}=brush(draw,0,0,56);
  const a=48+15*Math.sin(now/160);
  line(50,22,a,61,2,'#784969');dot(a,61,6,'#FFCE61');
  for (const s of [-1,1]) {
    const u=a+18*s, color=s>0?'#43C1C0':'#FF7790';
    line(a,66,u,100,14,color);dot(u,100,7,color);
    line(a,66,u,101,2,'#FFF1DB');
  }
  line(a,64,a-7,112,10,'#B097EE');line(a,64,a-7,112,2,'#FFF1DB');
  paint('feather',{...box,level:petLevel(),hit:false,draw});featherShown=true;
  return 50;
}

let instrument='guitar', partyUntil=0, nextParty=Infinity;
let outingsAt=now+900000, outing=null, nextEdge=now+85000, lastLift=0, lifts=0;
let still=null, nextCuddle=now+9000, nextRoutine=now+35000, lastPeriod='';
const period=()=>{
  const h=new Date(now).getHours();
  return h<6||h>=22?'night':h<11?'morning':h<14?'noon':'day';
};
const freeToPlay=()=>screen && !screen.full && !screen.saver && !screen.idle && !quiet &&
  !game && !visit && !grab && !editor && !chat.pending && !chat.autoBusy && !chat.prompting &&
  !bubble?.chat && !dockTrip && !journey && !chase && !sequence;
function previewMusic() {
  if (enabled('party')) solo();
  animate('preview','listen',clips.listen.ms*2);
}
function solo() {
  instrument=instrument==='guitar'?'drum':'guitar';
  partyUntil=now+7200;nextParty=now+random(24000,45000);
}
function startOuting(manual) {
  const other=displays.some(v=>v!==screen && !v.full && !v.saver && !v.idle);
  if (!enabled('outing') || (!manual && (!enabled('roam') || (other && !enabled('cross'))))) return false;
  outing={origin:screen.id,homeX:x/screen.w,phase:'pack',manual,deadline:now+65000,
    solo:!other,until:now+1600};
  outingsAt=now+1200000;
  animate('pack','tail',1600);
  say('哼，背上小包出走啦','Off I go!',1500);
  return true;
}
function edgeSide() {
  const p=ground(x), dir=x<(p.l+p.r)/2?-1:1;
  if (p.kind==='dock') return null;
  const left=p.kind==='left' || (p.kind==='floor' && dir<0);
  const goal=left?p.l:p.r;
  const zone={x:Math.min(x,goal)-size*.42,y:y-size,w:Math.abs(goal-x)+size*.92,h:size};
  if (!fits(zone) || occupied(zone)) return null;
  return {goal,left};
}
function peekEdge() {
  const e=edgeSide();
  if (!e) return false;
  if (Math.abs(x-e.goal)>10) {run(e.goal);movement.peek=e.left?'right':'left';}
  else animate('edge','peek_'+(e.left?'right':'left'),3400);
  return true;
}
function stepOuting() {
  const trip=outing;
  const origin=screenOf(trip.origin);
  if (!enabled('outing') || now>=trip.deadline || (!trip.manual && (!enabled('roam') || (!trip.solo && !enabled('cross')))) ||
      (!trip.solo && (!origin || origin.full))) {
    outing=null;sit(null,x);relax();return;
  }
  if (journey || ['hop','cross','fall','landed'].includes(state) || now<end && state!=='rest') return;
  if (trip.phase==='pack') {
    trip.phase='away';
    if (trip.solo) {
      if (!peekEdge()) animate('edge','peekaboo',2600);
    } else if (!travel(trip.manual)) {outing=null;relax();}
  } else if (trip.phase==='away') {
    trip.phase='wait';
    animate('edge','peekaboo',5200);
    say('你在找我吗？','Miss me yet?');
  } else if (trip.phase==='wait') {
    trip.phase='return';
    if (screen!==origin && origin && travel(trip.manual,origin)) return;
    relax(500);
  } else {
    outing=null;
    const lane=ground(x);
    run(clamp(trip.homeX*screen.w,lane.l,lane.r));
    heartsUntil=now+1850;say('还是你身边好','Home sweet home!');
    rememberMoment('背小包出走了一圈，又回来找主人');
  }
}
function lifeTick() {
  if (!screen || grab) return;
  if (outing && (!enabled('outing') || now>=outing.deadline || (!outing.solo && !screenOf(outing.origin)))) {
    outing=null;sit(null,x);relax();
  }
  if (quiet || screen.saver || screen.idle) {
    still=null;stopWand();sequence=null;
    if (outing) {outing=null;sit(null,x);relax();}
    return;
  }
  if (wand && (now>=wand.until || !enabled('pointer') || !enabled('effects') ||
      (!freeToPlay() && !chase?.wand))) stopWand();
  if (state==='sleep' && enabled('dreams') && enabled('effects')) {
    if (now>=dreamAt) {
      dream={index:pick([0,1,2,3,4,5]),until:now+4500};
      dreamAt=now+random(14500,26000);
    } else if (dream && now>=dream.until) {
      dream=null;
      if (napKind==='short' && Math.random()<.28) {wake();say('差点抓到啦！','Almost caught it!');}
    }
  }
  if (visit && enabled('eggs') && visit.path.island && !visit.part && !listening() &&
      state==='rest' && now>=visit.napAt) {
    visit.napAt=Infinity;
    animate('islandNap','sleep',5100);
  }
  if (enabled('party') && listening() && state==='listen' && now>=nextParty) solo();
  if (wand || outing || !freeToPlay() || panelOpen || bubble || !['rest','listen'].includes(state)) return;
  if (still && now-still.at>=4800 && now>=nextCuddle && enabled('eggs') && enabled('pointer') &&
      enabled('roam') && !perch && !listening()) {
    const p=ground(x), dx=still.x-x;
    const goal=clamp(still.x-Math.sign(dx)*size*.64,p.l,p.r);
    if (Math.abs(dx)>.82*size && Math.abs(still.y-y)<size*1.3 && Math.abs(goal-x)>12 &&
        !occupied({x:Math.min(goal,x)-size*.42,y:y-size,w:Math.abs(goal-x)+size,h:size})) {
      run(goal);movement.cuddle=true;still=null;nextCuddle=now+90000;return;
    }
  }
  if (occupied({x:x-size*.42,y:y-size*.86,w:size*.9,h:size*.83})) return;
  if (enabled('gifts') && enabled('effects') && now>=giftAt && pendingGift<0) return offerGift();
  if (state!=='rest' || listening() || perch || now<giftUntil) return;
  if (now>=outingsAt && startOuting(false)) return;
  if (enabled('daily') && now>=nextRoutine && now>restUntil && lastPeriod!==period()) {
    lastPeriod=period();nextRoutine=now+60000;
    if (lastPeriod==='morning') {
      animate('stretch','wake');say('早呀，伸个懒腰～','Morning stretch!');
      return;
    }
    if (lastPeriod==='noon' && enabled('nap')) {say('午休一下…','Nap time…');nap('short');return;}
    if (lastPeriod==='night') {say('我戴着睡帽陪你','Keeping you company');animate('goodnight','blink');return;}
  }
  if (enabled('roam') && enabled('eggs') && now>=nextEdge) {nextEdge=now+random(120000,210000);peekEdge();}
}
function noteInteraction() {
  outingsAt=now+900000;
  still=null;sequence=null;
  if (outing) {
    outing=null;
    if (!grab) {sit(null,x);relax();}
  }
  stopWand();
}
function soothe() {
  lifts=0;
  heartsUntil=now+1800;
  rememberMoment('刚被主人摸头哄好了');
  animate('emote','tail');
  say('好啦，原谅你啦','All forgiven!');
}
const extras=[
  ['mischief','E7C9','偷偷捣蛋','Sneak up on icons'],
  ['outing','E7F8','离家出走','Little trips'],
  ['gifts','E7BF','送你礼物','Bring gifts'],
  ['dreams','E708','睡梦气泡','Dream bubbles'],
  ['moods','EB52','小情绪','Little moods'],
  ['daily','E823','昼夜作息','Daily rhythm'],
  ['party','E7F6','音乐派对','Music party'],
  ['eggs','E734','桌面彩蛋','Desktop surprises'],
  ['chain','E8AB','AI 连续动作','AI action sequences']
];
function adventurePanel() {
  const cards=[
    ['wand','E7C9',wand?'收起猫棒':'逗猫棒',wand?'Stop':'Teaser'],
    ['trip','E7F8',outing?'叫回来':'出走',outing?'Return':'Trip'],
    ['surprise','E7BF',pendingGift<0?'要礼物':'收礼物',pendingGift<0?'Gift':'Collect'],
    ['prank','E734','捣蛋','Prank']
  ];
  return [
    ...cards.map(([act,icon,zh,en])=>({tag:'cell',cols:4,act,icon,right:tr(zh,en)})),
    {tag:'text',size:12.5,text:wand?tr('在釉团附近晃动鼠标，停玩 28 秒自动收起。','Move near your pet. Stops after 28s of inactivity.'):
      tr('播放音乐看演出，睡着后等一场梦。','Play music for a show or let your pet dream.')},
    {tag:'row',icon:'E8F1',bold:true,text:tr('礼物收藏册','Keepsakes'),right:counts.filter(Boolean).length+' / '+goodies.length},
    {tag:'columns',cols:3,items:goodies.map(([id,zh,en],i)=>{
      const got=counts[i], active=pendingGift===i;
      const draw=['rect 1 2 88 76 12 '+(active?'accent':'track')];
      if (got || active) keepsake(draw,id,24,6,42);
      else draw.push('icon 35 17 20 E72E fg2');
      draw.push('text 1 51 88 21 12 c '+(active?'#FFFFFF':'fg')+' '+
        (active?tr('点我收下','Collect'):got?tr(zh,en)+' ×'+(got>99?'99+':got):tr('未发现','Hidden')));
      return [{tag:'canvas',w:90,size:80,draw,...(active?{act:'surprise'}:{})}];
    })},
    {tag:'gap'},
    ...extras.map(([key,icon,zh,en])=>({tag:'switch',icon,act:'pref_'+key,check:enabled(key),text:tr(zh,en)}))
  ];
}
function adventure(act) {
  now=Date.now();
  if (act==='surprise' && pendingGift>=0) return collectGift();
  if (!screen || screen.full || grab || editor || chat.autoBusy || chat.pending || chat.prompting) return;
  const stop=act==='wand' && wand, back=act==='trip' && outing;
  interaction++;
  noteInteraction();
  if (stop) return tick();
  if (back) {
    const origin=screenOf(back.origin);
    home();
    if (origin && origin!==screen && !origin.full) travel(false,origin);
    return tick();
  }
  if (game || visit || perch || sleepy() || dockTrip || journey || state==='hop') home();
  hush();
  if (quiet) say('先恢复自动活动吧','Resume play first');
  else if (act==='wand') {
    if (enabled('pointer') && enabled('effects')) {
      wand={until:now+28000,next:0};relax(29000);say('快晃晃鼠标！','Wiggle your mouse!');
    } else say('打开鼠标互动和动效吧','Enable pointer and effects');
  } else if (act==='trip') {
    if (!startOuting(true)) say('先开启离家出走吧','Enable little trips');
  } else if (act==='prank') {
    if (!enabled('mischief') || !enabled('poke') || !dockIcons(screen.dock||{}).length || !startDock(true))
      say('需要可拨动的图标哦','I need a Dock icon');
    else dockTrip.sneak=true;
  } else if (!offerGift()) say('先开启礼物吧','Enable gifts');
  tick();panel(true);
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
  const edge=state==='edge' || state==='scout';
  const anchorX=edge && action==='peek_left'?area().r-size*.05:edge && action==='peek_right'?area().l+size*.05:x;
  if (edge && action!=='peekaboo') foot-=size*.45;
  if (dockTrip?.sneak && enabled('eggs') && !sideBoxNow && dockTrip.hit)
    foot-=Math.sin(clamp((dt-710)/480,0,1)*Math.PI)*size*.16;
  const left=sideBoxNow?sideBoxNow.x:rounded(anchorX-c.anchor[0]*size/320);
  const top=sideBoxNow?sideBoxNow.y:rounded(foot-c.anchor[1]*size/320);
  // 桌宠和气泡默认在应用窗口之下。拖动时原生窗口正捕获鼠标，不能切换
  // 它的层级（宿主会重建 HWND）。用透明的第 45 格保留捕获，另画可穿透的拎起姿势。
  const level=grab ? grab.level : catLevel();
  const carrying=!!grab?.moved && level==='desktop';
  const reach=wand ? Math.min(4000,Math.ceil(Math.hypot(screen.w,screen.h))) :
    Math.round(size*(lively()&&!visit ? 2.8 : .8));
  const near=enabled('pointer') && !game && !quiet && !carrying ? reach : 0;
  // 趴在底板上时裁掉底边，图标区域始终接收鼠标。
  const visibleH=dockTrip && !dockTrip.side && screen.dock && y<=screen.dock.y ? clamp(Math.floor(screen.dock.y-top),1,size) : size;
  const prop=propName();
  const propInterval=prop==='back'?140:['guitar','drum','pack'].includes(prop)?90:Infinity;
  const cue=Math.floor(now/propInterval);
  const pos = [screen.id,left,top].join(','), pic = [skin().id,size,frame.id,near,level,carrying,visibleH,prop,cue].join('/');
  if (held && !carrying) { paint('held',null); held=false; }
  if (pic!==lastPic || pos!==lastPos) {
    const patch = {x:left,y:top};
    if (pic!==lastPic) Object.assign(patch,{w:size,h:visibleH,hit:true,near,level,draw:costume(prop,carrying?45:frame.id)});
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
  return Math.min(delay,drawSpeech(),drawToken(),drawFeather(),propInterval);
}
function tick() {
  clearTimeout(tickId);
  now=Date.now();
  if (!screen || screen.full) return;
  if (sequence && now>=sequence.deadline) sequence=null;
  if (grab && now-grab.since>60000 && now-grab.last>30000) {
    if (grab.moved) { rememberScreen();drop(x,y); }
    grab=null;
  }
  if (state==='sleep' && now>=napUntil && !(napKind==='idle' && (screen.idle || screen.saver))) wake();
  lifeTick();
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
    ['wand',wand?'收起逗猫棒':'逗猫棒',wand?'Put teaser away':'Feather teaser'],
    ['pin',enabled('pin')?'取消置顶':'始终置顶',enabled('pin')?'Unpin':'Always on top'],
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
  const key = [!!game,sleepy(),quiet,!!visit,displays.length,petLevel(),!!wand].join(',');
  if (key===menuKey) return;
  menuKey=key;
  desk.menu(menu());
}
// 互动区固定三列，卡片短标签与右键菜单的完整描述分别排版。
let page=0;
const pages=[tr('陪我玩','Play'),tr('聊天','Chat'),tr('偏好设置','Settings'),tr('试衣间','Skins'),tr('奇遇','Fun')];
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
  ['pin','E718','始终置顶','Always on top'],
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
  if (wand || outing || sequence) return false;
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
// 只持久化 DPAPI 密文或用户确认过的免密选择。启动时不解密、不联网。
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
// 宿主合并 stdout 和 stderr，PowerShell 的警告可能在结果前面。只读唯一且完整的末行，
// 不把管道输出、命令行或异常详情显示在面板上。
async function vault(mode,site,blob) {
  if (!site || site!==endpoint() || (mode!=='Prompt' && !validBlob(blob))) throw Error('binding');
  const cmd='powershell.exe -NoLogo -NoProfile -NonInteractive -STA -File ".\\vault.ps1" -Mode '+
    mode+' -Site "'+site+'" -Language '+tr('zh','en')+(mode==='Prompt'?'':' -Blob "'+blob+'"');
  let output;
  try { output=await desk.run(cmd,{timeout:mode==='Prompt'?60:20}); }
  catch { throw Error('launch'); }
  const lines=String(output).trimEnd().split(/\r?\n/);
  const result=lines.pop();
  if (!result.startsWith('YT1:') || lines.some(l=>l.startsWith('YT1:'))) throw Error('protocol');
  const value=result.slice(4);
  if (value==='SYSTEM') throw Error('system');
  if (value==='UNLOCK') throw Error('unlock');
  if (mode==='Prompt' && value==='CANCEL') return null;
  if (mode==='Prompt' && value.startsWith('DPAPI:') && validBlob(value.slice(6))) return value.slice(6);
  if (mode==='Verify' && value==='OK') return true;
  if (mode==='Unlock' && /^KEY:[\x21-\x7e]{1,2048}$/.test(value)) return value.slice(4);
  throw Error('protocol');
}
function vaultError(err) {
  if (err.message==='unlock') return tr('Windows 无法解密。请在原电脑、原账户下重试，或重新加密保存密钥。','Cannot decrypt. Use the original Windows account and device or save the key again.');
  if (err.message==='launch') return tr('密钥脚本未能运行或已超时。请检查 PowerShell 和脚本权限，或使用临时密钥。','Key helper failed or timed out. Check PowerShell and script permissions or use a temporary key.');
  if (err.message==='system') return tr('Windows 密钥服务不可用。请重试或使用临时密钥。','Windows key protection is unavailable. Retry or use a temporary key.');
  return tr('密钥脚本返回异常。请重新安装完整插件或使用临时密钥。','Unexpected key helper response. Reinstall the full plugin or use a temporary key.');
}
async function promptCredential(saved=null) {
  if (chat.prompting || chat.pending || chat.autoBusy || chatProblem()) return;
  const site=endpoint(), generation=++chat.generation;
  const current=()=>generation===chat.generation && site===endpoint();
  chat.prompting=saved?'verify':'prompt';
  chat.error='';
  panel(true);
  try {
    const blob=saved?saved.blob:await vault('Prompt',site);
    if (!current() || !blob) return;
    // 使用与实际请求相同的独立进程和地址校验。验证不返回明文，失败保留旧记录。
    if (!saved) { chat.prompting='verify'; panel(true); }
    await vault('Verify',site,blob);
    if (current()) rememberConnection('dpapi',blob);
  } catch (err) {
    if (current()) chat.error=vaultError(err);
  } finally {
    if (generation===chat.generation) chat.prompting=false;
    panel(true);
  }
}

function clearChat(disconnect) {
  sequence=null;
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
  if (!enabled('chain') || (sequence?.automatic?!autonomy():!enabled('aiact'))) sequence=null;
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
  if (chat.prompting) return data.concat([info(chat.prompting==='verify'?tr('正在本机验证密钥…','Verifying key locally…'):tr('请在 Windows 密钥窗口中确认。','Check the Windows key dialog.'))]);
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
  if (chat.error) data.splice(1,0,{tag:'text',size:12.5,text:chat.error});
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
    if (saved?.kind==='dpapi') return promptCredential(saved);
    if (saved) rememberConnection(saved.kind);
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
// 一条回复最多排四步。只存白名单标识，等前一步真正结束再检查下一步的场景。
const terminal=['sleep','seek','gift'];
function planSteps(text,list) {
  if (!text || !enabled('chain')) return null;
  const steps=text.split('>');
  if (steps.length<2 || steps.length>4 || steps.some(id=>!list.includes(id))) return null;
  if (steps.slice(0,-1).some(id=>terminal.includes(id))) return null;
  return steps;
}
function nextAction() {
  const plan=sequence;
  sequence=null;
  if (now>=plan.deadline || quiet || !enabled('chain') || !aiEnabled() ||
      (plan.automatic?!autonomy():!enabled('aiact')) || screen.idle || screen.saver || grab || editor) return false;
  const id=plan.steps.shift();
  if (!performMove(id,plan.automatic)) return false;
  recentMove=id;
  if (plan.steps.length) sequence=plan;
  return true;
}
function requestedSteps(text,list) {
  if (!text) return null;
  const parts=text.replace(/^先/,'').split(/[，,、 ]*(?:然后|接着|最后|再)[，,、 ]*/);
  return planSteps(parts.map(s=>requestedMove(s.replace(/[，,]+$/,''))||'').join('>'),list);
}
// 模型文字不传给菜单、命令行或系统设置。
const moves={
  gift:'送礼物',sleep:'睡觉',wake:'醒来',seek:'窗口捉迷藏',dock:'和 Dock 图标玩',run:'跑一圈',
  butterfly:'扑蝴蝶',top:'去顶栏',clock:'去时钟旁边',island:'去灵动岛旁边',cross:'跑到另一块屏幕',perch:'坐窗沿',home:'回桌面',listen:'戴耳机',
  wave:'挥爪',heart:'爱心',jump:'跳一下',tail:'摇尾巴',peek:'捂眼偷看'
};
const expressions=['wave','heart','jump','tail','peek'];
function requestedMove(text) {
  // 明确短指令优先，即使兼容模型只给了普通台词也能执行。否定句和叙述不套用。
  const s=text.trim().toLowerCase().replace(/^(?:釉团|墨夜黑猫|赤焰小狐|小狐狸|黑猫|小猫咪?|猫咪|[，, ])+/,'')
    .replace(/^(?:请你|请|你|快点|快|赶紧|陪我|我们|一起|来|去)+/,'').replace(/[吧呀啦哦嘛啊呢！!。~～ ]+$/,'');
  const keys=[
    ['gift',/^(?:送我|送|给我)(?:一个|一份|个)?礼物$/],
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
  if (!automatic) return Object.keys(moves).filter(id=>id!=='gift' || enabled('gifts'));
  const list=expressions.slice();
  if (enabled('gifts') && now>=giftAt && pendingGift<0) list.push('gift');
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
  const tags=list.map(id=>'['+id+']'+moves[id]).join('、')+
    (enabled('chain')?'。可将二至四个可用动作合成一个标记，如 [wave>jump>tail]。睡觉、送礼、捉迷藏只能放最后；捉迷藏包含探头和等主人寻找。':'');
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
  if (id==='gift') return offerGift();
  if (id==='sleep') nap(automatic?'ai':'manual');
  else if (id==='seek') seek(!automatic);
  else if (id==='dock') return startDock(!automatic);
  else if (id==='butterfly') return beginChase(null,!automatic);
  else if (id==='perch') goPerch();
  else if (id==='top') return goTop(!automatic);
  else if (id==='clock'||id==='island') return goTop(!automatic,null,id);
  else if (id==='listen') previewMusic();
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
  const mark=clean.match(/^\[([a-z]+(?:>[a-z]+){0,3})\]\s*/);
  const proposed=mark && planSteps(mark[1],list);
  const tag=proposed?.[0] || (mark && Object.prototype.hasOwnProperty.call(moves,mark[1])?mark[1]:'');
  let reply=shortText((tag?clean.slice(mark[0].length):clean).trim(),240);
  const direct=user && enabled('aiact') && requestedMove(user);
  const blocked=user && /别|不要|不许|不用|禁止|不能|不想|我(?:要|想|该|准备|打算)(?:去)?睡|don't|do not/i.test(user.replace(/要不要/g,''));
  const allowed=turn===interaction && (!waiting || bubble===waiting) && (user?enabled('aiact'):automatic && autonomy());
  const steps=(!direct && (requestedSteps(user,list) || proposed)) || null;
  const chosen=allowed && !blocked && !reply.startsWith('[') &&
    (direct || steps?.[0] || (list.includes(tag) && (automatic || !expressions.includes(tag)) && tag));
  const acted=chosen && performMove(chosen,automatic);
  if (acted && direct && tag && tag!==direct && !expressions.includes(tag)) reply='';
  if (acted) {
    recentMove=chosen;
    sequence=steps && !quiet?{steps:steps.slice(1),automatic,deadline:now+45000}:null;
  }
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
  if (user || pickNow) noteInteraction();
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
      try { token=await vault('Unlock',connection.site,connection.blob); }
      catch (err) {
        if (generation!==chat.generation) return;
        const visible=waiting && bubble===waiting;
        pauseConnection();
        chat.error=tr('自动连接已暂停。','Auto reconnect paused. ')+vaultError(err);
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
  const key=[page,!!wand,!!outing,pendingGift,skin().id,page===3?previewFrame().id:null,state,hits,pats,quiet,!!perch,game?.score,!!visit,visit?.path.island,
    displays.length,displays.indexOf(screen),!!journey,!!dockTrip].join(',');
  if (!force && key===panelKey) return;
  panelKey=key;
  const status = wand?tr('追羽毛','Teaser'):outing?tr('出走中','On a trip'):state==='sulk'?tr('闹别扭','Sulking'):
    state==='present'?tr('送礼物','Gifting'):state==='caught'?tr('装乖','Innocent'):
    state==='islandNap'?tr('岛边打盹','Island nap'):game ? tr('找到 '+game.score+' / 5','Found '+game.score+' / 5') :
    journey ? tr('跨屏跑动','Crossing') : dockTrip ? tr('在 Dock 玩','Dock play') :
    sleepy() ? tr('睡着了','Sleeping') : quiet ? tr('安静陪伴','Paused') :
    state==='listen' || state==='preview' ? tr('一起听歌','Listening') :
    visit ? (visit.path.island ? tr('灵动岛旁','By the island') : tr('顶栏散步','Top bar')) :
    perch ? tr('在窗沿上','On a window') : enabled('pin') ? tr('已置顶','Pinned') : tr('在桌面上','On desktop');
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
    ...(page===4 ? adventurePanel() : page===3 ? wardrobe() : page===2 ? options() : page===1 ? chatPanel() : controls())
  ]);
}

desk.on('media', e=>{
  // 宿主在切歌或播放状态变化时发出 media。只使用播放状态，不记录歌名。
  const on=e.playing===true || e.playing===1;
  if (playing===on && !on) return;
  now=Date.now();
  if (on && enabled('party')) solo();
  else {partyUntil=0;nextParty=Infinity;}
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
  if (!initial && screen.id!==s.id) {
    sequence=outing=null;
    changeScreen(s);
  }
  if (editor && (screen.left!==s.left || screen.top!==s.top || screen.w!==s.w || screen.h!==s.h)) hush();
  screen=s;
  syncMenu();
  if (s.full) {
    if (outing || journey || state==='islandNap') relax();
    outing=sequence=null;stopWand();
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
  if (e.name==='token' && pendingGift>=0 && tokenFrame && now<giftUntil && e.button===0) {
    if (e.type==='down') giftPress=true;
    if (e.type==='up' && giftPress) collectGift();
    return;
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
    noteInteraction();
    interaction++;
    if (chat.autoBusy) {
      chat.generation++;
      chat.autoBusy=false;
      if (bubble?.wait) hush();
      planChat();
      panel(true);
    }
    gaze=null;
    grab={screen:screen.id,x:e.x,y:e.y,since:now,last:now,moved:false,level:catLevel()};
  } else if (grab && (e.type==='move' || e.type==='up' && (grab.moved || grab.screen!==screen.id) && e.over)) {
    grab.last=now;
    if (!grab.moved) {
      if (grab.screen===screen.id && Math.hypot(e.x-grab.x,e.y-grab.y)<5) return;
      lifts=enabled('moods') && now-lastLift<=18000?lifts+1:1;lastLift=now;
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
      if (state==='sulk') {soothe();return tick();}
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
  if (['wand','trip','surprise','prank'].includes(act)) return adventure(act);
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
  if (act==='pin') return desk.set('pin',enabled('pin')?'0':'1');
  if (act==='speak') return replyHere();
  if (act==='page') {
    page=Math.max(0,pages.indexOf(text));
    if (page===3) previewStart=Date.now();
    return panel(true);
  }
  if (act.startsWith('chat_')) return chatAction(act,text);
  if (act==='size' && Number.isFinite(+text)) return desk.set('size',clamp(Math.round(+text/8)*8,72,208));
  if (act==='energy' && energies.includes(text)) return desk.set('energy',levels[energies.indexOf(text)]);
  if (act.startsWith('pref_') && ['0','1'].includes(text)) {
    const key=act.slice(5);
    if (key==='chain' || switches.some(([name])=>name===key)) return desk.set(key,text);
    if (extras.some(([name])=>name===key)) {
      desk.storage.set('funPrefs',{...funPrefs,[key]:text});
      funPrefs[key]=text;
      settingsChanged();
    }
    return;
  }
  noteInteraction();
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
    if (act==='listen') previewMusic();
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
desk.on('set',settingsChanged);
function settingsChanged() {
  now=Date.now();
  refreshChatConfig();
  syncMenu();
  panelKey='';
  if (panelOpen) panel(true);
  if (!screen || screen.full) return;
  if (state==='sulk' && !enabled('moods')) relax();
  if (dockTrip?.sneak && !enabled('mischief')) dockTrip.sneak=false;
  if (!enabled('party')) partyUntil=0;
  else if (playing && nextParty===Infinity) solo();
  if (!enabled('moods')) lifts=0;
  if (!enabled('pointer') || !enabled('eggs')) still=null;
  if (state==='islandNap' && !enabled('eggs')) relax();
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
}
desk.on('show',()=>{panelOpen=true;panel(true);});
desk.on('hide',()=>{panelOpen=false;});
desk.bar({icon:'E734',text:tr('釉团','Youtuan')});
syncMenu();
panel();
