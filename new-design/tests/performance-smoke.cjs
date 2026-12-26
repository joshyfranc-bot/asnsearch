/* Run: node new-design/tests/performance-smoke.cjs. No dependencies needed.
   Static + mocked DOM tests, not a substitute for a real browser or Lighthouse. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const dir = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(dir,'index.html'),'utf8');
const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)];
for(const [,attrs,code] of scripts){
  if(attrs.includes('application/json')){if(code.trim())JSON.parse(code);}
  else new vm.Script(code);
}
assert(Buffer.byteLength(html)<90000);
assert(!html.includes('data:image/png;base64,'));
assert(html.includes('name="google-site-verification"') && html.includes('name="msvalidate.01"'));
assert(html.includes('/data/mutual-funds.json'));
for(const name of ['favicon-32','brand-96','apple-touch-icon']){
  const bytes=fs.readFileSync(path.join(dir,'assets',name+'.png'));
  assert(bytes.length<20000);
  assert(html.includes('/assets/'+name+'.png'));
}
assert.equal((html.match(/data-lazy-src="https:\/\/mundifact\.com/g)||[]).length,7);
assert.equal((html.match(/data-video-src="https:\/\/www\.youtube-nocookie\.com/g)||[]).length,2);
assert.equal((html.match(/data-lazy-src="https:\/\/www\.google\.com/g)||[]).length,14);
assert.equal((html.match(/class="deferred-market-widget"/g)||[]).length,6);
const code=scripts.at(-1)[2];
for(const width of [390,1440]){
  const callbacks=[], timers=[], observers=[];
  const ticker={isConnected:true,dataset:{src:'ticker.js'},textContent:'{}',closest:()=>true,replaceWith(node){this.replacement=node;this.isConnected=false;}};
  const market={isConnected:true,dataset:{src:'chart.js'},textContent:'{}',closest:()=>null,parentElement:{},replaceWith(node){this.replacement=node;this.isConnected=false;}};
  const news={isConnected:true,dataset:{lazySrc:'news.html'},closest:()=>null};
  const ai={isConnected:true,dataset:{lazySrc:'icon.png'},closest:()=>null};
  const video={dataset:{videoSrc:'video.html',videoTitle:'TV'},addEventListener(type,fn){assert.equal(type,'click');this.click=fn;},replaceWith(node){this.replacement=node;}};
  class IO{constructor(fn,options){this.fn=fn;this.options=options;this.targets=[];observers.push(this);}observe(t){this.targets.push(t);}unobserve(t){this.targets=this.targets.filter(x=>x!==t);}}
  const document={querySelectorAll(s){return {'.deferred-market-widget':[ticker,market],'[data-lazy-src]':[news,ai],'.news-tv-play':[video]}[s];},createElement(tag){return {tag,focus(){}};}};
  const window={IntersectionObserver:IO,requestIdleCallback:fn=>callbacks.push(fn)};
  vm.runInNewContext(code,{document,window,innerWidth:width,IntersectionObserver:IO,requestAnimationFrame:fn=>callbacks.push(fn),requestIdleCallback:fn=>callbacks.push(fn),setTimeout:fn=>timers.push(fn)});
  assert.equal(market.replacement,undefined);assert.equal(news.src,undefined);assert.equal(video.replacement,undefined);
  while(callbacks.length)callbacks.shift()();
  assert.equal(ticker.replacement.src,'ticker.js');assert.equal(ticker.replacement.async,true);
  timers.forEach(fn=>fn());
  assert.equal(observers[0].options.rootMargin,width<=700?'80px':'160px');
  observers[0].fn([{target:market.parentElement,isIntersecting:true},{target:news,isIntersecting:true},{target:ai,isIntersecting:true}]);
  assert.equal(market.replacement.src,'chart.js');assert.equal(news.src,'news.html');assert.equal(ai.src,'icon.png');
  video.click();assert.equal(video.replacement.src,'video.html');assert.equal(video.replacement.title,'TV');assert.equal(video.replacement.allowFullscreen,true);
  console.log('PASS: lazy-loading logic at viewport width',width);
}
console.log('PASS: syntax, asset references, SEO, retained providers and homepage byte budget');
