import test from 'node:test';
import assert from 'node:assert/strict';
import {facebookSessionPayload,validateFacebookCookie} from '../src/facebook-session.js';
test('chỉ đồng bộ cookie Facebook cần thiết, bỏ cookie khác miền và giới hạn thời hạn',()=>{
  const now=Date.now(),cookies=[{name:'c_user',value:'12345',domain:'.facebook.com',expires:now/1000+3600},{name:'xs',value:'private',domain:'.facebook.com',expires:now/1000+7200},{name:'secret',value:'omit',domain:'.facebook.com',expires:-1},{name:'fr',value:'omit',domain:'.evil.test',expires:-1}];
  const payload=facebookSessionPayload(cookies,now);assert.equal(payload.cookie,'c_user=12345; xs=private');assert.equal(payload.expires,now+3600000);
});
test('từ chối phiên thiếu đăng nhập, cookie trùng, cookie lạ và chèn header',()=>{
  for(const input of ['',null,'c_user=1','xs=private','c_user=1; xs=x; xs=y','c_user=1; xs=x; token=secret','c_user=1; xs=x\r\nX-Leak: yes'])assert.throws(()=>validateFacebookCookie(input));
});
test('đọc định dạng Chrome expirationDate và cookie phiên không có hạn dùng',()=>{
  const now=Date.now();
  const cookies=[{name:'c_user',value:'12345',domain:'.facebook.com',expirationDate:now/1000+7200,session:false},{name:'xs',value:'private-chrome',domain:'.facebook.com',session:true},{name:'fr',value:'expired',domain:'.facebook.com',expirationDate:now/1000-1}];
  const result=facebookSessionPayload(cookies,now);assert.equal(result.cookie,'c_user=12345; xs=private-chrome');assert.equal(result.expires,now+7200000);
});
