// Downloads only a public certificate through the Windows system trust store.
// The saved intermediate must also chain cryptographically to a bundled Node root.
import https from 'node:https';
import {rootCertificates} from 'node:tls';
import {X509Certificate} from 'node:crypto';
import fs from 'node:fs/promises';
const host='doantn.iuh.edu.vn';
try {
  const chain=await new Promise((resolve,reject)=>{
    const req=https.get(`https://${host}/login.html`,{rejectUnauthorized:true,agent:false,signal:AbortSignal.timeout(8000)},res=>{
      const peer=res.socket.getPeerCertificate(true);
      if(!res.socket.authorized){res.destroy();reject(Error('TLS verification failed'));return;}
      res.resume();resolve(peer);
    });req.on('error',reject);
  });
  const leaf=new X509Certificate(chain.raw),intermediate=new X509Certificate(chain.issuerCertificate.raw);
  const root=rootCertificates.map(pem=>new X509Certificate(pem)).find(cert=>intermediate.checkIssued(cert)&&intermediate.verify(cert.publicKey));
  const now=Date.now();
  if(!root||!intermediate.ca||!leaf.checkHost(host)||!leaf.verify(intermediate.publicKey)||now<Date.parse(intermediate.validFrom)||now>Date.parse(intermediate.validTo))throw Error('Certificate chain could not be verified');
  await fs.mkdir(new URL('../certs/',import.meta.url),{recursive:true});
  await fs.writeFile(new URL('../certs/iuh-intermediate.pem',import.meta.url),intermediate.toString()+'\n');
  const metadata={host,intermediateSubject:intermediate.subject,intermediateIssuer:intermediate.issuer,fingerprint256:intermediate.fingerprint256,validTo:intermediate.validTo,rootSubject:root.subject,verifiedAt:new Date().toISOString()};
  await fs.writeFile(new URL('../certs/metadata.json',import.meta.url),JSON.stringify(metadata,null,2)+'\n');
  console.log(JSON.stringify(metadata));
}catch(e){console.error(JSON.stringify({error:'Public certificate verification failed',code:e.code||null}));process.exitCode=1;}
