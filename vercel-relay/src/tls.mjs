import fs from 'node:fs';
import https from 'node:https';
import {rootCertificates} from 'node:tls';
import {X509Certificate} from 'node:crypto';

export function makeIuhAgent(){
  const pem=fs.readFileSync(new URL('../certs/iuh-intermediate.pem',import.meta.url),'utf8');
  const cert=new X509Certificate(pem),now=Date.now();
  const root=rootCertificates.map(value=>new X509Certificate(value)).find(root=>cert.checkIssued(root)&&cert.verify(root.publicKey));
  if(!root||!cert.ca||now<Date.parse(cert.validFrom)||now>Date.parse(cert.validTo))throw Error('Verified intermediate required');
  // Scoped to this agent. No global trust-store mutation or disabled validation.
  return new https.Agent({ca:[...rootCertificates,pem],rejectUnauthorized:true,minVersion:'TLSv1.2',keepAlive:true,maxSockets:4,maxFreeSockets:1});
}
