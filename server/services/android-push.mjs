import { createPrivateKey, sign } from 'node:crypto';

const oauth = 'https://oauth2.googleapis.com/token';
const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');

export function createAndroidPush(accounts, credentials, request = fetch) {
  if (!credentials) return null;
  const service = JSON.parse(Buffer.from(credentials, 'base64').toString());
  const key = createPrivateKey(service.private_key);
  const endpoint = 'https://fcm.googleapis.com/v1/projects/' + encodeURIComponent(service.project_id) + '/messages:send';
  let token, expires = 0, pending;
  async function authorize() {
    const now = Math.floor(Date.now()/1000);
    const claims = {iss:service.client_email, aud:oauth, iat:now, exp:now+3600,
      scope:'https://www.googleapis.com/auth/firebase.messaging'};
    const input = encode({alg:'RS256',typ:'JWT'}) + '.' + encode(claims);
    const assertion = input + '.' + sign('RSA-SHA256', Buffer.from(input), key).toString('base64url');
    const response = await request(oauth, {method:'POST',signal:AbortSignal.timeout(8000),
      body:new URLSearchParams({grant_type:'urn:ietf:params:oauth:grant-type:jwt-bearer',assertion})});
    if (!response.ok) throw Error('Android push authentication failed');
    const data = await response.json();
    if (!data.access_token) throw Error('Missing access token');
    token = data.access_token;
    expires = (now + data.expires_in - 120) * 1000;
  }
  async function send(device) {
    if (Date.now() >= expires) await (pending ??= authorize().finally(()=>{pending=null;}));
    // Only wake the app. It checks its current signed-in session for the actual alerts.
    const response = await request(endpoint,{method:'POST',signal:AbortSignal.timeout(8000),
      headers:{authorization:'Bearer '+token,'content-type':'application/json'},
      body:JSON.stringify({message:{fid:device,data:{sync:'playgroup'},
        android:{priority:'HIGH',ttl:'3600s',collapse_key:'playgroup'}}})});
    if (!response.ok) {
      const error = (await response.json()).error;
      if (error?.details?.some(item=>item.errorCode==='UNREGISTERED')) return accounts.removeAndroid(device);
      if (response.status===401) expires=0;
      throw Error('Android push failed');
    }
    await response.body?.cancel();
  }
  return (recipient,kind) => Promise.all(accounts.androidDevices(recipient,kind).map(send));
}
