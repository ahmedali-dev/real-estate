import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {parseEnv} from 'node:util';
import {configure,envLine,siteOrigin} from '../scripts/windows/configure.mjs';
import {supportedRuntime,launchPlan,requireFiles} from '../scripts/windows/run.mjs';
function fixture(run:(root:string)=>void){const root=fs.mkdtempSync(path.join(os.tmpdir(),"estate windows 'fixture "));try{run(root);}finally{fs.rmSync(root,{recursive:true,force:true});}}
const mongo='mongodb://user:encoded%24password@db.example/estate?replicaSet=rs0';
test('Windows launcher checks the web runtime only',()=>{
 assert.equal(supportedRuntime('22.22.2'),true);assert.equal(supportedRuntime('22.30.0'),true);assert.equal(supportedRuntime('24.0.0'),true);assert.equal(supportedRuntime('22.1.0'),true);
 for(const version of ['25.0.0','20.20.2','21.0.0'])assert.equal(supportedRuntime(version),false);
});
test('web setup generates private configuration and no WhatsApp service files',()=>fixture(root=>{
 const result=configure(root,{webPort:3001,mongodbUri:mongo,siteUrl:'https://example.com'},{});
 const env=parseEnv(fs.readFileSync(path.join(root,'.env.local'),'utf8'));assert.equal(env.MONGODB_URI,mongo);assert.match(env.NEXTAUTH_SECRET!,/^[a-f0-9]{64}$/);assert.equal(env.SITE_URL,'https://example.com');assert.equal(result.webPort,3001);assert.equal(env.OPENWA_API_KEY,undefined);assert.equal(env.OPENWA_API_URL,undefined);assert.equal(fs.existsSync(path.join(root,'services/openwa/.env')),false);
}));
test('setup rejects a WhatsApp component choice',()=>fixture(root=>{
 assert.throws(()=>configure(root,{component:'WhatsApp',siteUrl:'https://example.com'},{}),/only installs the Real Estate website/);
 assert.throws(()=>configure(root,{component:'Both',siteUrl:'https://example.com'},{}),/only installs the Real Estate website/);
}));
test('missing database values and changed domains fail without rewriting config',()=>fixture(root=>{
 assert.throws(()=>configure(root,{},{}),/MongoDB/);
 assert.throws(()=>configure(root,{siteUrl:'https://other.example'},{SITE_URL:'https://example.com',MONGODB_URI:mongo}),/different website/);
 assert.equal(fs.existsSync(path.join(root,'.env.local')),false);
}));
test('selected launch plan is the web app only, with direct argument arrays and no secrets in command arguments',()=>fixture(root=>{
 const plan=launchPlan(root,{webPort:3000});
 assert.equal(plan.length,1);assert.equal(plan[0].name,'Real Estate');assert.equal(plan[0].cwd,root);assert.ok(plan[0].args[0].includes("'fixture"));assert.deepEqual(plan[0].ports,[{port:3000,host:'127.0.0.1'}]);assert.equal(JSON.stringify(plan).includes('secret'),false);
 assert.throws(()=>launchPlan(root,{webPort:80}),/Invalid web port/);
 assert.throws(()=>launchPlan(root,{webPort:3000,host:'8.8.8.8'}),/Invalid web port/);
}));
test('dependency preflight checks only the web app',()=>fixture(root=>{
 assert.throws(()=>requireFiles(root),/Missing/);
 const nextBin=path.join(root,'node_modules/next/dist/bin/next');fs.mkdirSync(path.dirname(nextBin),{recursive:true});fs.writeFileSync(nextBin,'');
 fs.mkdirSync(path.join(root,'.next'),{recursive:true});fs.writeFileSync(path.join(root,'.next/BUILD_ID'),'test-build');
 assert.doesNotThrow(()=>requireFiles(root));
}));
test('environment generation protects line boundaries and Next.js dollar expansion',()=>{
 assert.equal(envLine('MONGODB_URI','mongodb://name:cash$amount@host/db',true),'MONGODB_URI="mongodb://name:cash\\$amount@host/db"');
 assert.throws(()=>envLine('SECRET','secret\nINJECTED=true'),/Invalid SECRET/);assert.throws(()=>envLine('SECRET','with"quote'),/Invalid SECRET/);
});
test('website origins require HTTPS except loopback, and reject URL credentials or paths',()=>{
 assert.equal(siteOrigin('https://example.com/'),'https://example.com');assert.equal(siteOrigin('http://localhost:3000'),'http://localhost:3000');
 for(const value of ['http://example.com','https://user:password@example.com','https://example.com/path','https://example.com/?secret=x'])assert.throws(()=>siteOrigin(value));
});

test('Windows setup can reuse the original deployment secret and refuses implicit rotation',()=>fixture(root=>{
 const original='original-production-server-secret';configure(root,{mongodbUri:mongo,authSecret:original},{});
 const env=parseEnv(fs.readFileSync(path.join(root,'.env.local'),'utf8'));assert.equal(env.NEXTAUTH_SECRET,original);
 assert.throws(()=>configure(root,{authSecret:'different-secret'},env),/will not rotate/);
 assert.equal(parseEnv(fs.readFileSync(path.join(root,'.env.local'),'utf8')).NEXTAUTH_SECRET,original);
}));
