// Capture only the generated sample, in a new context with no remote requests.
import {mkdir} from 'node:fs/promises';
import {resolve, sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright-core';

const root=fileURLToPath(new URL('../../',import.meta.url));
const site=resolve(root,'.build/trial');
const origin='http://127.0.0.1:8080';
const widths={desktop:[1220,850],phone:[390,844],tablet:[768,1024]};
const subjects=['tasks','journal','settings','overview','start'];
const targets=process.argv.slice(2);
const browser=await chromium.launch({channel:process.env.KRITADO_BROWSER_CHANNEL||undefined});
try{
  for(const subject of targets.length?targets:subjects){
    if(!subjects.includes(subject))throw Error('Unknown screenshot series '+subject);
    const out=resolve(root,'docs/screenshots',subject==='overview'?'.':subject);
    await mkdir(out,{recursive:true});
    const page=await browser.newPage({timezoneId:'America/Vancouver',locale:'en-US',reducedMotion:'reduce',serviceWorkers:'block'});
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    page.setDefaultTimeout(7000);
    await page.route('**/*',async route=>{
      const url=new URL(route.request().url());
      const path=resolve(site,'.'+decodeURIComponent(url.pathname));
      if(url.origin!==origin||!path.startsWith(site+sep)){
        errors.push('Unexpected request to '+url.origin);return route.abort();
      }
      try{await route.fulfill({path});}
      catch{errors.push('Missing trial resource '+url.pathname);await route.abort();}
    });
    await page.clock.setFixedTime(new Date('2026-12-18T11:15:00-08:00'));
    async function open(size='desktop',hash=''){
      const [width,height]=widths[size];
      await page.goto('about:blank');
      await page.setViewportSize({width,height});
      await page.goto(origin+'/sample.html'+(hash?'#'+hash:''));
      await page.locator('.shell:not([inert])').waitFor({state:'attached'});
      await page.evaluate(()=>document.fonts.ready);
    }
    async function shot(name){
      if(!/^[a-z0-9-]+$/.test(name))throw Error('Invalid screenshot name');
      await page.mouse.move(0,0);
      await page.evaluate(async()=>{
        await document.fonts.ready;
        await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
      });
      if(errors.length)throw Error(errors.join('\n'));
      await page.screenshot({path:resolve(out,name+'.png'),animations:'disabled',caret:'hide'});
      console.log(subject+'/'+name);
    }
    try{await (await import('./'+subject+'.mjs')).default({page,open,shot});}
    catch(error){await page.screenshot({path:resolve(root,'.build',subject+'-failure.png')}).catch(()=>{});throw error;}
    finally{await page.close();}
  }
}finally{await browser.close();}
