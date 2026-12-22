// Build records in the page so the real model uses its locale, clock and
// timezone. Only JSON parameters cross from the test, once per navigation.
export async function seedWorkspace(page,seed=()=>[],params=()=>null){
  const path='**/trial-workspace.js';
  const handler=route=>route.fulfill({contentType:'text/javascript',body:`
    import {dayKey,shiftDay,makeTask,makeJournal} from './model.js';
    import {bookRecord,listDetails} from './phase1.js';
    const seed=(${seed});
    export const trialRecords=()=>seed({dayKey,shiftDay,makeTask,makeJournal,bookRecord,listDetails},${JSON.stringify(params())});`});
  await page.route(path,handler);
  return ()=>page.unroute(path,handler);
}

// Keep the real in-memory trial adapter behind the same interface on every
// platform. Handlers run in the page and call next() to delegate to the trial.
export function browserBridge(page,platform,handler=(_command,_data,next)=>next(),fixture=null){
  return page.route('**/native.js',route=>{
    const host=typeof platform==='function'?platform():platform;
    const body=`
      import {native as trial} from './native.js?trial';
      export {deliverCalendar} from './native.js?trial';
      export const isAndroid=${host==='isAndroid'},isWindows=${host==='isWindows'},isIOS=${host==='isIOS'};
      const handle=(${handler}),fixture=${JSON.stringify(fixture)};
      export async function native(command,data={}){
        return handle(command,data,()=>trial(command,data),fixture);
      }`;
    return route.fulfill({contentType:'text/javascript',body});
  });
}
