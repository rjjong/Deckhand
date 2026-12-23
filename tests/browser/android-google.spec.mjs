import { test, expect } from '@playwright/test';

test('Android Google login passes only a single-use code and state back to the app', async ({page})=>{
  const challenge='a'.repeat(64),state='b'.repeat(64),code='c'.repeat(64);
  const calls=[];
  await page.route('https://accounts.google.com/gsi/client',route=>route.fulfill({
    contentType:'text/javascript',
    body:`window.google={accounts:{id:{
      initialize(config){this.config=config},
      renderButton(node){node.textContent="Demo Google";node.onclick=()=>this.config.callback({credential:"demo"})}
    }}}`
  }));
  await page.route('**/api/account',route=>{
    const data=route.request().postDataJSON();
    calls.push(data);
    return route.fulfill({json:data.op==='google-start'?{ok:true,clientId:'demo',nonce:'test'}:{ok:true,code}});
  });
  await page.goto('/api/google-login#android-'+challenge+'-'+state);
  await page.getByText('Demo Google').click();
  await expect(page.getByRole('link',{name:'Return to Deckhand'})).toHaveAttribute('href',
    'com.mtgdeckhand.app.preview://login/google?state='+state+'&code='+code);
  expect(calls).toEqual([{op:'google-start',android:challenge},{op:'google-android',credential:'demo'}]);
  expect(new URL(page.url()).hash).toBe('');
});

test('Android Google login asks a new player for a username', async ({page})=>{
  await page.route('https://accounts.google.com/gsi/client',route=>route.fulfill({
    contentType:'text/javascript',
    body:`window.google={accounts:{id:{
      initialize(config){this.config=config},
      renderButton(node){node.textContent="Demo Google";node.onclick=()=>this.config.callback({credential:"demo"})}
    }}}`
  }));
  await page.route('**/api/account',route=>{
    const data=route.request().postDataJSON();
    return route.fulfill({json:data.op==='google-start'?{ok:true,clientId:'demo',nonce:'test'}:
      data.username==='Deckbuilder'?{ok:true,code:'c'.repeat(64)}:{ok:false,error:'username'}});
  });
  await page.goto('/api/google-login#android-'+'a'.repeat(64)+'-'+'b'.repeat(64));
  await page.getByText('Demo Google').click();
  await page.getByLabel('Username').fill('Deckbuilder');
  await page.getByText('Demo Google').click();
  await expect(page.getByRole('link',{name:'Return to Deckhand'})).toBeVisible();
});
