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
  if (lastPic) desk.layer('kitten',{w:0,h:0,draw:[]});
  lastPic = lastPos = '';
  hush();
}

// 稳定的窗口标识 + 沿边比例。从布局事件重新计算，避免把坐标增量累计成误差。
const windows = () => screen.windows || [];
const getWin = id => windows().find(w => w.id === id);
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
  return {l,r,y:foot};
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
  return fits(region) ? {x:px,y:py,region} : null;
}
function chooseSite(last) {
  const choices = [];
  for (const w of windows()) {
    for (const edge of ['top','left','right','bottom']) {
      for (const ratio of [.25,.5,.74]) {
        const site = {id:w.id,edge,ratio};
        const p = edgePosition(site);
        if (!p) continue;
        // API 只给出矩形，没有 Z 序。将与其他窗口重叠的候选位置排到后面。
        const crowded = windows().some(other => other !== w && intersects(p.region,other));
        const penalty = (site.id === last?.id ? 4 : 0) + (crowded ? 2 : 0) + (edge === last?.edge ? 1 : 0);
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
  if (perch && (!w || !floorRange(w))) {
    const wasAsleep = sleepy();
    sit(null,x);
    if (!wasAsleep) animate('emote','land');
  } else {
    const oldX = x;
    sit(w, w ? w.x+w.w*perch.ratio : x);
    if (state==='run' && !w) {
      const p=ground(x);
      if (movement.to>p.r || movement.to<p.l || Math.abs(x-oldX)>1) relax(1000);
    }
    if (state==='run' && w) {
      movement.from+=x-oldX;
      movement.to+=x-oldX;
    }
  }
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
  const near=enabled('pointer') && !game && !quiet ? Math.round(size*.8) : 0;
  const pos = left+','+top, pic = size+'/'+frame.id+'/'+near;
  if (pic!==lastPic || pos!==lastPos) {
    const patch = {x:left,y:top};
    if (pic!==lastPic) Object.assign(patch,{w:size,h:size,hit:true,near,draw:[sprite(frame.id,0,0,size)]});
    desk.layer('kitten',patch);
    lastPos=pos; lastPic=pic;
  }
  let delay = Math.min(frame.delay,end-now);
  if (state==='run' || state==='fall' || action==='jump' && dt>=300 && dt<815)
    delay = Math.min(delay,screen.saver ? 36 : 16);
  if (visit) delay=Math.min(delay,visit.until-now);
  if (bubble && (!enabled('talk') || now>=bubble.until)) hush();
  if (bubble) {
    const a = area(), msg=bubble.text;
    const width = Math.min(screen.w-8,[...msg].reduce((n,ch)=>n+(ch.charCodeAt(0)>255?13:7.4),24));
    const bx = Math.round(clamp(left+(size-width)/2,4,screen.w-width-4));
    const by = Math.round(clamp(top-30<a.t ? top+size : top-30,a.t,a.b-28));
    const at = bx+','+by;
    if (screen.island && intersects({x:bx,y:by,w:width,h:28},screen.island)) {
      hush();
      return delay;
    }
    if (bubble.pos!==at) {
      const patch = {x:bx,y:by};
      if (!bubble.pos) Object.assign(patch,{w:width,h:28,hit:false,draw:[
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
let preferences=false;
const pages=[tr('陪我玩','Play'),tr('偏好设置','Settings')];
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
  ['talk','E8F2','对话气泡','Speech bubbles']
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
function panel(force=false) {
  const key=[preferences,state,hits,pats,quiet,!!perch,game?.score,!!visit,visit?.path.island].join(',');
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
      {tag:'select',options:pages,value:pages[preferences?1:0],act:'page'}
    ] : [{tag:'row',icon:'E713',text:pages[1],open:':settings:youtuan'}]),
    {tag:'gap'},
    ...(preferences ? options() : controls())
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
    grab={x:e.x,y:e.y,since:now,last:now,moved:false};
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
    preferences=text===pages[1];
    return panel(true);
  }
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
