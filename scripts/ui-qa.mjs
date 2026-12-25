export default async function run(page) {
  const host=new URL(page.url());
  await page.getByText('Belum ada domain email aktif').waitFor({timeout:12000});
  await page.screenshot({path:'qa-inbox.png'});
  const [name,value]=process.env.QA_COOKIE.split('=');
  await page.context().addCookies([{name,value,url:host.origin}]);
  await page.goto(host.origin+'/admin');
  await page.getByRole('heading',{level:1,name:'Ringkasan',exact:true}).waitFor({timeout:12000});
  const nav=page.getByRole('navigation',{name:'Menu utama'});
  if (!await nav.isVisible()) await page.getByRole('button',{name:'Buka menu'}).click();
  await nav.getByRole('button',{name:'Domain',exact:true}).click();
  await page.getByRole('heading',{name:'Hubungkan domain',exact:true}).waitFor();
  await page.screenshot({path:'qa-dashboard.png'});
  return (await page.locator('body').innerText()).slice(0,280);
}
