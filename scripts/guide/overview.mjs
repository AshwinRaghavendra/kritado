// Six illustrations used in the README, landing page and quick reference.
export default async function({page,open,shot}){
  const click=selector=>page.locator(selector).click();
  await open();
  await shot('today');
  await open('phone');
  await shot('today-mobile');
  await click('.nav-item[data-action=tasks-home]');
  await click('#edit-lists');
  await shot('lists-mobile');
  await open('phone');
  await click('.nav-item[data-action=open-calendar]');
  await shot('calendar-mobile');
  await open('desktop','linked-task');
  await page.locator('.journal-reading').waitFor();
  await shot('journal');
  await open('desktop','weekend-project');
  await click('#rail [data-action=toggle-sections][data-id=projects][aria-expanded=false]');
  await shot('list-sections');
}
