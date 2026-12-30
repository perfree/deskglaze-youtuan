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
function harness(layout=screen(), settings={}, fetch, storage=new Map(), run, start=100000) {
  let time=start, timer=0, count=0, seed=8941;
  const timers=new Map(), handlers={}, layers={};
  storage.remove=key=>storage.delete(key);
  const math=Object.create(Math);
  math.random=()=>((seed=seed*16807%2147483647)/2147483647);
  let panel=[];
  const opened=[], pokes=[];
  const desk={
    dock:{poke:(id,by)=>pokes.push({id,...by,at:time})},
    lang:'zh',settings,storage,run,readText:read,bar(){},panel(v){panel=v},menu(){},open(t){opened.push(t)},
    set(k,v){settings[k]=String(v);handlers.set(settings)},
    on:(name,f)=>{handlers[name]=f},
    layer(name,v) {
      if(!v){delete layers[name];return}
      for(let p of ['x','y','w','h']) if(p in v) assert(Number.isFinite(v[p]),p);
      layers[name]={...layers[name],...v};
      count++;
    }
  };
  const env=vm.createContext({desk,fetch,Math:math,Date:class extends Date {static now(){return time}},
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
  return {read:code=>vm.runInContext(code,env),elapse,layers,storage,layout,handlers,event,opened,pokes,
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
test('all 28 actions render on all three skins using the same frame timing and offsets',()=>{
  const h=harness(screen(),{size:128,talk:0,roam:0,nap:0,top:0,seek:0});
  const clips=JSON.parse(read('clips.json'));
  const positions=new Map();
  for(const [skin,grid] of [['cat',4],['midnight',6],['fox',6]]) {
    h.set({skin});
    const seen=new Set();
    for(const [key,c] of Object.entries(clips)) {
      let ms=0;
      for (const [id,delay] of c.frames) {
        const cmd=h.read(`state='emote'; action='${key}'; movement=null; began=now-${ms};draw();`);
        assert(cmd>0 || Number.isFinite(cmd));
        const layer=h.layers.kitten;
        assert.equal(layer.draw[0],['sprite',0,0,128,128,grid,grid,id%(grid*grid),skin+Math.floor(id/(grid*grid))+'.png'].join(' '),skin+'/'+key+'/'+ms);
        const k=key+'/'+ms;
        if(skin==='cat')positions.set(k,[layer.x,layer.y]);
        else assert.deepEqual([layer.x,layer.y],positions.get(k));
        seen.add(id);ms+=delay;
      }
    }
    assert.equal(seen.size,104);
  }
});
test('wardrobe compares animations without moving the pet or changing its personality',()=>{
  const settings={...aiSettings(),skin:'cat',style:'custom',persona:'轻声说话'};
  const h=harness(screen(),settings);
  h.act('wardrobe');
  assert.deepEqual(h.opened,[':plugin:youtuan']);
  h.handlers.show();
  const looks=()=>h.panel().find(v=>v.tag==='columns').items.map(([c])=>c);
  assert.equal(looks().map(v=>v.act).join(','),'skin_cat,skin_midnight,skin_fox');
  h.act('nap');h.elapse(3000);
  const asleep=h.read('began');
  for(const name of ['挥爪','跑步','听歌','睡觉','待机']){
    h.act('skin_preview',name);
    assert(looks().every(c=>c.draw.some(op=>op.startsWith('sprite '))));
    assert.equal(h.read('state'),'sleep');
    h.elapse(450);
  }
  h.act('skin_midnight');
  assert.equal(settings.skin,'midnight');
  assert.equal(h.read('began'),asleep);
  assert.equal(h.read('state'),'sleep');
  assert.match(h.layers.kitten.draw[0],/midnight0\.png$/);
  assert.equal(settings.style,'custom');assert.equal(settings.persona,'轻声说话');
  assert.match(h.read('personality()'),/黑猫/);
  h.act('match_voice');assert.equal(settings.style,'aloof');
  h.act('skin_fox');assert.match(h.read('personality()'),/小狐狸/);
  assert.equal(settings.style,'aloof');
  h.act('skin_bad');assert.equal(settings.skin,'fox');
  assert.match(harness(screen(),settings).layers.kitten.draw[0],/fox0\.png$/);
  h.set({skin:'../strange'});assert.match(h.layers.kitten.draw[0],/cat1\.png$/);
});
test('switches refresh sleeping, held and message sprites, even inside a frame',()=>{
  const h=harness(screen(),{skin:'cat',talk:1});
  h.read("showComic('你好');tick()");
  h.set({skin:'midnight'});
  assert(h.layers.message.draw.some(v=>v.includes('#F4F7FF')));
  h.event('down');h.event('move',700,200);
  h.set({skin:'fox'});
  assert.match(h.layers.held.draw[0],/fox1\.png$/);
  assert.match(h.layers.kitten.draw[0],/6 6 9 fox1\.png$/);
  h.event('up');h.elapse(2500);assert(!h.layers.held);
  h.handlers.media({playing:true});h.elapse(2000);
  assert.match(h.layers.kitten.draw[0],/fox2\.png$/);
  h.set({skin:'midnight'});assert.match(h.layers.kitten.draw[0],/midnight2\.png$/);
});
test('switching skin at the Dock updates paw colors without a second poke',()=>{
  const s=dual(),h=harness(s,{...opts17,skin:'midnight'});
  h.act('dockplay');until(h,"dockTrip?.phase==='tap'");h.elapse(340);
  assert(h.layers.paw.draw.some(v=>v.includes('#25253B')));
  h.set({skin:'fox'});
  assert(h.layers.paw.draw.some(v=>v.includes('#412D2A')));
  h.elapse(560);assert.equal(h.pokes.length,1);
});
test('tap, drag threshold, mouse capture, gravity and moving supports',()=>{
  const h=harness();
  h.event('down',40,50);h.event('move',42,53);h.event('up',42,53);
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
  assert.equal(switches.length,13);
  assert(switches.some(e=>e.act==='pref_dockplay'));
  for(const e of switches)assert(e.icon && e.text.length<13);
  h.act('pref_top','0');h.act('size','152');h.act('energy','活泼');
  assert.deepEqual(settings,{top:'0',size:'152',energy:'1.6'});
  assert.equal(h.layers.kitten.w,152);
  assert.equal(h.panel().find(e=>e.act==='pref_top').check,false);
  h.act('page','陪我玩');assert(h.panel().some(e=>e.tag==='columns'));
});

test('maximizing over an existing terminal detaches it in either HWND order',()=>{
  for(const first of [true,false]) {
    const s=screen(),h=harness(s,{size:'72',seek:0,roam:0,top:0});
    assert.equal(h.layers.kitten.level,'desktop');
    assert.equal(h.layers.message.level,'desktop');
    drag(h,415,110);h.elapse(1400);
    assert.equal(h.read('perch.id'),'a');
    h.act('run');h.elapse(80);
    const chrome={id:'chrome',x:0,y:32,w:1600,h:912};
    if(first)s.windows.unshift(chrome);else s.windows.push(chrome);
    h.handlers.space(s);
    assert.equal(h.read('perch'),null);
    assert.equal(h.layers.kitten.level,'desktop');
    assert.equal(h.read('y'),928);
    assert.equal(h.layers.message,undefined);
    assert.equal(h.layers.effects,undefined);
    h.act('perch');assert.equal(h.read('perch'),null);
    drag(h,415,110);h.elapse(1700);assert.equal(h.read('perch'),null);
    h.act('game');h.elapse(1600);assert.equal(h.read('game'),null);
    assert.equal(h.layers.kitten.level,'desktop');
    s.windows=s.windows.filter(w=>w!==chrome);h.handlers.space(s);
    drag(h,415,110);h.elapse(1500);
    assert.equal(h.read('perch.id'),'a');
  }
});
test('occlusion ends peeking, preserves sleep and still permits unblocked windows',()=>{
  const h=harness();
  h.act('game');h.elapse(1100);
  const cover={id:'other',x:0,y:32,w:1600,h:968};
  h.layout.windows.push(cover);h.handlers.space(h.layout);
  assert.equal(h.read('state'),'between');
  assert.equal(h.layers.kitten.w,0);
  h.elapse(1000);
  assert.equal(h.read('game'),null);
  h.layout.windows.pop();h.handlers.space(h.layout);
  drag(h,415,95);h.elapse(1450);h.act('nap');h.elapse(4000);
  h.layout.windows.push({...cover,w:680,h:610});h.handlers.space(h.layout);
  assert.equal(h.read('perch'),null);assert.equal(h.read('state'),'sleep');
  h.act('perch');assert.equal(h.read('perch.id'),'b');
  h.act('game');
  assert.notEqual(h.read('game?.site.id'),'a');
});
test('drag keeps native capture, releases its ghost, and top bar resets the layer',()=>{
  const h=harness(barScreen());
  h.event('down',800,500);h.event('move',840,625);
  assert.equal(h.layers.kitten.level,'desktop');
  assert.equal(h.layers.held.level,'top');
  assert.equal(h.layers.held.hit,false);
  assert.match(h.layers.kitten.draw[0],/13 cat2.png$/);
  h.event('up',840,625);
  assert.equal(h.layers.held,undefined);
  h.act('top');assert.equal(h.layers.kitten.level,'top');
  drag(h,540,420);assert.equal(h.layers.kitten.level,'desktop');
  h.event('down');h.event('move',500,55);
  h.handlers.space({...h.layout,full:true});
  assert.equal(h.layers.held,undefined);
  assert.equal(h.layers.kitten.w,0);
});
test('music notes move, and effects are transient, click-through, beneath windows',()=>{
  const h=harness(screen(),{size:72});
  h.handlers.media({playing:true});
  const first=h.layers.effects;
  assert(first && first.hit===false && first.level==='desktop');
  assert(first.draw.some(v=>v.startsWith('circle ')));
  h.elapse(200);assert.notDeepEqual(first.draw,h.layers.effects.draw);
  h.handlers.media({playing:false});assert.equal(h.layers.effects,undefined);
  h.click();assert(h.layers.effects.draw.some(v=>v.includes('EB52')));
  h.elapse(2300);
  h.act('nap');h.elapse(4200);assert(h.layers.effects.draw.some(v=>v.startsWith('text ')));
  h.set({effects:0});assert.equal(h.layers.effects,undefined);
  h.set({effects:1});h.handlers.space({...h.layout,saver:true});assert.equal(h.layers.effects,undefined);
});
const aiSettings=()=>({ai:'1',model:'fixture',endpoint:'http://127.0.0.1:12345/v1/'});
function connected(fetch,settings=aiSettings()) {
  const h=harness(screen(),settings,fetch);
  h.handlers.show();h.act('page','聊天');h.act('chat_once');h.act('chat_connect','session-fixture');
  return h;
}
const answer=content=>({ok:true,json:async()=>({choices:[{message:{content}}]})});
test('AI is opt-in, rejects insecure endpoints and never submits background events',async()=>{
  let sent=0;
  for(const settings of [
    {...aiSettings(),ai:'0'}, {...aiSettings(),model:''},
    {...aiSettings(),style:'custom'}, ...['http://example.org/v1','http://localhost.evil/v1',
      'https://user:pass@host/api','https://example.org?token=abc','http://127.0.0.1:8080@host/v1']
      .map(endpoint=>({...aiSettings(),endpoint}))
  ]){
    const h=connected(()=>sent++,settings);
    await h.act('chat_send','hi');
    assert(!h.panel().some(p=>p.tag==='input'));
  }
  const h=connected(()=>sent++);
  h.elapse(180000);h.handlers.media({playing:true});h.act('pet');h.act('listen');
  assert.equal(sent,0);
});
test('AI sends only short chat history and selected voice, with no persistent key or chat logs',async()=>{
  const requests=[];
  const h=connected(async(url,req)=>{
    requests.push({url,token:req.headers.Authorization,...JSON.parse(req.body)});
    return answer('[heart] 摸摸头;rect 0 0 4 4 0 fg');
  });
  h.act('chat_style','活泼');
  for(let i=0;i<6;i++)await h.act('chat_send','消息'+i);
  assert.equal(requests.length,6);
  const r=requests.at(-1);
  assert.equal(r.url,'http://127.0.0.1:12345/v1/chat/completions');
  assert.equal(r.token,'Bearer session-fixture');
  assert.equal(r.messages.length,10);assert.match(r.messages[0].content,/活泼/);
  assert.equal(r.messages[1].content,'消息1');
  assert.equal(r.messages.at(-1).content,'消息5');
  assert.equal(h.read('action'),'tail');
  assert(!h.layers.message.draw.at(-1).includes(';'));
  assert(!JSON.stringify(h.panel()).includes('session-fixture'));
  assert.equal(h.storage.size,0);
  h.set({style:'custom',persona:'喜欢说双关语'});
  await h.act('chat_send','新风格');assert.equal(requests.at(-1).messages.length,2);
  assert.match(requests.at(-1).messages[0].content,/双关语/);
  h.act('chat_clear');assert.equal(h.read('chat.history.length'),0);
  h.act('chat_end');assert.equal(h.read('chat.session'),null);
});
test('late replies cannot survive clear, style changes, service changes or AI being disabled',async()=>{
  for(const op of ['clear','style','endpoint','disabled']){
    let release,n=0;
    const h=connected(()=>{n++;return new Promise(resolve=>release=resolve)});
    const done=h.act('chat_send','hello');
    await h.act('chat_send','duplicate');assert.equal(n,1);
    if(op==='clear')h.act('chat_clear');
    if(op==='style')h.act('chat_style','傲娇');
    if(op==='endpoint')h.set({endpoint:'https://example.org/v1/chat/completions'});
    if(op==='disabled')h.act('chat_toggle','0');
    release(answer('[jump] stale response'));await done;
    assert.equal(h.read('chat.history.length'),0);
    assert(!JSON.stringify(h.panel()).includes('stale response'));
    if(op==='endpoint'||op==='disabled')assert.equal(h.read('chat.session'),null);
  }
});
test('chat handles authentication, timeout and malformed responses without exposing provider data',async()=>{
  for (const response of [{ok:false,status:401},{ok:false,status:429},null,answer(''),answer({})]){
    const h=connected(async()=>{if(!response)throw Error('session-fixture');return response});
    await h.act('chat_send','hi');
    assert(h.read('chat.error'));assert(!h.read('chat.pending'));
    assert(!JSON.stringify(h.panel()).includes('session-fixture'));
    if(response?.status===401)assert.equal(h.read('chat.session'),null);
  }
});

function automatic(fetch,patch={}) {
  const h=connected(fetch,{...aiSettings(),...patch,roam:'0',nap:'0',seek:'0',top:'0',effects:'0'});
  h.act('chat_auto','1');h.act('chat_interval','5 分钟');
  h.handlers.media({playing:true,title:'private song'});
  h.handlers.hide();
  return h;
}
const flushed=()=>new Promise(resolve=>setImmediate(resolve));
test('proactive mode waits, notices playback, limits requests and can stay silent',async()=>{
  const calls=[];
  const h=automatic(async(url,req)=>{calls.push(JSON.parse(req.body));return answer(calls.length===1?'[heart] 一起听！':'[skip]')});
  h.elapse(59990);assert.equal(calls.length,0);
  h.elapse(1000);await flushed();assert.equal(calls.length,1);
  const wire=JSON.stringify(calls[0]);
  assert.match(wire,/戴着耳机听歌/);assert(!wire.includes('private song'));
  assert.equal(h.read('chat.history[0].user'),null);
  assert(h.layers.message.draw.at(-1).includes('一起听'));
  h.elapse(298000);assert.equal(calls.length,1);
  h.elapse(3000);await flushed();assert.equal(calls.length,2);
  assert.equal(h.read('chat.history.length'),1);
  h.handlers.show();h.act('chat_auto','0');h.handlers.hide();h.elapse(400000);
  assert.equal(calls.length,2);
});
test('proactive requests pause during occlusion, sleep, fullscreen, quiet, idle, games and open panels',async()=>{
  for(const mode of ['covered','nap','quiet','game','idle','saver','full','talk','panel']){
    let calls=0;
    const h=automatic(async()=>{calls++;return answer('[skip]')});
    h.elapse(58000);
    if(mode==='covered')h.handlers.space({...h.layout,windows:[{x:0,y:32,w:1600,h:968,id:'max'}]});
    else if(mode==='panel')h.handlers.show();
    else if(mode==='talk')h.set({talk:'0'});
    else if(['idle','saver','full'].includes(mode))h.handlers.space({...h.layout,[mode]:true});
    else h.act(mode);
    h.elapse(4000);await flushed();
    assert.equal(calls,0,mode);
  }
});
test('disabling proactive mode discards in-flight results and a manual chat postpones it',async()=>{
  let release,calls=0;
  const h=automatic(async()=>{calls++;if(calls===1)return answer('在呢');return new Promise(resolve=>release=resolve)});
  h.elapse(30000);h.handlers.show();await h.act('chat_send','在吗');h.handlers.hide();
  h.elapse(299000);assert.equal(calls,1);
  h.elapse(3000);assert.equal(calls,2);h.set({proactive:'0'});
  release(answer('取消的搭话'));await flushed();
  assert.equal(h.read('chat.history.length'),1);
  assert.equal(h.read('chat.autoBusy'),false);
  assert(!JSON.stringify(h.panel()).includes('取消的搭话'));
});
test('proactive errors suspend automatic requests and the explicit preview can retry',async()=>{
  let calls=0;
  const h=automatic(async()=>{if(++calls===1)throw Error('offline');return answer('[wave] hi')});
  h.elapse(61000);await flushed();
  assert(h.read('chat.error'));h.elapse(650000);assert.equal(calls,1);
  h.handlers.show();await h.act('chat_now');
  assert.equal(calls,2);assert.equal(h.read('chat.history[0].reply'),'hi');
});

const ciphertext='A'.repeat(256);
const persisted=()=>new Map([['aiConnection',{v:1,kind:'dpapi',site:'http://127.0.0.1:12345/v1/chat/completions',blob:ciphertext}]]);
function boot(storage,run,fetch,extra={},start) {
  const opts={...aiSettings(),proactive:'1',interval:'5',roam:0,seek:0,top:0,nap:0,effects:0,...extra};
  const h=harness(screen(),opts,fetch,storage,run,start);
  h.handlers.media({playing:true});
  return h;
}
function openChat(h){h.handlers.show();h.act('page','聊天')}
test('remembered DPAPI connection starts proactively without showing the panel; cooldown survives restart',async()=>{
  const db=new Map(),commands=[],calls=[];
  const run=async cmd=>{
    commands.push(cmd);
    return 'warning\r\nYT1:'+(cmd.includes('-Mode Prompt')?'DPAPI:'+ciphertext:cmd.includes('-Mode Verify')?'OK':'KEY:fixture-secret')+'\r\n';
  };
  const fetch=async(url,req)=>{calls.push([url,req.headers.Authorization]);return answer('来啦')};
  const h=boot(db,run,fetch);
  openChat(h);
  await h.act('chat_secure');
  assert.equal(db.get('aiConnection').blob,ciphertext);
  assert(!JSON.stringify([...db]).includes('fixture-secret'));
  assert.equal(commands.length,2);
  assert.match(commands[1],/-Mode Verify/);
  const again=boot(db,run,fetch);
  assert.equal(again.read('chat.session.kind'),'dpapi');
  assert.equal(again.read('panelOpen'),false);
  assert.equal(commands.length,2,'no decryption on boot');
  again.elapse(59900);assert.equal(calls.length,0);
  again.elapse(1500);await flushed();
  assert.deepEqual(calls,[['http://127.0.0.1:12345/v1/chat/completions','Bearer fixture-secret']]);
  assert.equal(commands.length,3);
  assert(!commands.join('').includes('fixture-secret'));
  assert(!JSON.stringify([...db]).includes('fixture-secret'));
  assert(!JSON.stringify(again.panel()).includes('fixture-secret'));
  again.elapse(3000);
  const next=boot(db,run,fetch,{},again.read('Date.now()')+1000);
  next.elapse(61000);await flushed();
  assert.equal(calls.length,1,'startup must not reset short-term rate limit');
  next.elapse(241000);await flushed();
  assert.equal(calls.length,2,'the next request resumes after cooldown');
});
test('keyless login resumes on its own; end, resume and forget have distinct effects',async()=>{
  const db=new Map();let n=0;
  const fetch=async(url,req)=>{n++;assert(!req.headers.Authorization);return answer('hi')};
  const h=boot(db,undefined,fetch);
  openChat(h);h.act('chat_anonymous');
  assert.equal(db.get('aiConnection').kind,'anonymous');
  const again=boot(db,undefined,fetch);
  again.elapse(61000);await flushed();assert.equal(n,1);
  openChat(again);again.act('chat_end');
  const paused=boot(db,undefined,fetch);
  assert.equal(paused.read('chat.session'),null);
  paused.elapse(330000);await flushed();assert.equal(n,1);
  openChat(paused);paused.act('chat_resume');assert(paused.read('chat.session'));
  paused.act('chat_end');paused.act('chat_forget');assert.equal(db.size,0);
  assert.equal(boot(db,undefined,fetch).read('chat.session'),null);
});
test('disabled AI, different provider and malformed records never unlock a key or send anything',async()=>{
  let calls=0;
  const db=persisted();
  const action=()=>{calls++};
  for(const opts of [{ai:0},{model:''},{endpoint:'https://example.org/v1/'},{endpoint:'http://localhost:12345/v1'}]){
    const h=boot(db,action,action,opts);
    h.elapse(64000);
    assert.equal(h.read('chat.session'),null);
  }
  db.get('aiConnection').blob='not-valid-data';
  const invalid=boot(db,action,action);
  invalid.elapse(65000);
  assert.equal(invalid.read('chat.session'),null);
  assert.equal(calls,0);
});
test('bad DPAPI credentials pause reconnection, never fall back to an unauthenticated request',async()=>{
  for(const result of ['YT1:UNLOCK','YT1:KEY:abc\ninjected','YT1:KEY:first\nYT1:KEY:second','YT1:SYSTEM','']){
    const db=persisted();let n=0;
    const h=boot(db,async()=>result,()=>n++);
    h.elapse(61000);await flushed();
    assert.equal(n,0);assert.equal(db.get('aiConnection').paused,true);
    assert.match(h.read('chat.error'),/自动连接已暂停/);
    assert.equal(boot(db,()=>n++,()=>n++).read('chat.session'),null);
  }
});
test('a stale or cancelled key dialog cannot overwrite the previous connection',async()=>{
  let finish;
  const db=persisted(),h=boot(db,()=>new Promise(resolve=>finish=resolve));
  openChat(h);
  const one=h.act('chat_secure');finish('YT1:CANCEL');await one;
  assert.equal(h.read('chat.session.kind'),'dpapi');
  const two=h.act('chat_secure');h.set({endpoint:'https://example.org/v1'});
  finish('YT1:DPAPI:'+'B'.repeat(256));await two;
  assert.equal(db.get('aiConnection').blob,ciphertext);
  assert.equal(h.read('chat.session'),null);
});
test('no stale request after switching endpoints or disabling automatic chat during unlock',async()=>{
  for(const patch of [{endpoint:'https://example.org/new'},{ai:'0'},{proactive:'0'},{talk:'0'}]){
    let finish,calls=0;
    const h=boot(persisted(),()=>new Promise(resolve=>finish=resolve),()=>calls++);
    h.elapse(61000);
    h.set(patch);finish('YT1:KEY:fixture-secret');await flushed();
    assert.equal(calls,0);
  }
});
test('authorization failure persists a paused connection and temporary access stays memory-only',async()=>{
  const db=persisted();
  const h=boot(db,async()=>'YT1:KEY:fixture-secret',async()=>({status:401,ok:false}));
  openChat(h);await h.act('chat_send','hello');
  assert.equal(db.get('aiConnection').paused,true);
  h.act('chat_once');h.act('chat_connect','another-fixture');
  assert.equal(h.read('chat.session.token'),'another-fixture');
  assert(!JSON.stringify([...db]).includes('another-fixture'));
  assert.equal(boot(db).read('chat.session'),null);
});

function bedside(run,fetch,patch={}) {
  const h=harness(screen(),{...aiSettings(),size:72,top:0,roam:0,nap:0,seek:0,...patch},fetch,new Map(),run);
  openChat(h);h.act('chat_anonymous');h.handlers.hide();
  return h;
}
function tapBubble(h,zone='reply') {
  const b=h.read('bubble.box');
  const offsets={prev:101,next:50,close:23,reply:b.width/2};
  const x=b.x+b.ax+b.width-offsets[zone], y=b.y+b.ay+(zone==='reply'?b.height-26:18);
  const fire=type=>h.handlers.layer({type,name:'message',x,y,button:0});
  fire('down');return fire('up');
}
test('offline double click goes straight to Chat, without enabling AI or sending anything',()=>{
  const h=harness();
  h.click();assert.deepEqual(h.opened,[]);
  h.elapse(110);h.click();
  assert.deepEqual(h.opened,[':plugin:youtuan']);
  assert(h.panel().some(v=>v.act==='chat_toggle'&&!v.check));
  assert.equal(h.read('editor'),null);
});
test('single click opens the editor and a second click cannot duplicate it',async()=>{
  const calls=[],cmds=[];
  let finish;
  const h=bedside(cmd=>{cmds.push(cmd);return new Promise(r=>finish=r)},async(url,req)=>{
    calls.push(JSON.parse(req.body));return answer('[heart] 我想吃鱼！');
  },{roam:1,top:1,seek:1,nap:1});
  h.click();assert.equal(cmds.length,1);h.elapse(150);h.click();
  assert(h.read('editor && editor===bubble'));
  const x=h.read('x'),y=h.read('y');
  assert.equal(h.layers.message.level,'desktop');assert.equal(h.layers.message.hit,true);
  assert.equal(cmds.length,1);
  assert.match(cmds[0],/dialog\.ps1" (?:\d+ ){6}zh -SessionId \d+$/);
  await tapBubble(h);h.elapse(39000);
  assert.equal(cmds.length,1);assert.equal(calls.length,0);assert.equal(h.read('x'),x);assert.equal(h.read('y'),y);
  finish(JSON.stringify({action:'send',text:'我也想吃鱼 ; | 你好'}));await flushed();
  assert.equal(calls.length,1);assert.equal(calls[0].messages.at(-1).content,'我也想吃鱼 ; | 你好');
  assert.equal(h.read('bubble.text'),'我想吃鱼！');
  const done=tapBubble(h);
  assert.equal(cmds.length,2);assert(!cmds[1].includes('吃鱼'));
  finish('{"action":"send","text":"吃什么鱼"}');await done;
  assert.equal(calls[1].messages.at(-2).content,'我想吃鱼！');
  assert.equal(calls[1].messages.at(-1).content,'吃什么鱼');
  assert.deepEqual(h.opened,[]);assert(!JSON.stringify([...h.storage]).includes('吃鱼'));
  tapBubble(h,'close');assert.equal(h.layers.message,undefined);
});
test('proactive speech does not steal focus and its reply uses the original context',async()=>{
  let opened=0;const payloads=[];
  const h=bedside(async()=>{opened++;return '{"action":"send","text":"当然啦"}'},async(url,req)=>{
    payloads.push(JSON.parse(req.body));return answer(payloads.length===1?'一起去看鱼？':'好呀！');
  },{proactive:'1'});
  h.handlers.media({playing:true});h.elapse(61200);await flushed();
  assert.equal(opened,0);assert.equal(h.read('bubble.text'),'一起去看鱼？');
  h.handlers.layer({name:'message',type:'enter'});h.elapse(18000);
  await tapBubble(h);
  assert.equal(opened,1);assert.equal(payloads[1].messages.at(-2).content,'一起去看鱼？');
  assert.equal(h.read('bubble.text'),'好呀！');
});
test('whole long answer can be paged with arrows and wheel and cannot inject canvas commands',async()=>{
  const text='你说;|听歌🎶'.repeat(22);
  const h=bedside(async()=>'{"action":"cancel"}',async()=>answer(text));
  openChat(h);await h.act('chat_send','hi');
  const p=h.read('bubble.box');
  assert(p.pages>=3);
  assert.equal(p.lines.join(''),text.replaceAll(';','；').replaceAll('|','｜'));
  for(let i=1;i<p.pages;i++){
    await tapBubble(h,'next');
    assert.equal(h.read('bubble.index'),i);
    assert(h.layers.message.draw.every(v=>!v.includes(';')&&!v.includes('|')));
    assert(h.layers.message.draw.some(v=>v.endsWith(p.lines[i*p.rows])));
  }
  await tapBubble(h,'prev');assert.equal(h.read('bubble.index'),p.pages-2);
  h.handlers.layer({name:'message',type:'wheel',delta:-1});assert.equal(h.read('bubble.index'),p.pages-1);
  h.elapse(15500);assert.equal(h.layers.message,undefined);
});
test('dismiss, configuration change, drag, fullscreen and occlusion void active native input',async()=>{
  for(const interrupt of ['close','server','drag','full','covered','talk']){
    let finish,sent=0,closed=0;
    const h=bedside(cmd=>{
      if(cmd.endsWith(' -Close')){closed++;return Promise.resolve('')}
      return new Promise(r=>finish=r);
    },async()=>{sent++;return answer('oops')});
    const done=h.act('speak');
    if(interrupt==='server')h.set({endpoint:'https://example.org/v1'});
    if(interrupt==='close')tapBubble(h,'close');
    if(interrupt==='drag')drag(h,200,400);
    if(interrupt==='full')h.handlers.space({...h.layout,full:true});
    if(interrupt==='covered')h.handlers.space({...h.layout,windows:[{x:0,y:32,w:1600,h:968}]});
    if(interrupt==='talk')h.set({talk:'0'});
    finish('{"action":"send","text":"stale"}');await done;
    assert.equal(closed,1,interrupt);assert.equal(sent,0,interrupt);
    assert.equal(h.read('editor'),null);
  }
});
test('native cancel and invalid input send nothing, unavailable script falls back to host input',async()=>{
  for(const result of ['{"action":"cancel"}','{"action":"send","text":" "}',JSON.stringify({action:'send',text:'a'.repeat(241)}),'invalid']){
    let calls=0;
    const h=bedside(async()=>result,()=>calls++);
    await h.act('speak');assert.equal(calls,0);
    assert.equal(h.opened.length,result==='invalid'?1:0);
  }
});
test('dismissed pending bubble stays closed on completion and failed requests give visible feedback',async()=>{
  let finish;
  const h=bedside(async()=>'{"action":"send","text":"test"}',()=>new Promise(r=>finish=r));
  const done=h.act('speak');await flushed();
  assert(h.read('bubble.wait'));const dots=h.layers.message.draw;
  h.elapse(360);assert.notDeepEqual(dots,h.layers.message.draw);
  tapBubble(h,'close');finish(answer('late'));await done;
  assert.equal(h.layers.message,undefined);assert.equal(h.read('chat.history.length'),1);
  const again=h.act('speak');await flushed();
  finish({ok:false,status:401});await again;
  assert.match(h.read('bubble.text'),/认证失败/);assert.equal(h.read('chat.session'),null);
});
test('comic follows exposed window, flips at edges and stays within the available desktop',()=>{
  const h=bedside(async()=>'{"action":"cancel"}');
  h.read('sit(screen.windows[0],400);relax();showComic("陪你发呆");tick()');
  const x=h.layers.message.x;
  h.layout.windows[0].x+=40;h.handlers.space(h.layout);
  assert.equal(h.layers.message.x,x+40);
  for (const px of [50,1550,810]){
    h.read('sit(null,'+px+');relax();showComic("晚安".repeat(86));tick()');
    assert(h.read('bubble && fits(bubble.box) && !occupied(bubble.box)'));
    assert.equal(h.layers.message.level,'desktop');
    if(px!==810)assert.equal(h.read('bubble.box.side'),px<100?'right':'left');
  }
});

test('drag, lost capture, sleep and hide-and-seek never open the keyboard',()=>{
  const h=bedside(async()=>{throw Error('unexpected editor')},async()=>answer('oops'));
  h.event('down',120,180);h.event('up',260,225);
  assert.equal(h.read('editor'),null);
  drag(h,560,500);h.elapse(2000);
  h.act('nap');h.elapse(3800);h.click();
  assert.equal(h.read('state'),'wake');
  h.act('game');h.elapse(800);h.click();
  assert.equal(h.read('state'),'hide');assert.equal(h.read('editor'),null);
});
test('lively pet watches a moving pointer, approaches without covering it, pounces, and takes a break',()=>{
  const h=harness(screen(),{size:72,energy:1.6,top:0,seek:0});
  h.act('home');
  const start=h.read('x'),y=h.read('y');
  const near=offset=>h.handlers.layer({name:'kitten',type:'near',x:start+offset,y:y-43});
  near(96);assert.equal(h.read('chase'),null);
  h.elapse(80);near(138);
  assert.equal(h.read('chase.phase'),'watch');
  assert.equal(h.read('chase.pointer'),true);assert.equal(h.layers.butterfly,undefined);
  h.elapse(250);assert.equal(h.read('chase.phase'),'dash');
  h.elapse(630);assert.equal(h.read('chase.phase'),'pounce');
  assert(h.read('x')>start+60 && h.read('x')<start+90);
  h.elapse(1400);assert.equal(h.read('chase'),null);assert(h.read('heartsUntil>now'));
  near(190);near(240);assert.equal(h.read('chase'),null);
});
test('butterfly flaps on a desktop layer, can be interrupted and never crosses a new window',()=>{
  for(const why of ['cover','quiet','drag','nap','effects','full','chat','music']){
    const h=bedside(()=>new Promise(()=>{}),async()=>answer('ok'),{energy:1.6});
    h.act('butterfly');const b=h.layers.butterfly;
    assert(b);assert.equal(b.hit,false);assert.equal(b.level,'desktop');
    h.elapse(240);assert.notDeepEqual(h.layers.butterfly.draw,b.draw);
    h.elapse(390);assert.equal(h.read('chase.phase'),'dash');
    if(why==='cover')h.handlers.space({...h.layout,windows:[{x:0,y:32,w:1600,h:968}]});
    if(why==='full')h.handlers.space({...h.layout,full:true});
    if(why==='quiet'||why==='nap')h.act(why);
    if(why==='drag')drag(h,150,500);
    if(why==='effects')h.set({effects:'0'});
    if(why==='chat')h.click();
    if(why==='music')h.handlers.media({playing:true});
    assert.equal(h.layers.butterfly,undefined,why);assert.equal(h.read('chase'),null,why);
  }
});
test('lively behavior changes run speed, spontaneous play and dancing, with one clock',()=>{
  const opts={size:72,top:0,nap:0,seek:0};
  const base=harness(screen(),{...opts,energy:1}),h=harness(screen(),{...opts,energy:1.6});
  for(const p of [base,h])p.read('run(x+150);tick()');
  assert(h.read('end-began')<base.read('end-began')*.8);
  let hunts=0,grooves=0;
  for(let n=0;n<400;n++){
    h.elapse(100);
    if(h.layers.butterfly)hunts++;
  }
  assert(hunts>8);
  h.handlers.media({playing:true});h.elapse(1900);
  for(let n=0;n<220;n++){
    h.elapse(100);if(h.read('action')==='groove')grooves++;
  }
  assert(grooves>10);assert.equal(h.layers.butterfly,undefined);
  h.act('quiet');h.elapse(60000);
  assert.equal(h.read('state'),'rest');assert.equal(h.layers.butterfly,undefined);
});
test('playing music allows a butterfly chase and resumes headphones after landing',()=>{
  const h=harness(screen(),{size:72,energy:1.6,top:0,roam:0,seek:0});
  h.handlers.media({playing:true});h.act('butterfly');
  assert(h.layers.butterfly);assert.equal(h.read('chase.music'),true);
  h.elapse(670);assert.equal(h.read('chase.phase'),'dash');
  assert(h.layers.effects.draw.some(v=>v.startsWith('circle ')));
  h.elapse(5500);assert.equal(h.read('action'),'listen');
  assert.equal(h.layers.butterfly,undefined);
  h.set({roam:1});h.elapse(20000);
  assert(h.read('nextHunt>now'));
});
test('switching energy to lively gives immediate feedback without waking a sleeping cat',()=>{
  const h=harness();h.set({energy:1.6});assert.equal(h.read('action'),'jump');
  h.act('nap');h.elapse(3000);h.set({energy:1});h.set({energy:1.6});
  assert.equal(h.read('action'),'sleep');
});

test('sleep request really sleeps during playback until the user wakes the pet',async()=>{
  let request;
  const h=bedside(async()=>'{"action":"send","text":"去睡觉"}',async(url,r)=>{
    request=JSON.parse(r.body);return answer('[wave] 晚安啦！');
  });
  h.handlers.media({playing:true});h.click();await flushed();
  assert.match(request.messages[0].content,/\[sleep\]/);
  assert.equal(h.read('state'),'doze');assert.equal(h.read('napKind'),'manual');
  h.elapse(93000);assert.equal(h.read('state'),'sleep');
  h.click();assert.equal(h.read('state'),'wake');h.elapse(3200);assert.equal(h.read('state'),'listen');
});
test('a model can interpret indirect requests, and exact games work even without a model tag',async()=>{
  for(const [msg,response,check] of [
    ['找个只有半张脸露在外面的地方让我找你','[seek] 猜猜我在哪儿','game.manual && state==="show"'],
    ['釉团，去捉迷藏吧！','好呀','game.round===1'],
    ['请你趴在窗口上看风景','[perch] 收到','!!perch'],
    ['你要不要运动一下','[run] 冲呀','state==="run"'],
    ['去抓蝴蝶','[butterfly] 来啦','!!chase'],
    ['去和Dock栏图标玩耍','好呀','!!dockTrip'],
    ['来段音乐','[listen] 好哦','action==="listen"']
  ]){
    const h=connected(async()=>answer(response));await h.act('chat_send',msg);
    assert(h.read(check),msg);assert(!h.read('chat.history.at(-1).reply').startsWith('['));
    if(h.read('game')){h.elapse(850);h.click();assert.equal(h.read('game.score'),1);}
  }
});
test('negation, a user going to bed, untrusted tags and disabled action control never start a game or nap',async()=>{
  for(const [m,r] of [['不要睡觉','[sleep] 好'],['我要睡觉了','[sleep] 晚安'],['别躲起来','[seek] 好'],
    ['你好','[sleep][seek] 试试'],['你好','[constructor] no'],['你好','[open] calc.exe'],['你好','[sleep;open] no']]){
    const h=connected(async()=>answer(r));await h.act('chat_send',m);
    assert(!h.read('game || sleepy()'));assert.deepEqual(h.opened,[]);
  }
  const h=connected(async()=>answer('[seek] 好'));h.act('chat_actions','0');
  await h.act('chat_send','去捉迷藏');assert.equal(h.read('game'),null);
});
test('a late model decision cannot undo a drag, menu action, dismissal or full screen',async()=>{
  for(const mode of ['drag','nap','close','full','off']){
    let resolve;const h=connected(()=>new Promise(r=>resolve=r));
    const done=h.act('chat_send','去捉迷藏');
    if(mode==='drag'){drag(h,400,420);h.elapse(2000)}
    if(mode==='nap')h.act('nap');
    if(mode==='close')tapBubble(h,'close');
    if(mode==='full'){h.handlers.space({...h.layout,full:true});h.handlers.space(h.layout)}
    if(mode==='off')h.act('chat_actions','0');
    resolve(answer('[seek] 来捉我！'));await done;
    assert.equal(h.read('game'),null,mode);
    if(mode==='nap')assert(h.read('sleepy()'));
  }
});
test('autonomy without proactive speech sends no chat history, never opens input, and naps are short',async()=>{
  const requests=[];
  const h=bedside(async()=>{throw Error('unexpected input')},async(url,req)=>{
    requests.push(JSON.parse(req.body));return answer(requests.length===1?'收到':'[sleep] 不应出现的台词');
  },{nap:1,talk:0,interval:'5'});
  openChat(h);await h.act('chat_send','private conversation');h.act('chat_autonomy','1');
  h.handlers.hide();h.elapse(299000);assert.equal(requests.length,1);
  h.elapse(2500);await flushed();assert.equal(requests.length,2);
  assert.equal(requests[1].messages.length,2);assert(!JSON.stringify(requests[1]).includes('private conversation'));
  assert.equal(h.read('napKind'),'ai');assert.equal(h.read('chat.history.length'),1);
  assert.equal(h.layers.message,undefined);assert.deepEqual(h.opened,[]);
  h.elapse(3300);assert.equal(h.read('state'),'sleep');
  h.set({nap:0});h.elapse(3300);assert(!h.read('sleepy()'));
});
test('autonomy and greetings share a single scheduled request and a single cooldown',async()=>{
  let calls=0;
  const h=bedside(null,async()=>{calls++;return answer('[run] 一起跑跑吧')},{autonomy:'1',proactive:'1',interval:'5',roam:1});
  h.handlers.media({playing:true});h.elapse(61000);await flushed();
  assert.equal(calls,1);assert.equal(h.read('state'),'run');
  assert.equal(h.read('chat.history.at(-1).reply'),'一起跑跑吧');
  h.elapse(290000);await flushed();assert.equal(calls,1);
  h.elapse(12000);await flushed();assert.equal(calls,2);
});
test('independent decisions respect switches, interrupted requests, and fresh local availability',async()=>{
  for(const mode of ['off','disabled','cover','panel','quiet','full','skip','inactive']){
    let resolve,n=0;
    const h=bedside(null,()=>{n++;return new Promise(r=>resolve=r)},{autonomy:'1',seek:1});
    h.handlers.media({playing:true});h.elapse(61000);assert.equal(n,1);
    if(mode==='off')h.set({autonomy:'0'});
    if(mode==='disabled')h.set({seek:0});
    if(mode==='cover')h.handlers.space({...h.layout,windows:[{id:'w',x:0,y:0,w:1600,h:1000}]});
    if(mode==='panel')h.handlers.show();
    if(mode==='quiet')h.act('quiet');
    if(mode==='full')h.handlers.space({...h.layout,full:true});
    if(mode==='inactive')h.handlers.space({...h.layout,idle:true});
    resolve(answer(mode==='skip'?'[skip]':'[seek]'));await flushed();
    assert(!h.read('game || chat.autoBusy'),mode);assert.equal(h.read('chat.history.length'),0);
  }
});
test('Dock excursion runs in from either side, hops onto the rim and plays without hitting the Dock',()=>{
  for(const start of [259,800,1340]){
    const h=harness(screen(),{size:72,energy:1.6,top:0,seek:0});
    h.read('sit(null,'+start+');relax();tick()');h.act('dockplay');
    assert(h.read('dockTrip'));const seen=new Set();
    for(let i=0;i<380 && h.read('dockTrip');i++){
      const phase=h.read('dockTrip.phase');seen.add(phase);
      if(['tap','catch','peek'].includes(phase)){
        const b=h.layers.yarn,k=h.layers.kitten;
        assert(b);assert.equal(b.level,'desktop');assert.equal(b.hit,false);
        assert(b.y+b.h<=930);assert(k.y+k.h<=930);
      }
      h.elapse(35);
    }
    if(start!==800)assert(seen.has('hop'));
    for(const s of ['approach','tap','catch','peek'])assert(seen.has(s),s);
    assert.equal(h.layers.yarn,undefined);assert.equal(h.read('dockTrip'),null);
  }
});
test('Dock play follows a nearby pointer target and cancels on layout changes or disabled play',()=>{
  for(const mode of ['gone','moved','off','drag','full','covered']){
    const h=harness(screen(),{size:72,top:0,seek:0});
    h.read('sit(null,650);relax();tick()');
    h.event('near',714,951);h.act('dockplay');assert.equal(h.read('dockTrip.to'),714);
    h.elapse(1050);assert(h.layers.yarn);
    if(mode==='gone')h.handlers.space({...h.layout,dock:null});
    if(mode==='moved')h.handlers.space({...h.layout,dock:{...h.layout.dock,y:900}});
    if(mode==='off')h.set({dockplay:0});
    if(mode==='full')h.handlers.space({...h.layout,full:true});
    if(mode==='covered')h.handlers.space({...h.layout,windows:[{x:40,y:30,w:1500,h:970}]});
    if(mode==='drag')drag(h,420,650);
    assert.equal(h.read('dockTrip'),null,mode);assert(!h.layers.yarn);
  }
});
test('a click can start chatting immediately while an automatic decision is in flight',async()=>{
  let resolve,opened=0;
  const h=bedside(async()=>{opened++;return '{"action":"cancel"}'},()=>new Promise(r=>resolve=r),
    {autonomy:1,seek:1});
  h.handlers.media({playing:true});h.elapse(61000);assert(h.read('chat.autoBusy'));
  h.click();await flushed();assert.equal(opened,1);
  resolve(answer('[seek]'));await flushed();assert(!h.read('game || chat.autoBusy'));
});
test('manual commands switch activities, unavailable windows return a real explanation',async()=>{
  const h=connected(async()=>answer('好呀'));
  await h.act('chat_send','去睡觉');h.elapse(4000);assert(h.read('sleepy()'));
  await h.act('chat_send','去捉迷藏');assert(h.read('game.manual'));
  await h.act('chat_send','去睡觉');assert(h.read('sleepy() && !game'));
  h.handlers.space({...h.layout,windows:[]});
  await h.act('chat_send','去捉迷藏');
  assert.equal(h.read('game'),null);assert.match(h.read('chat.history.at(-1).reply'),/窗沿/);
});
test('regular Dock visits do not require AI and can be disabled independently',()=>{
  for(const dockplay of [1,0]) {
    const h=harness(screen(),{size:72,roam:1,top:0,nap:0,seek:0,dockplay});
    h.read('nextDock=now;relax(2000);tick()');
    assert.equal(h.read('dockTrip'),null,'wait for the greeting to finish');
    h.elapse(2200);
    assert.equal(!!h.read('dockTrip'),!!dockplay);
    assert.equal(h.read('chat.next'),Infinity);
  }
});
test('pointer play respects cooldown, settings, windows, chat, battery and existing quiet mode',()=>{
  for(const why of ['roam','pointer','saver','idle','quiet','cover','normal','chat']){
    const h=bedside(()=>new Promise(()=>{}),async()=>answer('ok'),{roam:1,energy:1.6});
    h.act('home');
    if(why==='roam'||why==='pointer')h.set({[why]:0});
    if(why==='saver'||why==='idle')h.handlers.space({...h.layout,[why]:true});
    if(why==='quiet')h.act('quiet');
    if(why==='normal')h.set({energy:1});
    if(why==='chat')h.click();
    if(why==='cover')h.handlers.space({...h.layout,windows:[{x:1330,y:830,w:220,h:170}]});
    for(const dx of [95,135]) h.handlers.layer({name:'kitten',type:'near',x:h.read('x')+dx,y:h.read('y')-40});
    assert.equal(h.read('chase'),null,why);
  }
});

// 两块屏：主位 1600×1000，左边一块 1280×720。
const twin=(patch={})=>{
  const main=screen();
  return {...main,...patch.top,screens:[{...main,id:'aa',home:true,left:0,top:0},
    ...(patch.gone?[]:[{id:'bb',home:false,left:-1280,top:0,w:1280,h:720,scale:1,windows:[],...patch.side}])]};
};
const over=(h,type,frame,x,y,at)=>h.handlers.layer({name:'kitten',type,x,y,button:0,screen:frame,over:at||{screen:frame,x,y}});
test('dragging carries the pet to another screen, where it lives and is remembered',()=>{
  const h=harness(twin());
  assert.equal(h.layers.kitten.screen,'aa');
  over(h,'down','aa',800,500);over(h,'move','aa',700,500);
  over(h,'move','aa',-200,400,{screen:'bb',x:980,y:300});
  assert.equal(h.read('screen.id'),'bb');
  assert.equal(h.layers.kitten.screen,'bb');assert.equal(h.layers.held.screen,'bb');
  assert.equal(h.read('x'),980);
  // 换屏前就在路上的旧消息：以 over 为准
  over(h,'move','aa',-300,400,{screen:'bb',x:880,y:300});assert.equal(h.read('x'),880);
  over(h,'up','bb',880,300);h.elapse(1500);
  assert.equal(h.read('y'),717);assert.equal(h.layers.held,undefined);
  assert.equal(h.storage.get('screen'),'bb');
  for(let i=0;i<40;i++){h.elapse(1500);assert(h.read('x')>0 && h.read('x')<1280);assert.equal(h.layers.kitten.screen,'bb')}
  // 重新载入后还在那块屏
  assert.equal(harness(twin(),{},undefined,h.storage).layers.kitten.screen,'bb');
  // 拖回主位
  over(h,'down','bb',600,650);over(h,'move','bb',700,600);
  over(h,'move','bb',1500,600,{screen:'aa',x:220,y:600});over(h,'up','aa',220,600);
  assert.equal(h.layers.kitten.screen,'aa');assert.equal(h.storage.get('screen'),'');
});
test('unplugging returns the pet home, and plugging in again takes it back',()=>{
  const h=harness(twin(),{},undefined,new Map([['screen','bb']]));
  assert.equal(h.layers.kitten.screen,'bb');
  h.handlers.space(twin({gone:true}));h.elapse(300);
  assert.equal(h.layers.kitten.screen,'aa');assert.equal(h.storage.get('screen'),'bb');
  h.handlers.space(twin());h.elapse(300);
  assert.equal(h.layers.kitten.screen,'bb');assert(h.read('x')<1280);
});
test('only full screen on its own screen hides the pet, and it is not dragged onto a full one',()=>{
  const h=harness(twin(),{},undefined,new Map([['screen','bb']]));
  h.handlers.space(twin({top:{full:true}}));h.elapse(300);
  assert(h.layers.kitten.w>0);
  h.handlers.space(twin({side:{full:true}}));
  assert.equal(h.layers.kitten.w,0);
  const g=harness(twin({side:{full:true}}));
  over(g,'down','aa',800,500);over(g,'move','aa',700,500);
  over(g,'move','aa',-200,400,{screen:'bb',x:980,y:300});
  assert.equal(g.read('screen.id'),'aa');assert(g.read('x')>0 && g.read('x')<100);
  over(g,'up','aa',-200,400,{screen:'bb',x:980,y:300});g.elapse(1500);
  assert.equal(g.layers.kitten.screen,'aa');
});

function dual() {
  const items=[{kind:'app',id:33,x:750,y:939,w:50,h:50},{kind:'group',id:77,x:810,y:939,w:50,h:50}];
  const home={...screen(),id:'home',left:0,top:0,home:true,windows:[]};
  home.dock.items=items;
  const other={...screen(),id:'other',left:-1600,top:180,scale:1,windows:[]};
  other.dock.items=items.map(i=>({...i}));
  return {...home,screens:[home,other]};
}
const opts17={size:72,energy:1.6,top:0,nap:0,seek:0,talk:0};
test('panel responds to attached displays and offers an immediate return from a full screen',()=>{
  const h=harness(screen(),opts17);
  h.handlers.show();
  assert(h.panel().some(v=>v.act==='dockplay' && v.icon));
  assert(!h.panel().some(v=>v.act==='nextscreen'));
  const pair=dual();pair.screens[0].full=true;
  h.handlers.space(pair);
  assert(h.panel().some(v=>v.act==='nextscreen' && v.icon && v.right==='1 / 2'));
  h.act('nextscreen');
  assert.equal(h.layers.kitten.screen,'other');
  assert(h.panel().some(v=>v.act==='nextscreen' && v.right==='2 / 2'));
  assert.equal(h.read("requestedMove('跑到另一块屏幕')"),'cross');
  assert.equal(h.read("requestedMove('去灵动岛旁边')"),'island');
});
test('natural roaming reaches both screens without manual commands or timer overrides',()=>{
  const h=harness(dual(),opts17);
  const stops=['home'];
  for(let i=0;i<1800;i++){
    h.elapse(100);
    if(stops.at(-1)!==h.layers.kitten.screen)stops.push(h.layers.kitten.screen);
  }
  assert.deepEqual(stops.slice(0,3),['home','other','home']);
});
test('stacked displays use a landing animation and leave the previous Dock alone',()=>{
  const pair=dual(),other=pair.screens[1];
  other.left=0;other.top=-1000;
  const h=harness(pair,opts17);
  h.act('dockplay');h.act('nextscreen');assert.equal(h.read('state'),'fall');
  assert.equal(h.layers.kitten.screen,'other');h.elapse(3200);
  assert(!h.layers.paw);assert.deepEqual(h.pokes,[]);
});
function until(h,expr,limit=20000) {
  for(let i=0;i<limit && !h.read(expr);i+=40)h.elapse(40);
  assert(h.read(expr),expr+' in '+h.read('[screen.id,state,x,y,dockTrip?.phase].join("/")'));
}
test('automatic journeys run both directions across a negative origin, mixed DPI and two docks',()=>{
  const h=harness(dual(),opts17);
  h.read('nextCross=0;nextDock=nextHunt=Infinity;relax();tick()');
  until(h,"state==='cross' && !journey.arrived");
  assert.equal(h.read('journey.out'),1177/1.5);
  until(h,"screen.id==='other'");
  assert.equal(h.layers.kitten.screen,'other');
  assert.equal(h.read('y'),997);
  until(h,"!journey && state==='run'");
  assert.equal(h.read('action'),'run_left');
  h.read('nextCross=0;relax();tick()');
  until(h,"screen.id==='home'");
  assert.equal(h.layers.kitten.screen,'home');
  assert.equal(h.read('movement.base'),1177/1.5);
  assert.equal(h.storage.has('screen'),false);
});
test('switches, quiet, fullscreen, unplug during crossing and layout fallback',()=>{
  for(const mode of ['cross','roam','full','quiet','idle']) {
    const s=dual(), h=harness(s,{...opts17,...(['cross','roam'].includes(mode)?{[mode]:0}:{})});
    if(mode==='quiet')h.act('quiet');
    if(mode==='idle')s.screens[0].idle=true;
    if(mode==='full')s.screens[1].full=true;
    h.read('nextCross=0;relax();tick()');
    assert.equal(h.read('journey'),null);
  }
  const s=dual(),h=harness(s,opts17);
  h.act('nextscreen');until(h,"state==='cross'");
  h.handlers.space({...s,screens:s.screens.slice(0,1)});
  assert.equal(h.read('journey'),null);assert.equal(h.layers.kitten.screen,'home');
  h.handlers.space(s);h.act('nextscreen');until(h,"screen.id==='other'");
  assert.equal(h.storage.get('screen'),'other');
  h.handlers.space({...s,screens:s.screens.slice(0,1)});
  assert.equal(h.layers.kitten.screen,'home');assert.equal(h.layers.kitten.w,72);
});
test('over carries kitten and private chat to other display, remembers manual selection, ignores stale near events',async()=>{
  const s=dual(),cmds=[];
  const h=harness(s,{...opts17,talk:1,...aiSettings()},undefined,new Map(),async cmd=>{cmds.push(cmd);return '{"action":"cancel"}'});
  h.event('down');
  const send=(type,x)=>h.handlers.layer({name:'kitten',type,x:-700,y:50,button:0,screen:'home',over:{screen:'other',x,y:400}});
  send('move',601);
  assert.equal(h.layers.held.screen,'other');assert.equal(h.read('x'),601);
  send('up',610);h.elapse(1400);
  assert(!h.layers.held);assert.equal(h.read('x'),610);
  assert.equal(h.storage.get('screen'),'other');
  h.handlers.space({...s,screens:[{...s.screens[0],full:true},s.screens[1]]});
  assert.equal(h.layers.kitten.screen,'other');assert.equal(h.layers.kitten.w,72);
  h.handlers.layer({name:'kitten',type:'near',screen:'home',x:774,y:955});
  assert.equal(h.read('dockHint'),null);
  openChat(h);h.act('chat_anonymous');h.handlers.hide();h.act('speak');
  assert.equal(h.layers.message.screen,'other');
  assert.match(cmds[0],/-MonitorX -1600 -MonitorY 180$/);
  const again=harness(s,opts17,undefined,h.storage);
  assert.equal(again.layers.kitten.screen,'other');
});
test('real icon ids survive magnification, reorder and coincident apps on a second screen',()=>{
  const s=dual(), h=harness(s,opts17,undefined,new Map([['screen','other']]));
  h.event('near',771,945);h.act('dockplay');
  until(h,"dockTrip?.phase==='tap'");
  const icons=s.screens[1].dock.items;
  icons.reverse();icons[1].x+=12;icons[1].w+=6;
  h.handlers.space(s);h.elapse(330);
  assert.equal(h.layers.paw.screen,'other');assert.equal(h.layers.paw.hit,false);
  assert.equal(h.read('x'),790);
  for(let i=0;i<16;i++){h.elapse(30);h.handlers.space(s)}
  h.elapse(3600);
  assert.deepEqual(h.pokes.map(v=>v.id),[33,77]);
  assert(h.pokes.every(v=>v.screen==='other'));
  assert(h.pokes[0].x>0&&h.pokes[1].x<0);
  assert(!h.layers.paw && !h.layers.yarn);
});
test('no stale icon poke after removal, occlusion, disabling, idle, or new drag',()=>{
  for(const mode of ['remove','cover','disable','idle','drag','settings']) {
    const s=dual(),h=harness(s,{...opts17}),a=s.screens[0];
    if(mode==='settings')a.dock.items.forEach(i=>i.kind='settings');
    h.act('dockplay');
    if(mode!=='settings') until(h,"dockTrip?.phase==='tap'");
    if(mode==='remove')a.dock.items=[];
    if(mode==='cover')a.windows=[{x:0,y:0,w:a.w,h:990}];
    if(mode==='disable')h.set({poke:0});
    if(mode==='idle')a.idle=true;
    if(mode==='drag'){h.event('down');h.event('move',520,400)}
    h.handlers.space(s);h.elapse(4200);
    assert.deepEqual(h.pokes,[],mode);assert(!h.layers.paw);
  }
});
test('both side docks poke along the vertical axis, ignoring tray buttons',()=>{
  for(const pos of [1,2]){
    const s=dual(),a=s.screens[0],x=pos===1?0:1530;
    a.dock={pos,x,y:300,w:70,h:440,items:[{id:50,kind:'app',x:x+10,y:387,w:50,h:50}]};
    const h=harness(s,opts17);h.act('dockplay');h.elapse(3500);
    assert.equal(h.pokes.length,1);
    assert.equal(h.pokes[0].x,pos===1?-3:3);
    assert(h.pokes[0].y>6);
  }
});
test('top bar parts use display-local bounds, track the same app and yield to expanded buttons',()=>{
  const s=dual(),a=s.screens[0];
  const icon={kind:'app',id:77,x:1100,y:2,w:70,h:28};
  a.bar={x:300,y:0,w:1200,h:32,items:[{x:800,w:70}],parts:[icon,{...icon,kind:'clock',id:13,x:1330}]};
  const h=harness(s,opts17);
  h.read('lastPoked=77');h.act('top');h.elapse(2900);
  assert.equal(h.read('visit.part.id'),77);assert(h.layers.kitten.x+30<=icon.x || h.layers.kitten.x>=icon.x+70);
  const x=h.layers.kitten.x;
  a.bar.parts.push({...icon,id:55,x});h.handlers.space(s);
  assert.equal(h.read('visit'),null);
  assert(h.read("performMove('clock',false)"));assert.equal(h.read('visit.part.kind'),'clock');
  assert.equal(h.pokes.length,0);
});

test('pinning above a maximized window keeps speech and effects visible but drops stale perches',()=>{
  const s=screen(),settings={size:'72',seek:0,roam:0,top:0},h=harness(s,settings);
  h.handlers.show();h.act('page','偏好设置');
  assert.equal(h.panel().find(e=>e.act==='pref_pin').check,false);
  h.act('pref_pin','1');
  assert.equal(h.layers.message.level,'top');
  assert.equal(h.layers.kitten.level,'top');
  drag(h,415,110);h.elapse(1400);assert.equal(h.read('perch.id'),'a');
  s.windows.push({id:'chrome',x:0,y:32,w:1600,h:968});
  h.handlers.space(s);
  assert.equal(h.read('perch'),null);
  h.act('pet');
  assert.equal(h.layers.effects.level,'top');
  assert.equal(h.layers.effects.hit,false);
  assert.equal(h.layers.message.level,'top');
  assert.equal(h.layers.kitten.level,'top');
  h.act('game');h.elapse(1600);assert.equal(h.read('game'),null);
  h.handlers.space({...s,full:true});assert.equal(h.layers.kitten.w,0);
  h.handlers.space(s);assert.equal(h.layers.kitten.level,'top');
  assert.equal(harness(s,settings).layers.kitten.level,'top');
  h.act('pin');assert.equal(h.layers.kitten.level,'desktop');
  assert.equal(h.panel().find(e=>e.act==='pref_pin').check,false);
});
test('pin switch during a drag preserves the captured window until release in both directions',()=>{
  for(const pin of ['0','1']){
    const h=harness(screen(),{pin});
    h.event('down',800,500);h.event('move',840,625);h.act('pin');
    assert.equal(h.layers.kitten.level,pin==='1'?'top':'desktop');
    assert.equal(!!h.layers.held,pin==='0');
    h.event('up',840,625);
    assert.equal(h.layers.kitten.level,pin==='1'?'desktop':'top');
    assert.equal(h.layers.held,undefined);
  }
});
test('pinned comic follows the layer switch and closes when unpinned under an app',()=>{
  const s=screen();s.windows=[{id:'max',x:0,y:32,w:1600,h:968}];
  const h=harness(s,{pin:'1'});
  h.read("showComic('test');tick()");
  assert.equal(h.layers.message.level,'top');
  assert.equal(h.layers.message.hit,true);
  h.act('pin');
  assert.equal(h.layers.message,undefined);
});
test('resume verifies locally and failed replacement keeps the previous encrypted record',async()=>{
  const db=persisted(),old=db.get('aiConnection');old.paused=true;
  let outcome='YT1:UNLOCK',fetches=0;
  const h=boot(db,async cmd=>cmd.includes('-Mode Prompt')?'YT1:DPAPI:'+'B'.repeat(256):outcome,()=>fetches++);
  openChat(h);
  await h.act('chat_resume');
  assert.equal(h.read('chat.session'),null);
  assert.match(h.read('chat.error'),/Windows 无法解密/);
  await h.act('chat_secure');
  assert.equal(db.get('aiConnection'),old);
  outcome='warning\r\nYT1:OK\r\n';
  await h.act('chat_resume');
  assert.equal(h.read('chat.session.kind'),'dpapi');
  assert.equal(db.get('aiConnection').paused,false);
  assert.equal(fetches,0);
});
test('a stale verification cannot replace the record and execution failures never expose diagnostics',async()=>{
  const db=persisted();let done;
  const h=boot(db,async cmd=>cmd.includes('-Mode Prompt')?'YT1:DPAPI:'+'B'.repeat(256):new Promise(r=>done=r));
  openChat(h);
  const save=h.act('chat_secure');await flushed();
  h.set({endpoint:'https://example.org/v1'});done('YT1:OK');await save;
  assert.equal(db.get('aiConnection').blob,ciphertext);
  const b=boot(db,async()=>{throw Error('private-details')});
  openChat(b);await b.act('chat_send','hello');
  assert.match(b.read('chat.error'),/PowerShell/);
  assert(!JSON.stringify(b.panel()).includes('private-details'));
  assert.equal(db.get('aiConnection').paused,true);
});

const lawn=()=>({w:1500,h:900,windows:[]});
const calm={top:0,nap:0,seek:0,cross:0,dockplay:0};
test('fun controls fit the host field budget and persist without overriding chat settings',()=>{
  assert(read('plugin.ini').match(/^set=/gm).length<=32);
  const db=new Map(),h=harness(lawn(),{},null,db);
  h.handlers.show();h.act('page','奇遇');
  assert.equal(h.panel().filter(v=>v.tag==='switch').length,9);
  assert.equal(h.panel().filter(v=>v.tag==='cell').length,4);
  h.act('pref_gifts','0');h.act('pref_party','0');
  h.act('pref_invalid','1');
  assert.equal(h.read("enabled('gifts')"),false);
  assert.equal(harness(lawn(),{},null,db).read("enabled('party')"),false);
  assert.deepEqual(Object.keys(db.get('funPrefs')),['gifts','party']);
});
test('gift survives relaunch, requires a click, collects each design and never duplicates a click',()=>{
  const db=new Map(), h=harness(lawn(),calm,null,db);
  h.act('surprise');assert.equal(h.layers.token.hit,true);
  const index=h.read('pendingGift');
  const again=harness(lawn(),calm,null,db);
  assert.equal(again.read('pendingGift'),index);
  again.act('surprise');
  assert.equal(db.get('keepsakes').counts[index],1);
  for(let i=0;i<5;i++){
    again.act('surprise');
    const t=again.layers.token;assert(t.hit);
    for(const type of ['down','up','up'])again.handlers.layer({name:'token',type,button:0,x:t.x+20,y:t.y+20});
    assert.equal(again.layers.token,undefined);
  }
  assert(db.get('keepsakes').counts.every(n=>n===1));
  again.act('page','奇遇');
  assert(again.panel().find(e=>e.tag==='columns').items.every(([c])=>c.draw.length>4));
});
test('dreams appear on sleeping pets, are click-through and disappear immediately on wake or suppression',()=>{
  for(const skin of ['cat','midnight','fox']){
    const h=harness(lawn(),{...calm,skin});
    h.act('nap');h.elapse(6100);
    assert.equal(h.layers.token.hit,false);assert.equal(h.read('state'),'sleep');
    h.act('pref_dreams','0');assert(!h.layers.token);
    h.act('pref_dreams','1');h.act('nap');assert(!h.layers.token);
    assert.equal(h.read('state'),'wake');
  }
});
test('third quick lift sulks until a pat, then responds normally again even with AI enabled',()=>{
  const h=harness(lawn(),{...calm,ai:1});
  for(let i=0;i<3;i++){drag(h,500+i*90,610);h.elapse(1600);}
  assert.equal(h.read('state'),'sulk');
  assert(h.layers.kitten.draw.some(v=>v.startsWith('circle')));
  h.click();assert.equal(h.read('action'),'tail');assert(!h.opened.length);
  assert(h.layers.effects);h.elapse(2500);
  drag(h,540,610);h.elapse(1900);assert.notEqual(h.read('state'),'sulk');
});
test('daily stretch, noon doze and nightcap use local hours and respect quiet mode',()=>{
  for(const [hour,expect] of [[8,'stretch'],[12,'doze'],[23,'goodnight']]){
    const start=new Date(2026,0,10,hour).getTime();
    const h=harness(lawn(),{...calm,nap:1},null,new Map(),null,start);
    h.read('hush();relax();nextRoutine=0;tick()');
    assert.equal(h.read('state'),expect);
    if(hour===23)assert.equal(h.read('propName()'),'cap');
    h.act('quiet');assert.equal(h.read('propName()'),'');
  }
});
test('party swaps instruments on track changes, ignores private metadata and obeys effects',()=>{
  for(const skin of ['cat','midnight','fox']){
    const h=harness(lawn(),{skin});
    for(const instrument of ['drum','guitar']){
      h.handlers.media({playing:true,get title(){throw Error()},get artist(){throw Error()}});
      assert.equal(h.read('propName()'),instrument);
      assert(h.layers.kitten.draw.length>7);assert(h.layers.effects);
      assert(!h.layers.kitten.draw.join(' ').includes('NaN'));
    }
    h.set({effects:0});assert.equal(h.layers.kitten.draw.length,1);
    h.handlers.media({playing:false});assert.equal(h.read('propName()'),'');
  }
});
test('feather tracks pointer without capturing clicks, starts a chase and cleans up on timeout or full screen',()=>{
  const h=harness(lawn(),calm);h.act('wand');
  h.event('near',845,807);
  assert(h.layers.feather && !h.layers.feather.hit);
  assert(h.read('chase.wand'));const start=h.read('x');
  h.elapse(1300);assert(h.read('x')<start);
  h.event('far');assert(!h.layers.feather);
  h.elapse(28500);assert.equal(h.read('wand'),null);
  h.act('wand');h.event('near',665,810);h.handlers.space({...lawn(),full:true});
  assert(!h.layers.feather);assert.equal(h.read('wand'),null);
});
test('prank retreats on discovery without a poke; an undisturbed hug bounces once per icon',()=>{
  for(const caught of [true,false]){
    const h=harness(dual(),opts17);
    h.act('prank');until(h,"dockTrip?.phase==='tap'");
    h.elapse(320);
    if(caught){
      h.event('near',h.read('x'),h.read('y')-25);
      assert.equal(h.read('state'),'caught');assert(!h.layers.paw);
      h.elapse(2400);assert.equal(h.pokes.length,0);
    }else{
      h.elapse(240);assert(h.layers.paw.draw.length>=11);
      h.elapse(4400);assert.equal(h.pokes.length,2);
      assert.equal(new Set(h.pokes.map(p=>p.id)).size,2);
    }
  }
});
test('suitcase trip scouts a seam, visits the other monitor, returns and does not change home',()=>{
  const h=harness(dual(),opts17);
  h.act('trip');assert.equal(h.read('propName()'),'pack');
  until(h,"state==='scout'");until(h,"screen.id==='other'");
  until(h,"outing?.phase==='wait'");
  until(h,"screen.id==='home' && !outing",35000);
  assert(!h.storage.has('screen'));
  h.act('trip');h.act('home');h.elapse(2600);
  assert.equal(h.read('outing'),null);
});
test('egg naps beside island, startles on expansion and never stays over the expanded controls',()=>{
  const s=barScreen(),h=harness(s,{size:96});
  h.act('top');until(h,"state==='islandNap'",12000);
  s.island.open=true;s.island.w=392;h.handlers.space(s);
  assert(!h.read('visit'));assert.equal(h.read('action'),'jump');assert.equal(h.layers.kitten.level,'desktop');
});
test('screen-edge peeks and idle pointer cuddles use free space and leave the click target clear',()=>{
  const h=harness(lawn(),calm);
  h.read('hush();relax();nextEdge=0;tick()');until(h,"state==='edge'");
  assert(h.read("action==='peek_left' || action==='peek_right'"));
  h.read('hush();sit(null,750);relax(10000);nextCuddle=0;tick()');
  h.event('near',880,840);until(h,"state==='cuddle'");
  assert(h.read('x')<880-64);
});
test('a single model call executes a bounded chain in order and does not expose markup in chat',async()=>{
  let n=0;
  const h=connected(async()=>{n++;return answer('[wave>jump>tail>sleep] 等我一下')});
  await h.act('chat_send','表演完再睡');
  assert.equal(h.read('action'),'wave');assert.equal(h.read('chat.history[0].reply'),'等我一下');
  until(h,"action==='jump'");until(h,"action==='tail'");until(h,"state==='sleep'");
  assert.equal(n,1);assert.equal(h.read('sequence'),null);
});
test('AI moves to a second monitor before hiding and waits for an actual click',async()=>{
  const pair=dual();pair.screens[1].windows=[{id:'open',x:250,y:300,w:570,h:420}];
  const h=harness(pair,{...opts17,...aiSettings()},async()=>answer('[cross>seek] 我藏好啦'));
  openChat(h);h.act('chat_once');h.act('chat_connect','fixture');
  await h.act('chat_send','先跑到副屏，再躲起来');
  until(h,"screen.id==='other' && state==='peek'");
  h.click();assert.equal(h.read('game.score'),1);
});
test('invalid, cancelled or disabled AI sequences never start the next step',async()=>{
  for(const tag of ['wave>open>sleep','wave>jump>jump>jump>sleep','sleep>jump','wave>constructor','wave>sleep']){
    const h=connected(async()=>answer('['+tag+'] ok'));
    if(tag==='wave>sleep')h.act('pref_chain','0');
    await h.act('chat_send','来个表演');assert(!h.read('sequence || sleepy()'));
  }
  for(const cancel of ['drag','full','off','quiet']){
    const h=connected(async()=>answer('[wave>sleep] 好'));
    await h.act('chat_send','来个表演');assert(h.read('sequence'));
    if(cancel==='drag')drag(h,560,650);
    if(cancel==='full')h.handlers.space({...screen(),full:true});
    if(cancel==='off')h.set({aiact:0});
    if(cancel==='quiet')h.act('quiet');
    h.elapse(4800);assert(!h.read('sequence || sleepy()'));
  }
});

test('scheduled gifts and outings respect quiet, full screen and per-feature opt-outs',()=>{
  const h=harness(lawn(),calm);
  h.act('quiet');h.read('giftAt=outingsAt=0;hush();tick()');
  assert.equal(h.read('pendingGift'),-1);assert(!h.read('outing'));
  h.act('quiet');h.read('hush();giftAt=outingsAt=0;relax();tick()');
  assert(h.layers.token);h.handlers.space({...lawn(),full:true});assert(!h.layers.token);
  h.handlers.space(lawn());h.act('surprise');
  h.read('hush();relax();outingsAt=0;tick()');
  assert.equal(h.read('outing.phase'),'pack');
  h.act('pref_outing','0');assert(!h.read('outing'));
  h.act('pref_gifts','0');h.read('hush();giftAt=0;relax();tick()');
  assert.equal(h.read('pendingGift'),-1);
});
test('manual outings work with auto-roam disabled and cancel on screen removal',()=>{
  const s=dual(),h=harness(s,{...opts17,roam:0,cross:0});
  h.act('trip');until(h,"screen.id==='other'");
  h.handlers.space({...s,screens:[s.screens[0]]});
  assert.equal(h.read('outing'),null);
  assert.equal(h.read('screen.id'),'home');
  assert(!h.storage.has('screen'));
});
test('three sulking poses stay inside the drawing budget and manual music needs no provider',()=>{
  const h=harness(lawn(),calm);
  const colors=new Set();
  for(const skin of ['cat','fox','midnight']){
    h.set({skin});h.act('listen');
    assert(h.layers.kitten.draw.length>8);
    h.read("animate('sulk','idle',16000);tick()");
    const draw=h.layers.kitten.draw;
    assert(draw.length<500);assert(!draw.join(' ').match(/NaN|undefined|Infinity/));
    colors.add(draw[0]);h.click();
  }
  assert.equal(colors.size,3);
});
test('autonomous sequence can choose two expressions but never runs after autonomy is revoked',async()=>{
  for(const cancel of [true,false]){
    let calls=0;
    const h=boot(new Map(),null,async()=>{calls++;return answer('[wave>jump]')},{autonomy:1,proactive:0});
    openChat(h);h.act('chat_anonymous');await h.act('chat_pick');
    assert.equal(h.read('action'),'wave');assert(h.read('sequence'));
    if(cancel)h.set({autonomy:0});
    h.elapse(1620);assert.equal(h.read('action')==='jump',!cancel);assert.equal(calls,1);
  }
});
test('a plain model reply still follows a clear local sequence exactly once',async()=>{
  const h=connected(async()=>answer('没问题'));
  await h.act('chat_send','先挥挥手，再跳一下，最后去睡觉');
  assert.equal(h.read('action'),'wave');
  until(h,"action==='jump'");until(h,"state==='sleep'");
});
