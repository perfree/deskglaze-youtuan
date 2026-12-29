// Decode the plugin's 8-bit RGBA PNG pages without adding runtime dependencies.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),z=require('node:zlib');
const root=path.join(__dirname,'..');
function blank(w,h){return {w,h,b:Buffer.alloc(w*h*4)}}
function open(path){
 const file=fs.readFileSync(path),w=file.readUInt32BE(16),h=file.readUInt32BE(20),out=blank(w,h),b=out.b,parts=[]
 if(file[25]!==6||file[24]!==8||file[28]!==0)throw Error('expected RGBA8888')
 for(let i=8;i<file.length;){let l=file.readUInt32BE(i); if(file.toString('ascii',i+4,i+8)==='IDAT')parts.push(file.subarray(i+8,i+l+8)); i+=l+12}
 const data=z.inflateSync(Buffer.concat(parts))
 for(let y=0,c=0,j=0;y<h;y++){
  let f=data[c++]
  for(let x=0;x<w*4;x++,j++){
   let l=x<4?0:b[j-4],t=y?b[j-w*4]:0,o=y&&x>=4?b[j-w*4-4]:0
   let p=l+t-o,a=Math.abs(p-l),d=Math.abs(p-t),e=Math.abs(p-o)
   let pred=f===0?0:f===1?l:f===2?t:f===3?(l+t)>>1:a<=d&&a<=e?l:d<=e?t:o
   b[j]=data[c++]+pred
  }
 }
 return out
}

test('verify the alpha channel and every cell of all 13 sprite pages',()=>{
  const clips=JSON.parse(fs.readFileSync(path.join(root,'clips.json')));
  const refs=new Set(Object.values(clips).flatMap(c=>c.frames.map(([id])=>id)));
  const prev=new Map();
  for(const [name,grid] of [['cat',4],['midnight',6],['fox',6]]){
    const per=grid*grid;
    for(let page=0;page<Math.ceil(refs.size/per);page++){
      const {w,h,b}=open(path.join(root,name+page+'.png'));
      assert.equal(w,grid*224);assert.equal(h,w);
      for(let pos=0;pos<per;pos++){
        const id=page*per+pos,x=pos%grid*224,y=Math.floor(pos/grid)*224;
        const cell=Buffer.alloc(224*224*4);
        let opaque=0,clear=0;
        for(let j=0;j<224;j++){
          const start=4*((y+j)*w+x);
          b.copy(cell,j*224*4,start,start+224*4);
          for(let i=start+3;i<start+224*4;i+=4){
            if(b[i]>128)opaque++;
            if(b[i]===0)clear++;
          }
        }
        const label=name+' #'+id;
        if(!refs.has(id)||id===45){
          assert.equal(clear,224*224,label+' must remain transparent');
        }else{
          assert(opaque>12 && clear>2500,label+' is missing or has an opaque background');
          const hash=z.crc32(cell);
          assert(!prev.has(hash),label+' duplicates '+prev.get(hash));
          prev.set(hash,label);
        }
      }
    }
  }
  assert.equal(prev.size,3*103);
});
