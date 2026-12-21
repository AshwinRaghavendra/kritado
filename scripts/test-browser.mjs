// Serve only the generated demo. Each suite runs with a fresh, disposable workspace.
import {createServer} from 'node:http';
import {readFile,readdir} from 'node:fs/promises';
import {extname,resolve,sep} from 'node:path';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {once} from 'node:events';

const {chromium}=createRequire(import.meta.url)('playwright-core');
const root=fileURLToPath(new URL('../.build/trial',import.meta.url));
const mime={'.js':'text/javascript','.css':'text/css','.html':'text/html','.svg':'image/svg+xml','.png':'image/png','.ttf':'font/ttf','.otf':'font/otf'};
const server=createServer(async(req,res)=>{
  try{
    const file=resolve(root,'.'+decodeURIComponent(new URL(req.url,'http://localhost').pathname));
    if(!file.startsWith(root+sep)){res.writeHead(404).end();return;}
    const body=await readFile(file);
    res.writeHead(200,{'Content-Type':mime[extname(file)]||'application/octet-stream'}).end(body);
  }catch{res.writeHead(404).end();}
});
server.listen(0,'127.0.0.1');
await once(server,'listening');
let browser;
try{
  browser=await chromium.launch({channel:process.env.KRITADO_BROWSER_CHANNEL||undefined});
  const scripts=await readdir(new URL('./',import.meta.url));
  const suites=scripts.filter(name=>/^verify-.*-browser\.js$/.test(name)).sort();
  if(!suites.length)throw Error('No browser checks were discovered.');
  const origin='http://127.0.0.1:'+server.address().port;
  let passed=0;
  for(const file of suites){
    const page=await browser.newPage({locale:'en-US',timezoneId:'America/Vancouver'});
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    // The sample must work without external services. Block an unexpected
    // request before it leaves the browser and report only its origin.
    await page.context().route(/^https?:\/\//,route=>{
      const target=new URL(route.request().url());
      if(target.origin===origin)return route.continue();
      errors.push('Unexpected network request to '+target.origin);
      return route.abort();
    });
    page.on('response',response=>{
      const target=new URL(response.url());
      if(target.origin===origin&&response.status()>=400)
        errors.push('Missing demo asset '+target.pathname+' ('+response.status()+')');
    });
    page.setDefaultTimeout(10000);
    try{
      await page.goto(origin+'/index.html');
      const run=(await import('./'+file)).default;
      await run(page);
      if(errors.length)throw Error(errors.join('\n'));
      passed++;
      console.log('PASS',file);
    }catch(error){
      process.exitCode=1;console.error('FAIL',file,error);
    }finally{await page.close();}
  }
  console.log(passed+'/'+suites.length+' browser suites passed');
}finally{
  try{await browser?.close();}finally{server.close();}
}
