import test from 'node:test';
import assert from 'node:assert/strict';
import {encryptWhatsAppKey,decryptWhatsAppKey,whatsAppKeyReadable,WhatsAppCredentialsError} from '../lib/integration-crypto';
function withSecret(run:()=>void){const original=process.env.NEXTAUTH_SECRET;process.env.NEXTAUTH_SECRET='first-server-secret-for-tests';try{run();}finally{if(original===undefined)delete process.env.NEXTAUTH_SECRET;else process.env.NEXTAUTH_SECRET=original;}}
test('integration keys round-trip securely without plaintext in the stored payload',()=>withSecret(()=>{
 const key='private-service-api-key',cipher=encryptWhatsAppKey(key);assert.equal(decryptWhatsAppKey(cipher),key);assert.equal(whatsAppKeyReadable(cipher),true);assert.equal(cipher.includes(key),false);assert.notEqual(encryptWhatsAppKey(key),cipher);
}));
test('changed secrets produce a recoverable error and never fall back to another server key',()=>withSecret(()=>{
 const cipher=encryptWhatsAppKey('first-service-key');process.env.NEXTAUTH_SECRET='second-server-secret-for-tests';
 assert.throws(()=>decryptWhatsAppKey(cipher),error=>error instanceof WhatsAppCredentialsError&&!error.message.includes('first-service-key'));
 assert.equal(whatsAppKeyReadable(cipher),false);
}));
test('re-entering the service key repairs encryption under the current stable server secret',()=>withSecret(()=>{
 const old=encryptWhatsAppKey('service-key');process.env.NEXTAUTH_SECRET='replacement-server-secret';assert.equal(whatsAppKeyReadable(old),false);
 const repaired=encryptWhatsAppKey('service-key');assert.equal(whatsAppKeyReadable(repaired),true);assert.equal(decryptWhatsAppKey(repaired),'service-key');
}));
test('malformed or tampered encrypted settings fail closed without crypto internals',()=>withSecret(()=>{
 const cipher=encryptWhatsAppKey('service-key'),parts=cipher.split('.'),data=Buffer.from(parts[2],'base64');data[0]^=1;parts[2]=data.toString('base64');
 for(const value of [undefined,null,'','bad-data','...','a'.repeat(8193),parts.join('.')]){assert.equal(whatsAppKeyReadable(value),false);assert.throws(()=>decryptWhatsAppKey(value),WhatsAppCredentialsError);}
}));
test('missing server secret fails closed',()=>withSecret(()=>{
 const cipher=encryptWhatsAppKey('service-key');delete process.env.NEXTAUTH_SECRET;assert.equal(whatsAppKeyReadable(cipher),false);assert.throws(()=>decryptWhatsAppKey(cipher),WhatsAppCredentialsError);
}));
