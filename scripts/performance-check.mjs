import { build } from 'esbuild';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
import fs from 'node:fs/promises';
const root = fileURLToPath(new URL('../', import.meta.url));
const baseline = process.argv[process.argv.indexOf('--baseline') + 1];
if (!process.argv.includes('--baseline') || !baseline) throw Error('Pass --baseline <unmodified checkout>');
const baselineDir = path.resolve(baseline);
const output = path.resolve(process.env.PERF_OUTPUT || path.join(root, '.local/performance/results.json'));
await fs.mkdir(path.dirname(output), { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, headless: true, args: ['--no-sandbox'] });
try {
const page = await browser.newPage();
await page.setContent('<canvas id="a"></canvas><canvas id="b"></canvas>');
for (const [name, dir] of [['Baseline',baselineDir],['Optimized',root]]) {
 const result = await build({absWorkingDir:root,stdin:{resolveDir:root,contents:`export { World } from '${dir}/vendor/ascii-sharks/world.ts'; export { AsciiRenderer } from '${dir}/vendor/ascii-sharks/renderer.ts'; export { Painter } from '${dir}/vendor/ascii-kanji-sharks/painter.js';`},bundle:true,write:false,format:'iife',globalName:name});
 await page.addScriptTag({content:result.outputFiles[0].text});
}
const fonts = await Promise.all(['mono','serif'].map(async f => (await fs.readFile(`${root}/assets/fonts/whales-${f}.woff`)).toString('base64')));
await page.evaluate(async fonts => {
 for(const [i,f] of fonts.entries()) { const font=new FontFace(i?'Whales Hanzi':'Whales Mono',`url(data:font/woff;base64,${f})`,{weight:i?'400':'600'}); document.fonts.add(await font.load()); }
},fonts);
const results=[], cases=[];
for(const mode of ['ascii','hanzi','kanji']) for(const dark of [false,true]) for(const dpr of [1,2]) for(const kind of ['whale','orca']) cases.push({mode,dark,dpr,kind});
for(const mode of ['ascii','hanzi','kanji']) {
 cases.push({mode,dark:true,dpr:1.25,kind:'whale',stress:true,width:401,height:301,grid:.1,size:10,count:1,fish:1000,eyeColor:'white',wake:10,color:'#ec4899'});
 cases.push({mode,dark:false,dpr:1.5,kind:'orca',stress:true,width:241,height:173,grid:10,size:.1,count:20,fish:0,eyeColor:'black',wake:0,color:'#00ff00'});
}
for(const scenario of cases) {
 const result=await page.evaluate(({mode,dark,dpr,kind,stress=false,width=1280,height=800,grid=1,size=1.2,count=3,fish=170,eyeColor='primary',wake=1,color='#4d6bfe'})=>{
  let seed=47; const oldRandom=Math.random; Math.random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/2**32);
  const world=new Baseline.World(Array.from({length:count},(_,i)=>({kind,size:size*[1,.7,.84][i%3]})),fish);
  const make=(api,id)=>mode==='kanji'?new api.Painter(document.getElementById(id),grid):new api.AsciiRenderer(document.getElementById(id),dark,grid,.05,wake,mode);
  const a=make(Baseline,'a'),b=make(Optimized,'b');
  for(const r of [a,b]) { if(mode==='kanji')r.setTheme(dark,.05,wake,color,eyeColor);else r.setTheme(dark,.05,wake,color,stress,eyeColor); r.setFontFamily(mode==='ascii'?'"Whales Mono"':'"Whales Hanzi"'); r.resize(width,height,dpr); r.bodySwing=.8; }
  world.resize(width,height,a.cellWidth,a.cellHeight); world.turnAgility=.7;world.tailFrequency=.8;
  let comparedPixels=0;
  for(let frame=0;frame<(stress?3:6);frame++) {
   for(let k=0;k<20;k++)world.step(1/60);
   if(frame===2){world.pointer={x:600,y:300,active:true};world.splash(600,300)}
   const events=structuredClone(world.events);
   a.render(world,1/60);world.events=events;b.render(world,1/60);
   const left=a.ctx.getImageData(0,0,Math.round(width*dpr),Math.round(height*dpr)).data,right=b.ctx.getImageData(0,0,Math.round(width*dpr),Math.round(height*dpr)).data;
   for(let i=0;i<left.length;i++) if(left[i]!==right[i])throw Error(`Pixel mismatch ${mode}/${dark}/${dpr}/${kind} frame ${frame} byte ${i}: ${left[i]}/${right[i]}`);
   comparedPixels+=left.length/4;
  }
  const batches=[[],[]];
  for(let warm=0;warm<(stress?3:15);warm++){a.render(world,1/60);b.render(world,1/60)}
  for(let repeat=0;repeat<(stress?3:5);repeat++) for(const idx of repeat%2?[1,0]:[0,1]) {
   const r=[a,b][idx],start=performance.now(),iterations=stress && grid >= 10 ? 1000 : stress ? 3 : 15;
   for(let k=0;k<iterations;k++)r.render(world,1/60);
   batches[idx].push((performance.now()-start)/iterations);
  }
  const med=x=>x.sort((a,b)=>a-b)[Math.floor(x.length/2)];
  Math.random=oldRandom;
  return {mode,dark,dpr,kind,stress,width,height,grid,size,count,fish,comparedPixels,baselineMs:med(batches[0]),optimizedMs:med(batches[1])};
 },scenario);
 result.reductionPercent=+(100*(1-result.optimizedMs/result.baselineMs)).toFixed(1);results.push(result); console.log(JSON.stringify(result));
 await fs.writeFile(output,JSON.stringify({ browser: await browser.version(), cases: results },null,2));
}
}finally{await browser.close()}
