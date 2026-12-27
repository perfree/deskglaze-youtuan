const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname,'..');
const read = f=>fs.readFileSync(path.join(root,f),'utf8');
const screen = () => ({
  w:1600,h:1000,scale:1.5,bar:{x:0,y:0,w:1600,h:32},
  dock:{x:400,y:930,w:800,h:70,pos:0},
  windows:[{id:'a',x:210,y:240,w:425,h:370},{id:'b',x:890,y:350,w:435,h:315}]
});
function harness(layout=screen(), settings={}) {
  let time=100000, timer=0, count=0, seed=8941;
  const timers=new Map(), handlers={}, layers={}, storage=new Map();
  const math=Object.create(Math);
  math.random=()=>((seed=seed*16807%2147483647)/2147483647);
  let panel=[];
  const desk={
    lang:'zh',settings,storage,readText:read,bar(){},panel(v){panel=v},menu(){},
    set(k,v){settings[k]=String(v);handlers.set(settings)},
    on:(name,f)=>{handlers[name]=f},
    layer(name,v) {
      if(!v){delete layers[name];return}
      for(let p of ['x','y','w','h']) if(p in v) assert(Number.isFinite(v[p]),p);
      layers[name]={...layers[name],...v};
      count++;
    }
  };
  const env=vm.createContext({desk,Math:math,Date:{now:()=>time},
    setTimeout(f,delay){timers.set(++timer,{f,at:time+delay});return timer},
    clearTimeout(n){timers.delete(n)}
  });
  vm.runInContext(read('main.js'),env);
  function elapse(ms) {
    const stop=time+ms;
    while(timers.size){
      assert.equal(timers.size,1);
      const [id,q]=timers.entries().next().value;
      if(q.at>stop)break;
      assert(q.at>time);
      timers.delete(id);time=q.at;q.f();
    }
    time=stop;
  }
  const event=(type,x=700,y=350,button=0)=>handlers.layer({name:'kitten',type,x,y,button});
  handlers.space(layout);
  return {read:code=>vm.runInContext(code,env),elapse,layers,storage,layout,handlers,event,
    click(){event('down');event('up')},act:(act,text)=>handlers.act({act,text}),count:()=>count,
    panel:()=>panel,
    set(patch){Object.assign(settings,patch);handlers.set(patch)}};
}
test('28 sequences, all frame addresses exist and art stays inside store limits',()=>{
  const clips=JSON.parse(read('clips.json'));
  assert.equal(Object.keys(clips).length,28);
  const slots=new Set();
  for(let c of Object.values(clips)){
    for(let [id,d] of c.frames){assert(d>0);slots.add(id)}
  }
  assert.equal(slots.size,104);
  for(const id of slots){
    const png=fs.readFileSync(path.join(root,'cat'+(id>>4)+'.png'));
    assert(png.length<=1048576);
    assert.equal(png.readUInt32BE(16),896);assert.equal(png.readUInt32BE(20),896);
    assert.equal(png[25],6);
  }
});
test('tap, drag threshold, mouse capture, gravity and moving supports',()=>{
  const h=harness();
  h.event('down',40,50);h.event('move',42,53);h.event('up');
  assert.equal(h.storage.get('pats'),1);
  h.event('down');h.event('move',405,100);h.elapse(850);
  assert.equal(h.read('state'),'drag');
  assert.equal(h.layers.kitten.x,341);
  h.event('up');h.elapse(1150);
  assert.equal(h.read('perch.id'),'a');
  const prev=h.layers.kitten;
  h.layout.windows[0].x+=55;h.layout.windows[0].y+=61;h.handlers.space(h.layout);
  assert.equal(h.layers.kitten.x-prev.x,55);
  assert.equal(h.layers.kitten.y-prev.y,61);
  h.layout.windows.shift();h.handlers.space(h.layout);
  assert.equal(h.read('perch'),null);
  assert.equal(h.read('y'),928);
});
test('seeking follows the same window, switches on a hit and finishes at five',()=>{
  const h=harness();
  h.act('game');const first=h.read('game.site.id');
  h.elapse(1200);
  const w=h.layout.windows.find(w=>w.id===first),old=h.layers.kitten;
  w.x+=45;w.y+=15;h.handlers.space(h.layout);
  assert(Math.abs(h.layers.kitten.x-old.x-45)<0.01);
  assert(Math.abs(h.layers.kitten.y-old.y-15)<0.01);
  w.w+=66;w.h+=40;h.handlers.space(h.layout);
  assert(h.read('Math.abs(edgePosition(game.site).x-x)<0.01 && Math.abs(edgePosition(game.site).y-y)<0.01'));
  for(let i=0;i<5;i++){
    assert.equal(h.read('state'),'peek');
    if(i===1)assert.notEqual(h.read('game.site.id'),first);
    h.click();assert.equal(h.read('state'),'hide');
    h.click();h.elapse(2400);
  }
  assert.equal(h.storage.get('found'),5);
  assert.equal(h.read('game'),null);
});
test('occluded, minimized, closed or missing target, full screen and resize',()=>{
  const h=harness();
  h.act('game');h.elapse(900);
  h.layout.windows=[];h.handlers.space(h.layout);
  assert.equal(h.layers.kitten.w,0);
  h.elapse(1200);assert.equal(h.read('game'),null);
  h.layout.windows=[{id:'max',x:0,y:0,w:1600,h:1000}];
  h.act('game');assert.equal(h.read('game'),null);
  h.handlers.space({w:1600,h:1000,full:true});
  assert.equal(h.layers.kitten.w,0);
  h.handlers.space(h.layout);h.set({size:'160',talk:'0'});
  assert.equal(h.layers.kitten.w,160);
  assert.equal(h.layers.message,undefined);
});
test('manual nap, auto nap, waking, menu actions, quiet mode',()=>{
  const h=harness();
  h.act('nap');h.elapse(120000);
  assert.equal(h.read('state'),'sleep');h.click();assert.equal(h.read('state'),'wake');
  h.elapse(2300);h.handlers.space({...h.layout,idle:true});h.elapse(3300);
  assert.equal(h.read('state'),'sleep');
  h.handlers.space(h.layout);assert.equal(h.read('state'),'wake');
  h.act('home');h.act('run');const x=h.read('x');h.elapse(200);
  assert.notEqual(h.read('x'),x);
  h.act('quiet');h.elapse(200000);assert.equal(h.read('state'),'rest');
  h.act('perch');assert(h.read('perch'));h.act('jump');h.elapse(520);
  assert(h.layers.kitten.y<h.read('y-size*.95'));
});
test('six simulated minutes, spontaneous play and no stale timers',()=>{
  const h=harness();
  let seen=new Set();
  for(let i=0;i<3600;i++){
    h.elapse(100);seen.add(h.read('state'));
    if(i%7===0)h.handlers.space(h.layout);
    const v=h.layers.kitten;
    if(v.w>0)assert(v.x>-v.w && v.x<1600 && v.y>-v.h && v.y<1000);
  }
  for(let state of ['peek','run','rest','sleep'])assert(seen.has(state),state);
  assert(h.count()<17000);
});

function drag(h,x,y) {
  h.event('down');
  h.event('move',x,y);
  h.event('up',x,y);
}
test('desktop bottom at both sides, real Dock lip in the middle, hidden or resized Dock',()=>{
  for(const size of [72,128,208]){
    const h=harness(screen(),{size});
    for(const [x,y] of [[144,997],[395,997],[810,928],[1201,997],[1430,997]]){
      drag(h,x,775);h.elapse(1200);
      assert.equal(h.read('y'),y);
      if(y===997)assert(h.read('x+size*.55<400 || x-size*.48>1200'));
    }
    h.layout.dock={x:80,y:915,w:1450,h:85,pos:0};
    h.handlers.space(h.layout);
    assert.equal(h.read('y'),913);
    delete h.layout.dock;
    h.handlers.space(h.layout);
    assert.equal(h.read('y'),997);
  }
});
test('crossing a Dock edge lands on the new surface, and reacts to layout mid-jump',()=>{
  const h=harness();
  for(const [from,to] of [['left','dock'],['dock','right'],['right','dock'],['dock','left']]){
    h.read(`sit(null,floors().find(p=>p.kind==='${from}').${from==='left'||to==='right'?'r':'l'});run(null,true);tick()`);
    assert.equal(h.read('state'),'hop');
    h.elapse(600);assert(h.read('y<928'));
    h.elapse(750);assert.equal(h.read('ground(x).kind'),to);
    assert.equal(h.read('y'),to==='dock'?928:997);
  }
  h.read('run(null,true);tick()');h.elapse(500);
  delete h.layout.dock;
  h.handlers.space(h.layout);
  assert.equal(h.read('y'),997);
  assert.equal(h.read('state'),'rest');
});
function barScreen(){
  const s=screen();
  s.bar={x:80,y:4,w:1360,h:30,items:[{x:0,w:260},{x:1090,w:270}]};
  s.island={x:708,w:184,y:4,h:30,open:false};
  return s;
}
test('top bar respects offset icons, island, live resizing and missing geometry',()=>{
  const s=barScreen(),h=harness(s,{size:72});
  h.act('top');assert(h.read('visit.path.island'));
  for(let i=0;i<210;i++){
    h.elapse(30);
    const c=h.layers.kitten;
    assert.equal(c.w,28);
    assert(c.x>=347 && c.x+c.w<=1163 && c.y>=4 && c.y+c.h<=34);
    assert(c.x+c.w<=696 || c.x>=904);
    assert.equal(h.layers.message,undefined);
  }
  s.island={x:300,w:900,y:0,h:335,open:true};
  h.handlers.space(s);
  assert.equal(h.read('visit'),null);
  assert.equal(h.layers.kitten.w,72);
  s.island=barScreen().island;
  drag(h,506,15);
  assert(h.read('visit.manual'));
  s.bar.items.push({x:380,w:90});
  h.handlers.space(s);
  assert.equal(h.read('visit'),null);
  drag(h,230,15);assert.equal(h.read('visit'),null);
  for(const bar of [{...s.bar,items:[{x:0,w:1360}]},{...s.bar,low:true},{...s.bar,items:undefined},null]){
    s.bar=bar;h.handlers.space(s);h.act('top');
    assert.equal(h.read('visit'),null);
  }
});
test('automatic visit expires and top-bar preference stops further visits',()=>{
  const h=harness(barScreen(),{energy:1.6,nap:0,seek:0});
  for(let i=0;i<350 && !h.read('visit');i++)h.elapse(100);
  assert.equal(h.read('visit.manual'),false);
  h.elapse(18000);assert.equal(h.read('visit'),null);
  h.set({top:0});
  for(let i=0;i<1300;i++){h.elapse(100);assert.equal(h.read('visit'),null)}
});
test('playback state drives listening without metadata and respects manual sleep, grabs and pause',()=>{
  const h=harness();
  const play=()=>h.handlers.media({playing:true,get title(){throw Error('metadata accessed')}});
  play();assert.equal(h.read('state'),'listen');
  assert.match(h.layers.kitten.draw[0],/cat6.png/);
  h.click();assert.equal(h.read('action'),'groove');
  h.elapse(3200);assert.equal(h.read('state'),'listen');
  h.handlers.space({...h.layout,idle:true});h.elapse(65000);
  assert.equal(h.read('state'),'listen');
  h.handlers.space(h.layout);
  h.act('nap');h.elapse(7000);assert.equal(h.read('state'),'sleep');
  h.act('home');h.act('quiet');assert.equal(h.read('state'),'rest');
  h.act('quiet');assert.equal(h.read('state'),'listen');
  h.handlers.media({playing:false});assert.equal(h.read('state'),'rest');
  h.event('down');h.event('move',40,400);play();h.elapse(1800);
  assert.equal(h.read('state'),'drag');
  h.event('up');h.elapse(2800);assert.equal(h.read('state'),'listen');
  h.set({listen:'0'});assert.equal(h.read('state'),'rest');
  assert.deepEqual([...h.storage.keys()],['pats']);
});
test('near and wheel use host events without mouse buttons, with stroke cooldown',()=>{
  const h=harness();
  h.act('home');
  const send=(type,x,delta)=>h.handlers.layer({type,name:'kitten',x:h.read('x+size*'+x),y:h.read('y-.65*size'),delta});
  send('near',-.2);assert.equal(h.read('gaze.id'),4);
  send('near',.2);assert.equal(h.read('gaze.id'),6);
  send('near',-.2);assert.equal(h.storage.get('pats'),1);
  h.act('home');
  for(let x of [-.2,.2,-.2])send('near',x);
  assert.equal(h.storage.get('pats'),1);
  send('far',0);assert.equal(h.read('gaze'),null);
  send('wheel',0,1);assert.equal(h.read('action'),'jump');
  h.elapse(960);send('wheel',0,-1);assert.equal(h.read('action'),'peekaboo');
  h.set({pointer:'0'});h.act('home');h.elapse(900);
  send('wheel',0,-1);send('near',.2);
  assert.equal(h.read('state'),'rest');assert.equal(h.read('gaze'),null);
  assert.equal(h.layers.kitten.near,0);
});
test('panel uses six illustrated cards, four icon shortcuts and native settings',()=>{
  const settings={}, h=harness(screen(),settings);
  h.handlers.show();
  const grid=h.panel().find(c=>c.tag==='columns');
  assert.equal(grid.cols,3);assert.equal(grid.items.length,6);
  for(const [c] of grid.items) {
    assert(c.act && c.draw[0].startsWith('sprite ') && c.draw[1].startsWith('text '));
  }
  const cells=h.panel().filter(c=>c.tag==='cell');
  assert.equal(cells.length,4);
  for(const c of cells) assert(c.icon && c.cols===4 && c.right.length<5);
  h.act('page','偏好设置');
  const switches=h.panel().filter(e=>e.tag==='switch');
  assert.equal(switches.length,8);
  for(const e of switches)assert(e.icon && e.text.length<13);
  h.act('pref_top','0');h.act('size','152');h.act('energy','活泼');
  assert.deepEqual(settings,{top:'0',size:'152',energy:'1.6'});
  assert.equal(h.layers.kitten.w,152);
  assert.equal(h.panel().find(e=>e.act==='pref_top').check,false);
  h.act('page','陪我玩');assert(h.panel().some(e=>e.tag==='columns'));
});
