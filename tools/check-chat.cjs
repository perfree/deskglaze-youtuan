/* Two real QuickJS hosts. Only the two user prompts use fixture data in a
 * disposable plugin copy. Key protection/unlock and HTTP are real. */
const assert=require('node:assert/strict');
const http=require('node:http'),path=require('node:path'),fs=require('node:fs');
const {spawn}=require('node:child_process');
const readline=require('node:readline');
const root=path.resolve(__dirname,'..'),dist=path.join(root,'dist');
const exe=process.argv[2];
if(!exe)throw Error('Usage: node tools/check-chat.cjs <deskglaze.exe>');
fs.mkdirSync(dist,{recursive:true});
const dir=fs.mkdtempSync(path.join(dist,'chat-'));
const data=path.join(dir,'data'),file=path.join(data,'storage.json');
fs.mkdirSync(data);
for(const f of ['main.js','clips.json']) fs.copyFileSync(path.join(root,f),path.join(dir,f));
const ps=fs.readFileSync(path.join(root,'vault.ps1'),'utf8');
assert(ps.includes('$key = Read-YoutuanKey'));
// Simulate a long credential and PowerShell diagnostics on the shared output pipe.
const fixture='fixture-only.'+'a+/='.repeat(120);
fs.writeFileSync(path.join(dir,'vault.ps1'),ps.replace('$key = Read-YoutuanKey',"$key = '"+fixture+"'")
  .replace('[Console]::Out.WriteLine()',"[Console]::Error.WriteLine('fixture warning')"));
fs.writeFileSync(path.join(dir,'dialog.ps1'),"Write-Output '{\"action\":\"send\",\"text\":\"yes please\"}'");
let start,requests=0,restarted=false;
const server=http.createServer(async(req,res)=>{
  const chunks=[];
  for await(const chunk of req)chunks.push(chunk);
  const payload=JSON.parse(Buffer.concat(chunks));
  const seconds=(Date.now()-start)/1000;
  assert(restarted && seconds>=59 && seconds<95,'Unexpected request time');
  assert(++requests<=2);
  assert.equal(req.url,'/v1/chat/completions');
  assert(req.headers.authorization==='Bearer '+fixture,'Wrong credential');
  assert.equal(payload.model,'local-fixture');
  assert.match(payload.messages[0].content,/傲娇/);
  if(requests===1) assert.match(payload.messages.at(-1).content,/戴着耳机听歌/);
  else {
    assert.equal(payload.messages.at(-2).content,'一起听歌吧！');
    assert.equal(payload.messages.at(-1).content,'yes please');
  }
  assert(!JSON.stringify(payload).includes('private-test'));
  console.log('Received '+(requests===1?'proactive request':'bubble reply')+' after '+seconds.toFixed(1)+' seconds.');
  res.writeHead(200,{'Content-Type':'application/json'});
  res.end(JSON.stringify({choices:[{message:{content:requests===1?'[heart] 一起听歌吧！':'[wave] 击个掌！'}}]}));
});
function run(restore) {
  const proc=spawn(exe,['--plugin-host'],{windowsHide:true,stdio:['pipe','pipe','inherit']});
  const send=packet=>proc.stdin.write(JSON.stringify({...packet,id:'youtuan'})+'\n');
  const event=(name,data)=>send({t:'event',name,data});
  const act=(act,text='')=>event('act',{act,text});
  let finished=false;
  const complete=()=>{
    if(finished)return;
    finished=true;
    send({t:'unload'});proc.stdin.end();
  };
  const deadline=setTimeout(()=>{proc.kill();server.close();process.exitCode=1;console.error('Host test timed out');},restore?97000:17000);
  proc.once('exit',()=>{
    clearTimeout(deadline);
    if(!finished){process.exitCode=1;server.close();return}
    const raw=fs.readFileSync(file,'utf8');
    assert(!raw.includes('fixture-only')&&!raw.includes('private-test')&&!raw.includes('yes please'));
    assert(JSON.parse(raw).aiConnection.blob.length>128);
    if(restore){server.close();return}
    assert.equal(requests,0);
    console.log('First host saved a Windows DPAPI blob. Restarting without opening the panel.');
    restarted=true;
    run(true);
  });
  let clicked=false;
  readline.createInterface({input:proc.stdout}).on('line',line=>{
    assert(!line.includes('fixture-only'),'Key appeared in host output');
    const msg=JSON.parse(line);
    if(msg.t==='error')throw Error(msg.text||'QuickJS error');
    if(!restore && line.includes('chat_send'))complete();
    if(restore && !clicked && msg.t==='layer' && msg.name==='message' && line.includes('一起听歌吧')) {
      assert.equal(requests,1);
      assert.equal(msg.v.level,'desktop');
      assert.equal(msg.v.hit,true);
      clicked=true;
      for(const type of ['down','up']) event('layer',{name:'message',type,button:0,x:msg.v.x+100,y:msg.v.y+msg.v.h-27});
    }
    if(restore && msg.t==='layer' && msg.name==='message' && line.includes('击个掌')) {
      assert(clicked);assert.equal(requests,2);
      assert.equal(msg.v.level,'desktop');
      console.log('Verified proactive speech and a follow-up in the same desktop bubble, without opening the panel.');
      complete();
    }
  });
  start=Date.now();
  const sets={ai:'1',proactive:'1',interval:'5',style:'aloof',endpoint:'http://127.0.0.1:'+server.address().port+'/v1',model:'local-fixture'};
  send({t:'load',dir,data,file:'main.js',sets,lang:'zh',api:8,perms:['net','layer','layout','media','run']});
  event('space',{w:1800,h:1150,windows:[{id:'private-test',x:50,y:200,w:640,h:400}]});
  if(!restore){event('show',{});act('page','聊天');act('chat_secure')}
  else event('media',{playing:true,title:'private-test'});
}
server.listen(0,'127.0.0.1',()=>run(false));
