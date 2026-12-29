/* No production credentials or user data. Exercise the real host against a
 * loopback Chat Completions fixture, checking sprites rather than the answer. */
const assert=require('node:assert/strict');
const fs=require('node:fs'),http=require('node:http'),path=require('node:path');
const {spawn}=require('node:child_process'),readline=require('node:readline');
const root=path.resolve(__dirname,'..'),exe=process.argv[2];
if(!exe)throw Error('Usage: node tools/check-actions.cjs <deskglaze.exe>');
fs.mkdirSync(path.join(root,'dist'),{recursive:true});
const data=fs.mkdtempSync(path.join(root,'dist','actions-'));
let n=0;
const server=http.createServer(async(req,res)=>{
  const chunks=[];
  for await (const chunk of req) chunks.push(chunk);
  const {messages}=JSON.parse(Buffer.concat(chunks));
  assert.equal(req.headers.authorization,undefined);
  assert(!/private-window|private-screen|private-app|39472861/.test(JSON.stringify(messages)));
  const replies=['[sleep] 晚安喵','[seek] 来找我吧','[dock]'];
  assert(n<replies.length);
  assert(messages[0].content.includes(['[sleep]','[seek]','[dock]'][n]));
  if(n===2)assert.equal(messages.length,2);
  res.setHeader('Content-Type','application/json');
  res.end(JSON.stringify({choices:[{message:{content:replies[n++]}}]}));
});
server.listen(0,'127.0.0.1',()=>{
  const p=spawn(exe,['--plugin-host'],{windowsHide:true,stdio:['pipe','pipe','inherit']});
  const send=v=>p.stdin.write(JSON.stringify({...v,id:'youtuan'})+'\n');
  const event=(name,data)=>send({t:'event',name,data});
  const act=(act,text='')=>event('act',{act,text});
  const timer=setTimeout(()=>{console.error('Timeout after request',n);p.kill()},35000);
  let step=0;
  p.once('exit',()=>{
    clearTimeout(timer);server.close();
    if(step!==4 || n!==3)process.exitCode=1;
  });
  readline.createInterface({input:p.stdout}).on('line',s=>{
    const m=JSON.parse(s);
    if(m.t==='error')throw Error(m.text||'Plugin host error');
    if(!step && s.includes('"chat_send"')){
      step=1;
      act('chat_send','困了就去休息一会儿');
    }
    if(step===3 && n===3 && m.t==='poke') {
      assert.equal(m.screen,'private-screen');
      assert.equal(m.n,39472861);
      assert(m.x>0);
      console.log('Silent AI decision verified. Poked the intended icon on the intended display.');
      step=4;send({t:'unload'});p.stdin.end();
    }
    if(m.t!=='layer'||!m.v)return;
    const sprite=m.name==='kitten'&&m.v.draw?.[0];
    if(step===1 && n===1 && sprite && / 5 cat1.png$/.test(sprite)){
      console.log('Sleep sprite verified.');
      step=2;act('nap');act('chat_send','找个窗口藏好让我找');
    }else if(step===2 && n===2 && sprite && / cat[345]\.png$/.test(sprite)){
      console.log('Window hide-and-seek sprite verified.');
      step=3;act('home');act('chat_pick');
    }
  });
  const sets={size:'72',ai:'1',autonomy:'1',model:'fixture',top:'0',endpoint:'http://127.0.0.1:'+server.address().port+'/v1'};
  send({t:'load',dir:root,data,file:'main.js',sets,lang:'zh',api:8,perms:['net','layer','layout','media','run']});
  const area={id:'private-screen',home:true,w:1800,h:1150,dock:{x:540,y:1080,w:865,h:70,pos:0,
    items:[{kind:'app',name:'private-app',id:39472861,x:1220,y:1090,w:45,h:45}]},windows:[{id:'private-window',x:140,y:280,w:620,h:410}]};
  event('space',{...area,screens:[area]});
  event('show',{});act('page','聊天');act('chat_anonymous');
});
