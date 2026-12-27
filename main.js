// 釉团 · DeskGlaze API 5。所有坐标均为主屏逻辑像素。
// 精灵的锚点按原始 320 格计算。4×4 图集中的帧已处理好方向和窗口裁切。
'use strict';
const clips = JSON.parse(desk.readText('clips.json'));
for (const c of Object.values(clips)) c.ms = c.frames.reduce((sum, f) => sum + f[1], 0);
const tr = (zh, en) => desk.lang === 'zh' ? zh : en;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const random = (a, b) => a + Math.random() * (b-a);
const pick = xs => xs[Math.floor(random(0, xs.length))];
const enabled = key => String(desk.settings[key] ?? 1) !== '0';
const energy = () => clamp(+desk.settings.energy || 1, 0.5, 1.8);
const rounded = x => Math.round(x * 10) / 10;
const sprite = (id, x, y, size) => ['sprite',x,y,size,size,4,4,id%16,'cat'+Math.floor(id/16)+'.png'].join(' ');
const intersects = (a,b) => a.x < b.x+b.w && b.x < a.x+a.w && a.y < b.y+b.h && b.y < a.y+a.h;
function frameAt(clip, elapsed) {
  let t = clip.loop ? elapsed % clip.ms : Math.min(clip.ms-1, elapsed);
  for (const [id, ms] of clip.frames) {
    if (t < ms) return {id, delay:ms-t};
    t -= ms;
  }
  return {id:clip.frames[0][0], delay:30};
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

function animate(mode, key, duration = clips[key].ms) {
  state = mode;
  action = key;
  began = now;
  end = now + duration;
  movement = null;
}
function relax(ms = random(2500,5600)/energy()) {
  animate('rest','idle',ms);
}
function say(zh,en,ms=1700) {
  if (!enabled('talk') || visit) return;
  const text = tr(zh,en);
  bubble = {text, until:now+ms};
}
function hush() {
  if (bubble) desk.layer('message',null);
  bubble = null;
}
function erase() {
  if (held) { desk.layer('held',null); held=false; }
  clearEffects();
  if (lastPic) desk.layer('kitten',{w:0,h:0,draw:[]});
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
  if (!b || b.low || !Array.isArray(b.items) || b.h<20 || b.w<24 || screen.full) return [];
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
  for (const i of b.items) block(b.x+i.x-7,b.x+i.x+i.w+7);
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
function goTop(manual=false,nearX=null) {
  nextVisit=now+random(65000,125000)/energy();
  const paths=topPaths();
  if (!paths.length) {
    if (manual) say('顶栏没有空位啦','No space on the bar');
    return false;
  }
  let p;
  if (nearX!=null) {
    p=paths.find(v=>v.l<=nearX && nearX<=v.r);
    if (!p) return false;
  } else {
    const byIsland=paths.filter(v=>v.island);
    const roomy=paths.filter(v=>v.r-v.l>v.width*1.5);
    p=pick(byIsland.length ? byIsland : roomy.length ? roomy : paths);
  }
  visit={path:p,until:now+(manual?23500:random(10000,17000)),back:x/screen.w,manual};
  size=p.width;
  const toRight=screen.island ? p.r<=screen.island.x : Math.random()<.5;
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
  animate('listen','listen',Infinity);
}
function autoMusic() {
  if (!screen || screen.full || grab || game) return;
  if (!listening()) {
    if (state==='listen') relax();
    return;
  }
  if (state==='rest' || (sleepy() && napKind!=='manual') || state==='greeting') startMusic();
}
function pointerEvent(e) {
  if (!enabled('pointer') || grab || game || quiet || sleepy()) return;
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
  if (!['rest','listen','preview'].includes(state)) return;
  const dx=(e.x-x)/size, dy=(y-e.y)/size;
  const had=gaze && now-gaze.at<750;
  const onHead=dx>-.36 && dx<.32 && dy>.36 && dy<.90;
  let strokes=had && onHead ? gaze.strokes : 0;
  let side=had && onHead ? gaze.side : 0;
  if (onHead && Math.abs(dx)>.065 && Math.sign(dx)!==side) {
    side=Math.sign(dx);
    strokes++;
  }
  gaze={side,strokes,at:now,id:dx<-.12?4:dx>.12?6:5};
  if (strokes>=3 && now>=nextStroke) {
    nextStroke=now+2600;
    gaze=null;
    desk.storage.set('pats',++pats);
    heartsUntil=now+1550;
    rememberMoment('刚被轻轻摸了摸头');
    animate('emote',listening()?'groove':'tail');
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
  if (now>=end) { sit(null,m.to); relax(1450); }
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
  const duration = 1000*distance/(size*1.42);
  animate('run',goal < x ? 'run_left' : 'run_right',duration);
  movement = {from:x,to:goal};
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
    if (enabled('roam') && Math.random()<.54) return run();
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
  if (enabled('roam') && r<.38) return run(null,r<.15);
  if (enabled('nap') && r>.92 && now>restUntil) return nap('short');
  animate('emote',pick(['blink','blink','tail','jump','wave','peekaboo']));
}
function advance() {
  if (state==='hop') return stepHop();
  if (visit && !grab && (now>=visit.until || screen.saver || screen.idle)) leaveTop();
  if (!visit && !quiet && !game && !perch && !grab && !screen.idle && !screen.saver &&
      enabled('top') && now>=nextVisit && ['rest','listen'].includes(state)) goTop();
  autoMusic();
  if (state==='run') {
    const a = support(), t = clamp((now-began)/(end-began),0,1);
    x = clamp(movement.from+(movement.to-movement.from)*t,a.l,a.r);
    const w = perch && getWin(perch.id);
    if (w) perch.ratio=(x-w.x)/w.w;
  }
  if (now < end || (grab && !grab.moved)) return;
  switch (state) {
    case 'show': return animate('peek','peek_'+game.site.edge,game.manual ? 5500 : 3600);
    case 'peek': return retreat(false);
    case 'hide': return nextWindow();
    case 'between': return reveal();
    case 'pickup': return animate('drag','drag',Infinity);
    case 'fall': return animate('landed','land',clips.land.ms-205);
    case 'doze': return animate('sleep','sleep',Infinity);
    case 'rest': return decide();
    default: return relax();
  }
}
function updateLayout() {
  if (visit) return checkTop();
  size=desktopSize();
  if (state==='hop') return;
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
  if (effectKey) desk.layer('effects',null);
  effectKey='';
}
function drawEffects(left,top) {
  const kind=now<heartsUntil?'heart':action==='listen'||action==='groove'?'music':
    state==='sleep'?'sleep':action==='jump'?'spark':'';
  if (!kind || !enabled('effects') || screen.saver || grab || visit || game ||
      occupied({x:x-size*.24,y:top+size*.17,w:size*.48,h:size*.56})) {
    clearEffects();
    return Infinity;
  }
  const interval=kind==='sleep'?150:80;
  const frame=Math.floor(now/interval), delay=interval-now%interval;
  const key=[kind,frame,left,top,size].join('/');
  if (effectKey===key) return delay;
  const n=kind==='spark'?5:kind==='sleep'?2:3;
  const period=kind==='sleep'?3200:kind==='music'?2040:1370;
  const w=Math.min(screen.w,Math.ceil(size*2)),h=Math.min(screen.h,Math.ceil(size*1.4));
  const ox=clamp(Math.round(left-size*.5),0,screen.w-w);
  const oy=clamp(Math.round(top-size*.4),0,screen.h-h);
  const draw=[];
  const colors=['#27B9C0','#FF9A49','#E06BAD','#9D8DF0','#FFB522'];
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
    desk.layer('effects',{x:ox,y:oy,w,h,level:'desktop',hit:false,draw});
    effectKey=key;
  } else clearEffects();
  return delay;
}

// 图层。静止时只在帧期限到达时唤醒，移动同一帧只提交新的位置。
function draw() {
  if (state==='between') return end-now;
  const c = clips[action], dt = Math.max(0,now-began);
  const frame = frameAt(c,state==='landed' ? dt+205 : state==='fall' ? 0 : dt);
  if (gaze && (now-gaze.at>1000 || !enabled('pointer'))) gaze=null;
  if (state==='rest' && gaze && !quiet) frame.id=gaze.id;
  let foot = y;
  if (state==='fall') foot = movement.feet+(y-movement.feet)*clamp(dt/(end-began),0,1)**2;
  if (action==='jump' && state!=='hop' && !visit) {
    const t = clamp((dt-305)/510,0,1);
    foot -= 4*t*(1-t)*clamp(y-area().t-size*.9,0,size*.55);
  }
  const left = rounded(x-c.anchor[0]*size/320), top = rounded(foot-c.anchor[1]*size/320);
  // 桌宠和气泡默认在应用窗口之下。拖动时原生窗口正捕获鼠标，不能切换
  // 它的层级（宿主会重建 HWND）。用透明的第 45 格保留捕获，另画可穿透的拎起姿势。
  const level=grab ? grab.level : visit ? 'top' : 'desktop';
  const carrying=!!grab?.moved && level==='desktop';
  const near=enabled('pointer') && !game && !quiet && !carrying ? Math.round(size*.8) : 0;
  const pos = left+','+top, pic = [size,frame.id,near,level,carrying].join('/');
  if (held && !carrying) { desk.layer('held',null); held=false; }
  if (pic!==lastPic || pos!==lastPos) {
    const patch = {x:left,y:top};
    if (pic!==lastPic) Object.assign(patch,{w:size,h:size,hit:true,near,level,draw:[sprite(carrying?45:frame.id,0,0,size)]});
    desk.layer('kitten',patch);
    if (carrying) {
      const overlay={x:left,y:top};
      if (pic!==lastPic) Object.assign(overlay,{w:size,h:size,hit:false,level:'top',draw:[sprite(frame.id,0,0,size)]});
      desk.layer('held',overlay);
      held=true;
    }
    lastPos=pos; lastPic=pic;
  }
  let delay = Math.min(frame.delay,end-now);
  if (state==='run' || state==='fall' || action==='jump' && dt>=300 && dt<815)
    delay = Math.min(delay,screen.saver ? 36 : 16);
  if (visit) delay=Math.min(delay,visit.until-now);
  delay=Math.min(delay,drawEffects(left,top));
  if (bubble && (!enabled('talk') || now>=bubble.until)) hush();
  if (bubble) {
    const a = area(), msg=bubble.text;
    const width = Math.min(screen.w-8,[...msg].reduce((n,ch)=>n+(ch.charCodeAt(0)>255?13:7.4),24));
    const bx = Math.round(clamp(left+(size-width)/2,4,screen.w-width-4));
    const by = Math.round(clamp(top-30<a.t ? top+size : top-30,a.t,a.b-28));
    const at = bx+','+by;
    const box={x:bx,y:by,w:width,h:28};
    if (occupied(box) || screen.island && intersects(box,screen.island)) {
      hush();
      return delay;
    }
    if (bubble.pos!==at) {
      const patch = {x:bx,y:by};
      if (!bubble.pos) Object.assign(patch,{w:width,h:28,hit:false,level:'desktop',draw:[
        'rect 0 0 '+width+' 28 13 #FFF7E7',
        'text 0 3 '+width+' 22 12.5 c #633E34 '+msg
      ]});
      desk.layer('message',patch);
      bubble.pos=at;
    }
    delay = Math.min(delay,bubble.until-now);
  }
  return delay;
}
function tick() {
  clearTimeout(tickId);
  now=Date.now();
  if (!screen || screen.full) return;
  if (grab && now-grab.since>60000 && now-grab.last>30000) {
    if (grab.moved) drop(x,y);
    grab=null;
  }
  if (state==='sleep' && now>=napUntil && !(napKind==='idle' && (screen.idle || screen.saver))) wake();
  advance();
  const delay = draw();
  maybeInitiate();
  syncMenu();
  if (panelOpen) panel();
  tickId=setTimeout(tick,clamp(grab && !grab.moved ? 80 : delay,8,1000));
}

function menu() {
  const commands = [
    ['pet','摸摸头','Pet'],
    ['jump','跳一下','Jump'],
    ['run','跑一圈','Run'],
    ['nap',sleepy()?'叫醒釉团':'睡一觉',sleepy()?'Wake up':'Sleep'],
    ['top',visit?'离开顶栏':'去顶栏溜达',visit?'Leave top bar':'Visit top bar'],
    ['listen','听歌动作','Headphones'],
    ['game',game?'结束捉迷藏':'窗口捉迷藏',game?'Finish game':'Hide and seek'],
    ['perch','坐上窗沿','Sit on window'],
    ['home','回到桌面','Back to desktop'],
    ['quiet',quiet?'恢复自动活动':'暂停自动活动',quiet?'Resume roaming':'Pause roaming']
  ];
  return commands.map(([act,zh,en])=>({text:tr(zh,en),act}));
}
let menuKey='';
function syncMenu() {
  const key = [!!game,sleepy(),quiet,!!visit].join(',');
  if (key===menuKey) return;
  menuKey=key;
  desk.menu(menu());
}
// 互动区固定三列，卡片短标签与右键菜单的完整描述分别排版。
let page=0;
const pages=[tr('陪我玩','Play'),tr('聊天','Chat'),tr('偏好设置','Settings')];
const energies=[tr('悠闲','Relaxed'),tr('适中','Normal'),tr('活泼','Playful')];
const levels=['0.55','1','1.6'];
const switches=[
  ['roam','E7C1','随机跑动','Roam'],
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
    ...shortcuts.map(([act,icon,zh,en])=>({tag:'cell',cols:4,act,icon,right:tr(zh,en)}))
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
function rememberMoment(text) {
  if (proactive() && chat.session) chat.moment={at:now,text};
}
function planChat() {
  // 在原有动画时钟上检查到期时间。错过的时段不补发，也不积攒调用次数。
  chat.next=proactive() && chat.session ?
    Math.max(Date.now()+60000,chat.last ? chat.last+interval()*60000 : 0) : Infinity;
}
function autoReady() {
  if (!proactive() || !chat.session || !enabled('talk') || !screen || screen.full ||
      screen.idle || screen.saver || quiet || grab || visit || game || bubble ||
      !['listen','rest'].includes(state)) return false;
  const cat={x:x-size*.43,y:y-size*.94,w:size*.96,h:size*.94};
  const bx=clamp(x+size*.0625-142,4,screen.w-288);
  const by=cat.y-30<area().t ? cat.y+size : cat.y-30;
  const speech={x:bx,y:by,w:284,h:28};
  return !occupied(cat) && fits(speech) && !occupied(speech);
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
  return '现在是'+time+'，小猫'+scene+'。'+detail+'。请以釉团的口吻主动搭句话，可以延续刚才的话题，'+
    '也可以从猫咪自己的小事聊起，不要重复提醒。最多一句，尽量在18字内。'+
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
  const schedule=[proactive(),interval(),enabled('talk')].join(',');
  if (schedule!==chat.schedule) {
    if (chat.autoBusy) { chat.generation++; chat.autoBusy=false; }
    if (!proactive()) chat.moment=null;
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
    data.push({tag:'switch',act:'chat_auto',icon:'E823',text:tr('主动搭话','Start chats'),check:proactive()});
    if (proactive()) {
      data.push({tag:'select',act:'chat_interval',options:intervalLabels,value:intervalLabels[intervals.indexOf(interval())]},
        info(enabled('talk') ? tr('已保存的连接重启后自动生效，调用可能计费。','Saved connections resume on startup. Fees may apply.')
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
    gentle:'温柔细心，会倾听，偶尔轻声说喵。',
    playful:'活泼好奇，喜欢小小的玩笑和俏皮的猫咪语气。',
    aloof:'有点傲娇，嘴硬心软，关心对方，不挖苦人。',
    custom:persona()
  };
  return '你是桌宠小猫釉团（Youtuan）。用对方的语言简短自然地回答，一到两句话。'+
    '不声称能读取用户屏幕或控制电脑。说话风格为「'+styles[styleId()]+'」。'+
    '开头可用一个动作标记 [wave]、[heart]、[jump]、[tail] 或 [peek]，接着写纯文本。';
}
function showReply(reply,mood) {
  if (!screen || screen.full || grab || game || sleepy() || quiet || visit ||
      !['rest','listen','greeting','emote'].includes(state)) return;
  now=Date.now();
  const motion={wave:'wave',heart:'tail',jump:'jump',tail:'tail',peek:'peekaboo'}[mood]||'wave';
  if (mood==='heart') heartsUntil=now+1650;
  animate('emote',listening()?'groove':motion);
  // 只把纯文本传给画布，限制宽度，不让模型生成指令或改变设置。
  const line=shortText(reply.replace(/;/g,'；').replace(/\|/g,'｜'),Math.min(23,Math.max(6,Math.floor((screen.w-32)/13))));
  if (enabled('talk')) {
    say(line,line,3900);
    bubble.chat=true;
  }
  tick();
}
function chatAction(act,text='') {
  if (page!==1) return;
  if (act==='chat_toggle' && ['0','1'].includes(text)) return desk.set('ai',text);
  if (act==='chat_auto' && ['0','1'].includes(text)) return desk.set('proactive',text);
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
  } else if (act==='chat_send' && chat.session && !chat.pending && !chat.autoBusy && text.trim()) {
    const msg=text.trim();
    if ([...msg].length>240) chat.error=tr('一次最多发送 240 个字。','Keep your message within 240 characters.');
    else return sendChat(msg);
  }
  panel(true);
}
async function sendChat(user,background=false) {
  if (!chat.session || chat.prompting || chatProblem()) return;
  const generation=++chat.generation;
  const connection=chat.session;
  const messages=[{role:'system',content:personality()}];
  for (const item of chat.history) {
    messages.push({role:'user',content:item.user||'请主动搭话。'});
    messages.push({role:'assistant',content:item.reply});
  }
  messages.push({role:'user',content:user||openingPrompt()});
  const headers={'Content-Type':'application/json'};
  chat.pending=user||'';
  chat.autoBusy=!user;
  chat.error='';
  panel(true);
  try {
    if (connection.kind==='dpapi') {
      let token;
      try { token=await unlockCredential(connection); }
      catch {
        if (generation!==chat.generation) return;
        pauseConnection();
        chat.error=tr('无法解密，自动连接已暂停。请用原 Windows 账户重试或重新保存。','Cannot unlock. Retry with the original Windows account or replace the key.');
        panel(true);
        return;
      }
      if (generation!==chat.generation || connection.site!==endpoint()) return;
      if (background && (panelOpen || !autoReady())) {
        chat.autoBusy=false;
        planChat();
        panel(true);
        return;
      }
      headers.Authorization='Bearer '+token;
    } else if (connection.token) headers.Authorization='Bearer '+connection.token;
    chat.last=Date.now();
    planChat();
    if (connection.kind && proactive()) writeConnection({...connection,last:chat.last});
    const result=await fetch(endpoint(),{method:'POST',headers,
      body:JSON.stringify({model:modelName(),messages,stream:false,max_tokens:180})});
    if (generation!==chat.generation) return;
    if (!result.ok) {
      if (result.status===401 || result.status===403) {
        pauseConnection();
        chat.error=tr('认证失败，请重新输入密钥。','Authentication failed. Check your key.');
      } else chat.error=tr('请求失败，请检查模型和接口。','Check your model and endpoint.')+' HTTP '+Number(result.status);
    } else {
      const data=await result.json();
      if (generation!==chat.generation) return;
      const content=data?.choices?.[0]?.message?.content;
      const clean=typeof content==='string'?content.replace(/[\x00-\x1f\x7f]/g,' ').replace(/\s+/g,' ').trim():'';
      const mark=clean.match(/^\[(wave|heart|jump|tail|peek)\]\s*/);
      const reply=shortText(clean.slice(mark?.[0].length||0).trim(),240);
      if (!reply) chat.error=tr('未收到文字回复，请检查模型格式。','No text reply. Check the model format.');
      else if ((user || reply!=='[skip]') && (!background || autoReady())) {
        chat.history=chat.history.concat({user,reply}).slice(-4);
        showReply(reply,mark?.[1]);
      }
    }
  } catch {
    if (generation!==chat.generation) return;
    chat.error=tr('连接超时或回复格式有误，请检查服务。','Connection or response error. Check the service.');
  }
  chat.pending='';
  chat.autoBusy=false;
  panel(true);
}

function panel(force=false) {
  const key=[page,state,hits,pats,quiet,!!perch,game?.score,!!visit,visit?.path.island].join(',');
  if (!force && key===panelKey) return;
  panelKey=key;
  const status = game ? tr('找到 '+game.score+' / 5','Found '+game.score+' / 5') :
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
    ...(page===2 ? options() : page===1 ? chatPanel() : controls())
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
  const initial = !screen, wasFull = screen?.full, oldIdle=screen?.idle;
  screen=s;
  if (s.full) {
    clearTimeout(tickId);
    grab=gaze=null;
    leaveTop();
    erase();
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
  if (!screen || screen.full || e.name!=='kitten') return;
  now=Date.now();
  if (['near','far','wheel'].includes(e.type)) {
    if (e.type==='wheel' && state==='hop') return;
    pointerEvent(e);
    tick();
    return;
  }
  if (e.button!==0) return;
  if (e.type==='down') {
    gaze=null;
    grab={x:e.x,y:e.y,since:now,last:now,moved:false,level:visit?'top':'desktop'};
  } else if (e.type==='move' && grab) {
    grab.last=now;
    if (!grab.moved) {
      if (Math.hypot(e.x-grab.x,e.y-grab.y)<5) return;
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
  } else if (e.type==='up' && grab) {
    const moved=grab.moved;
    grab=null;
    if (moved) {
      const b=screen.bar;
      if (!(b && e.y<=b.y+b.h+3 && goTop(true,e.x))) drop(x,y);
    }
    else if (state!=='fall') {
      if (state==='hop') sit(null,x);
      pet();
    }
  } else return;
  tick();
});
desk.on('act',({act,text})=>{
  if (act==='page') {
    page=Math.max(0,pages.indexOf(text));
    return panel(true);
  }
  if (act.startsWith('chat_')) return chatAction(act,text);
  if (act==='size' && Number.isFinite(+text)) return desk.set('size',clamp(Math.round(+text/8)*8,72,208));
  if (act==='energy' && energies.includes(text)) return desk.set('energy',levels[energies.indexOf(text)]);
  if (switches.some(([name])=>act==='pref_'+name) && ['0','1'].includes(text))
    return desk.set(act.slice(5),text);
  if (!screen || screen.full || grab) return;
  now=Date.now();
  if (state==='hop') { sit(null,x); relax(); }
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
    if (act==='jump') animate('emote','jump');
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
