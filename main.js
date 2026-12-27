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
  if (!enabled('talk')) return;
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
  const bar = screen.bar, dock = screen.dock;
  let l = 2, r = screen.w-2, t = 2, b = screen.h-3;
  if (bar) {
    if (bar.low) b = Math.min(b,bar.y-2);
    else t = Math.max(t,bar.y+bar.h+2);
  }
  if (dock) {
    if (dock.pos === 0) b = Math.min(b,dock.y-2);
    else if (dock.w < dock.h) {
      if (dock.x < screen.w/2) l = Math.max(l,dock.x+dock.w+2);
      else r = Math.min(r,dock.x-2);
    } else t = Math.max(t,dock.y+dock.h+2);
  }
  return {l,r,t,b};
}
function fits(box) {
  const a = area();
  return box.x >= a.l && box.y >= a.t && box.x+box.w <= a.r && box.y+box.h <= a.b &&
    !(screen.island && intersects(box,screen.island));
}
function floorRange(w) {
  const a = area();
  const l = Math.max(a.l, w ? w.x : a.l) + size*.48;
  const r = Math.min(a.r, w ? w.x+w.w : a.r) - size*.55;
  const foot = w ? w.y : a.b;
  if (w && (r < l || foot-size*.92 < a.t || foot > a.b || w.h < 48)) return null;
  return {l,r:Math.max(l,r),y:foot};
}
function support() {
  const win = perch && getWin(perch.id);
  return win && floorRange(win) || floorRange(null);
}
function sit(w, wantedX) {
  const range = floorRange(w);
  if (!range) return false;
  x = clamp(wantedX,range.l,range.r);
  y = range.y;
  perch = w ? {id:w.id,ratio:(x-w.x)/w.w} : null;
  return true;
}
function home(message) {
  game = grab = null;
  hush();
  sit(null, screen.w*.76);
  relax(3400);
  if (message) say(...message);
}
function goPerch() {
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
function run() {
  const a = support();
  if (a.r-a.l < size*.68) sit(null,x);
  const p = support();
  const dir = x > (p.l+p.r)/2 ? -1 : 1;
  const goal = clamp(x+dir*random(1.4,4.2)*size,p.l,p.r);
  const distance = Math.abs(goal-x);
  if (distance < 10) return animate('emote','tail');
  const duration = 1000*distance/(size*1.42);
  animate('run',dir < 0 ? 'run_left' : 'run_right',duration);
  movement = {from:x,to:goal};
}
function nap(kind) {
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
  animate('emote',pick(['wave','tail','peekaboo','jump']));
  say(...pick([['呼噜噜～','Purrr...'],['再摸一下嘛','One more pat?'],['喵！','Meow!'],['星星给你','A star for you']]));
}
function drop(px,py) {
  const feet = py+size*.80;
  const candidates = enabled('perch') ? windows().filter(w => {
    const r = floorRange(w);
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
  if (enabled('nap') && (screen.idle || screen.saver) && now>restUntil) return nap('idle');
  if (screen.idle || screen.saver) return relax(5500);
  if (enabled('seek') && now>=autoSeekAt && windows().length && !perch) {
    if (chooseSite(null)) return seek(false);
    autoSeekAt=now+18000;
  }
  const r = Math.random();
  if (enabled('roam') && r<.38) return run();
  if (enabled('nap') && r>.92 && now>restUntil) return nap('short');
  animate('emote',pick(['blink','blink','tail','jump','wave','peekaboo']));
}
function advance() {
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
  size = Math.floor(Math.min(clamp(+desk.settings.size||128,72,208), screen.w*.55,screen.h*.55));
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
  let foot = y;
  if (state==='fall') foot = movement.feet+(y-movement.feet)*clamp(dt/(end-began),0,1)**2;
  if (action==='jump') {
    const t = clamp((dt-305)/510,0,1);
    foot -= 4*t*(1-t)*clamp(y-area().t-size*.9,0,size*.55);
  }
  const left = rounded(x-c.anchor[0]*size/320), top = rounded(foot-c.anchor[1]*size/320);
  const pos = left+','+top, pic = size+'/'+frame.id;
  if (pic!==lastPic || pos!==lastPos) {
    const patch = {x:left,y:top};
    if (pic!==lastPic) Object.assign(patch,{w:size,h:size,hit:true,draw:[sprite(frame.id,0,0,size)]});
    desk.layer('kitten',patch);
    lastPos=pos; lastPic=pic;
  }
  let delay = Math.min(frame.delay,end-now);
  if (state==='run' || state==='fall' || action==='jump' && dt>=300 && dt<815)
    delay = Math.min(delay,screen.saver ? 36 : 16);
  if (bubble && (!enabled('talk') || now>=bubble.until)) hush();
  if (bubble) {
    const a = area(), msg=bubble.text;
    const width = Math.min(screen.w-8,[...msg].reduce((n,ch)=>n+(ch.charCodeAt(0)>255?13:7.4),24));
    const bx = Math.round(clamp(left+(size-width)/2,4,screen.w-width-4));
    const by = Math.round(clamp(top-30<a.t ? top+size : top-30,a.t,a.b-28));
    const at = bx+','+by;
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
    ['game',game?'结束捉迷藏':'窗口捉迷藏',game?'Finish game':'Hide and seek'],
    ['perch','坐上窗沿','Sit on window'],
    ['home','回到桌面','Back to desktop'],
    ['quiet',quiet?'恢复自动活动':'暂停自动活动',quiet?'Resume roaming':'Pause roaming']
  ];
  return commands.map(([act,zh,en])=>({text:tr(zh,en),act}));
}
let menuKey='';
function syncMenu() {
  const key = [!!game,sleepy(),quiet].join(',');
  if (key===menuKey) return;
  menuKey=key;
  desk.menu(menu());
}
function panel(force=false) {
  const key=[state,action,hits,pats,quiet,!!perch,game?.score].join(',');
  if (!force && key===panelKey) return;
  panelKey=key;
  const status = game ? tr('找到 '+game.score+' / 5','Found '+game.score+' / 5') :
    sleepy() ? tr('睡着了','Sleeping') : quiet ? tr('暂停自动活动','Roaming paused') :
    perch ? tr('在窗沿上','On a window') : tr('在桌面上','On the desktop');
  const title = tr('釉团','Youtuan');
  const id=game?70:sleepy()?21:14;
  desk.panel([
    {tag:'canvas',size:108,w:288,draw:[sprite(id,90,0,108)]},
    {tag:'row',text:title,right:status,bold:true},
    {tag:'row',text:tr('摸摸头','Pats'),right:String(pats)},
    {tag:'row',text:tr('累计找到','Found'),right:String(hits)},
    ...menu().map(m=>({...m,tag:'cell'})),
    {tag:'row',text:tr('按住拖动 · 右键打开菜单','Drag to move · Right-click for menu'),dim:true}
  ]);
}

desk.on('space', s=>{
  now = Date.now();
  const initial = !screen, wasFull = screen?.full, oldIdle=screen?.idle;
  screen=s;
  if (s.full) {
    clearTimeout(tickId);
    grab=null;
    erase();
    return;
  }
  if (initial) x=s.w*.76;
  if (wasFull && (game || state==='pickup' || state==='drag' || state==='fall')) home();
  updateLayout();
  if (oldIdle && !s.idle && sleepy() && napKind==='idle' && !s.saver) wake();
  if (s.idle && !oldIdle && game && !game.manual) home();
  if (s.idle && enabled('nap') && !quiet && !grab && !game && (!oldIdle || now>restUntil) && (state==='rest' || state==='run')) nap('idle');
  if (initial) {
    animate('emote','wave');
    say('你好，我是釉团','Hi, I’m Youtuan');
  }
  tick();
});
desk.on('layer', e=>{
  if (!screen || screen.full || e.name!=='kitten' || e.button!==0) return;
  now=Date.now();
  if (e.type==='down') {
    grab={x:e.x,y:e.y,since:now,last:now,moved:false};
  } else if (e.type==='move' && grab) {
    grab.last=now;
    if (!grab.moved) {
      if (Math.hypot(e.x-grab.x,e.y-grab.y)<5) return;
      game=perch=null;
      grab.moved=true;
      animate('pickup','pickup');
      say('飞起来啦！','Wheee!',1200);
    }
    x=clamp(e.x,size*.38,screen.w-size*.43);
    y=clamp(e.y,size*.09,screen.h-size*.84);
  } else if (e.type==='up' && grab) {
    const moved=grab.moved;
    grab=null;
    if (moved) drop(x,y);
    else if (state!=='fall') pet();
  } else return;
  tick();
});
desk.on('act',({act})=>{
  if (!screen || screen.full || grab) return;
  now=Date.now();
  if (act==='quiet') {
    quiet=!quiet;
    if (quiet && (game || state==='run')) home();
    if (quiet && sleepy() && napKind!=='manual') wake();
    say(quiet?'陪你安静一会儿':'一起玩吧',quiet?'Quiet time':'Let’s play');
  } else if (act==='game') {
    if (game) home();
    else seek(true);
  } else if (act==='home') home(['回来啦','I’m back!']);
  else {
    if (game) home();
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
