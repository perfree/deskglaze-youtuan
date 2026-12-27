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
  const desk={
    lang:'zh',settings,storage,readText:read,bar(){},panel(){},menu(){},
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
    click(){event('down');event('up')},act:act=>handlers.act({act}),count:()=>count,
    set(patch){Object.assign(settings,patch);handlers.set(patch)}};
}
test('26 sequences, all frame addresses exist and art stays inside store limits',()=>{
  const clips=JSON.parse(read('clips.json'));
  assert.equal(Object.keys(clips).length,26);
  const slots=new Set();
  for(let c of Object.values(clips)){
    for(let [id,d] of c.frames){assert(d>0);slots.add(id)}
  }
  assert.equal(slots.size,98);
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
