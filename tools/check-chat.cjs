/* Two real QuickJS hosts. Replace only the input dialog with a dummy key in a
 * disposable plugin copy. The second host runs unmodified production code. */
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
fs.writeFileSync(path.join(dir,'vault.ps1'),ps.replace('$key = Read-YoutuanKey',"$key = 'fixture-only'"));
let start,requests=0,restarted=false;
const server=http.createServer(async(req,res)=>{
  const chunks=[];
  for await(const chunk of req)chunks.push(chunk);
  const payload=JSON.parse(Buffer.concat(chunks));
  const seconds=(Date.now()-start)/1000;
  assert(restarted && seconds>=59 && seconds<82,'Unexpected request time');
  assert.equal(++requests,1);
  assert.equal(req.url,'/v1/chat/completions');
  assert(req.headers.authorization==='Bearer fixture-only','Wrong credential');
  assert.equal(payload.model,'local-fixture');
  assert.match(payload.messages[0].content,/傲娇/);
  assert.match(payload.messages.at(-1).content,/戴着耳机听歌/);
  assert(!JSON.stringify(payload).includes('private-test'));
  console.log('Restored the saved login and received a proactive request after '+seconds.toFixed(1)+' seconds.');
  res.writeHead(200,{'Content-Type':'application/json'});
  res.end(JSON.stringify({choices:[{message:{content:'[heart] 一起听歌吧！'}}]}));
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
  const deadline=setTimeout(()=>{proc.kill();server.close();process.exitCode=1;console.error('Host test timed out');},restore?84000:17000);
  proc.once('exit',()=>{
    clearTimeout(deadline);
    if(!finished){process.exitCode=1;server.close();return}
    const raw=fs.readFileSync(file,'utf8');
    assert(!raw.includes('fixture-only')&&!raw.includes('private-test'));
    assert(JSON.parse(raw).aiConnection.blob.length>128);
    if(restore){server.close();return}
    assert.equal(requests,0);
    console.log('First host saved a Windows DPAPI blob. Restarting without opening the panel.');
    restarted=true;
    run(true);
  });
  readline.createInterface({input:proc.stdout}).on('line',line=>{
    assert(!line.includes('fixture-only'),'Key appeared in host output');
    const msg=JSON.parse(line);
    if(msg.t==='error')throw Error(msg.text||'QuickJS error');
    if(!restore && line.includes('chat_send'))complete();
    if(restore && msg.t==='layer' && msg.name==='message' && line.includes('一起听歌吧')) {
      assert.equal(requests,1);
      assert.equal(msg.v.level,'desktop');
      console.log('Verified the response in a desktop bubble.');
      complete();
    }
  });
  start=Date.now();
  const sets={ai:'1',proactive:'1',interval:'5',style:'aloof',endpoint:'http://127.0.0.1:'+server.address().port+'/v1',model:'local-fixture'};
  send({t:'load',dir:restore?root:dir,data,file:'main.js',sets,lang:'zh',api:5,perms:['net','layer','layout','media','run']});
  event('space',{w:1800,h:1150,windows:[{id:'private-test',x:50,y:200,w:640,h:400}]});
  if(!restore){event('show',{});act('page','聊天');act('chat_secure')}
  else event('media',{playing:true,title:'private-test'});
}
server.listen(0,'127.0.0.1',()=>run(false));
