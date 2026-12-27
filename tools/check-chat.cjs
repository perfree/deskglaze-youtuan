/* Integration test. A loopback fixture receives one real, unaccelerated proactive request. */
const assert=require('node:assert/strict');
const http=require('node:http'),path=require('node:path'),fs=require('node:fs');
const {spawn}=require('node:child_process');
const readline=require('node:readline');
const root=path.resolve(__dirname,'..'),data=path.join(root,'dist','test-chat');
const exe=process.argv[2];
if(!exe)throw Error('Usage: node tools/check-chat.cjs <deskglaze.exe>');
fs.mkdirSync(data,{recursive:true});
let start,requests=0;
const server=http.createServer(async(req,res)=>{
  const chunks=[];
  for await(const chunk of req)chunks.push(chunk);
  const payload=JSON.parse(Buffer.concat(chunks));
  const seconds=(Date.now()-start)/1000;
  assert(seconds>=59 && seconds<80,'First request must respect the minimum delay');
  assert.equal(++requests,1);
  assert.equal(req.url,'/v1/chat/completions');
  assert.equal(req.headers.authorization,'Bearer fixture-only');
  assert.equal(payload.model,'local-fixture');
  assert.match(payload.messages[0].content,/傲娇/);
  assert.match(payload.messages.at(-1).content,/戴着耳机听歌/);
  assert(!JSON.stringify(payload).includes('private-test'));
  console.log('Proactive request received after '+seconds.toFixed(1)+' seconds.');
  res.writeHead(200,{'Content-Type':'application/json'});
  res.end(JSON.stringify({choices:[{message:{content:'[heart] 一起听歌吧！'}}]}));
});
server.listen(0,'127.0.0.1',()=>{
  const proc=spawn(exe,['--plugin-host'],{windowsHide:true,stdio:['pipe','pipe','inherit']});
  const send=packet=>proc.stdin.write(JSON.stringify({...packet,id:'youtuan'})+'\n');
  const event=(name,data)=>send({t:'event',name,data});
  const act=(act,text='')=>event('act',{act,text});
  let finished=false;
  const deadline=setTimeout(()=>{proc.kill();server.close();process.exitCode=1;console.error('No proactive reply');},81000);
  proc.once('exit',()=>{clearTimeout(deadline);server.close();if(!finished)process.exitCode=1;});
  readline.createInterface({input:proc.stdout}).on('line',line=>{
    const msg=JSON.parse(line);
    if(msg.t==='error')throw Error(msg.text||'QuickJS error');
    if(msg.t==='layer' && msg.name==='message' && line.includes('一起听歌吧') && !finished) {
      assert.equal(requests,1);
      assert.equal(msg.v.level,'desktop');
      finished=true;
      send({t:'unload'});proc.stdin.end();
      console.log('Received the reply in a non-topmost bubble.');
    }
  });
  start=Date.now();
  const sets={ai:'1',proactive:'1',interval:'5',style:'aloof',endpoint:'http://127.0.0.1:'+server.address().port+'/v1',model:'local-fixture'};
  send({t:'load',dir:root,data,file:'main.js',sets,lang:'zh',api:5,perms:['net','layer','layout','media']});
  event('space',{w:1800,h:1150,windows:[{id:'private-test',x:50,y:200,w:640,h:400}]});
  event('show',{});act('page','聊天');act('chat_connect','fixture-only');event('hide',{});
  event('media',{playing:true,title:'private-test'});
});
