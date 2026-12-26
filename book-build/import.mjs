import {build} from 'esbuild';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {randomBytes,createCipheriv} from 'node:crypto';
import path from 'node:path';
const root=process.argv[2];
if(!root)throw Error('Pass original book source directory');
const result=await build({stdin:{contents:`
import {chapters,seedPlan} from './lib/plan';
import {plannerVisuals} from './lib/visuals';
import {portraitAssets} from './lib/portrait-assets';
export {chapters,seedPlan,plannerVisuals,portraitAssets};`,resolveDir:root,loader:'ts'},bundle:true,platform:'node',format:'esm',write:false});
const mod=await import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].text).toString('base64'));
const key=randomBytes(32);
await mkdir('public/book-sealed',{recursive:true});
async function seal(name,bytes){
 const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,iv);
 const data=Buffer.concat([cipher.update(bytes),cipher.final()]);
 await writeFile('public/book-sealed/'+name+'.bin',Buffer.concat([iv,cipher.getAuthTag(),data]));
}
const visuals=[];
for(const [i,v] of mod.plannerVisuals.entries()){
 let bytes,mime;
 if(v.src.startsWith('/api/portraits/')){const encoded=mod.portraitAssets[v.src.split('/').at(-1)];if(encoded){bytes=Buffer.from(encoded,'base64');mime='image/webp'}}
 else {bytes=await readFile(path.join(root,'public',v.src));mime=({'.webp':'image/webp','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg'})[path.extname(v.src).toLowerCase()]}
 if(!bytes||!mime)continue;
 await seal('image-'+i,bytes);
 visuals.push({id:v.id,title:v.title,caption:v.caption,chapters:v.chapters,mime,image:'image-'+i});
}
const plan=mod.seedPlan();
const chapters=mod.chapters.map((name,i)=>({name,...plan['chapter-'+i].data,visuals:visuals.filter(v=>v.chapters.includes(name)).map(v=>({title:v.title,caption:v.caption,image:v.image}))}));
await seal('contents',Buffer.from(JSON.stringify({chapters,households:plan.households.data,visuals})));
await writeFile('.dev.vars.wedding-book','WEDDING_BOOK_KEY='+key.toString('base64')+'\n',{mode:0o600});
console.log('Sealed book assets prepared. Keep the key private.');
