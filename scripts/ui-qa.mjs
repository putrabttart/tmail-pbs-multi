export default async function run(page) {
  const host=new URL(page.url());
  await page.getByText('Belum ada domain email aktif').waitFor({timeout:12000});
  await page.screenshot({path:'qa-inbox.png'});
  const [name,value]=process.env.QA_COOKIE.split('=');
  await page.context().addCookies([{name,value,url:host.origin}]);
  await page.goto(host.origin+'/admin');
  await page.getByText('Ringkasan',{exact:true}).first().waitFor({timeout:12000});
  await page.getByText('Domain',{exact:true}).first().click();
  await page.getByText('Terhubung',{exact:true}).first().waitFor();
  await page.screenshot({path:'qa-dashboard.png'});
  return (await page.locator('body').innerText()).slice(0,280);
}
