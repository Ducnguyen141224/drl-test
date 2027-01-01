// Only cookies needed for the explicitly selected Facebook account are synchronized.
export const FACEBOOK_COOKIE_NAMES=new Set(['c_user','xs','fr','datr','sb','locale','wd']);
export function validateFacebookCookie(value){
  if(typeof value!=='string'||!value||value.length>8192||/[\r\n\x00]/u.test(value))throw Error('Phiên Facebook không hợp lệ.');
  const parsed=new Map();
  for(const part of value.split(';')){
    const match=part.trim().match(/^([a-z_]+)=([^\s;,\x00-\x1f\x7f]+)$/u);
    if(!match||!FACEBOOK_COOKIE_NAMES.has(match[1])||parsed.has(match[1])||match[2].length>2048)throw Error('Phiên Facebook chứa cookie không hợp lệ.');
    parsed.set(match[1],match[2]);
  }
  if(!/^\d{1,30}$/u.test(parsed.get('c_user')||'')||!parsed.get('xs'))throw Error('Bạn cần đăng nhập Facebook đầy đủ trước khi đồng bộ.');
  return [...parsed].map(([name,val])=>`${name}=${val}`).join('; ');
}
export function facebookSessionPayload(cookies,now=Date.now()){
  // Chrome uses expirationDate/session; Playwright uses expires (-1 for session cookies).
  const expiry=cookie=>cookie.expirationDate??cookie.expires??-1;
  const allowed=cookies.filter(cookie=>FACEBOOK_COOKIE_NAMES.has(cookie.name)&&['.facebook.com','facebook.com','www.facebook.com'].includes(cookie.domain)&&(expiry(cookie)<=0||expiry(cookie)*1000>now));
  const cookie=validateFacebookCookie(allowed.map(item=>`${item.name}=${item.value}`).join('; '));
  const authExpiry=allowed.filter(item=>['c_user','xs'].includes(item.name)&&expiry(item)>0).map(item=>expiry(item)*1000);
  const expires=Math.min(now+30*86400000,...authExpiry);
  return {cookie,expires};
}
