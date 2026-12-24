import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync} from 'node:crypto';
import {createAndroidPush} from '../server/services/android-push.mjs';

test('Android delivery shares authorization, wakes without content and retires invalid devices',async()=>{
  const {privateKey}=generateKeyPairSync('rsa',{modulusLength:2048});
  const config=Buffer.from(JSON.stringify({client_email:'test@example.test',project_id:'example',
    private_key:privateKey.export({format:'pem',type:'pkcs8'})})).toString('base64');
  let authorized=0;
  const retired=[],sent=[];
  const accounts={androidDevices:(owner,kind)=>owner==='a' && kind==='trades'?['first','second']:[],
    removeAndroid:device=>retired.push(device)};
  assert.equal(createAndroidPush(accounts,''),null);
  const push=createAndroidPush(accounts,config,async(url,request)=>{
    if(url==='https://oauth2.googleapis.com/token'){
      authorized++;
      return Response.json({access_token:'test',expires_in:3600});
    }
    assert.equal(url,'https://fcm.googleapis.com/v1/projects/example/messages:send');
    assert.equal(request.headers.authorization,'Bearer test');
    const {message}=JSON.parse(request.body);
    assert.deepEqual(message.data,{sync:'playgroup'});
    assert.equal(message.android.priority,'HIGH');
    sent.push(message.fid);
    return message.fid==='second'
      ? Response.json({error:{details:[{errorCode:'UNREGISTERED'}]}},{status:404})
      : Response.json({});
  });
  await push('a','friends');
  await push('a','trades');
  assert.equal(authorized,1);
  assert.deepEqual(sent,['first','second']);
  assert.deepEqual(retired,['second']);
});
