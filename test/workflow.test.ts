import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createApp} from '../src/app';
import {sqlite} from '../src/node';
import {fixtureProviders,liveProviders} from '../src/providers';
import {redact} from '../src/core';
const base='http://localhost:3000';
const config={APP_ORIGIN:base,DEMO_MODE:'1'};
async function harness(transform:(p:ReturnType<typeof fixtureProviders>)=>ReturnType<typeof fixtureProviders>=p=>p){
 const counters={issues:0,notifications:0};
 const db=sqlite(),p=transform(fixtureProviders(counters));
 const app=createApp(db,config,p);
 const login=await app.request('/api/auth/demo',{method:'POST',headers:{Origin:base}});
 assert.equal(login.status,200);
 const cookie=login.headers.get('set-cookie')!.split(';')[0];
 const auth=(path:string,data?:unknown)=>app.request('/api'+path,data===undefined?{headers:{Cookie:cookie}}:{method:'POST',headers:{Cookie:cookie,Origin:base,'Content-Type':'application/json'},body:JSON.stringify(data)});
 return {counters,auth,app,db};
}
const checkout='/incidents/demo-checkout';
test('concurrent approvals create one issue, ingestion is idempotent and reports cite evidence',async()=>{
 const {auth,counters}=await harness();
 assert.deepEqual(await (await auth('/integrations/poll',{})).json(),{seen:2,added:2,processed:2,failed:0});
 assert.deepEqual(await (await auth('/integrations/poll',{})).json(),{seen:2,added:0,processed:0,failed:0});
 const [one,two]=await Promise.all([auth(checkout+'/decision',{approve:true}),auth(checkout+'/decision',{approve:true})]);
 assert.ok([one,two].every(r=>[200,202].includes(r.status)));
 const out=await (await auth(checkout)).json() as any;
 assert.equal(out.status,'created');assert.equal(counters.issues,1);assert.equal(counters.notifications,3);
 assert.deepEqual(out.reports[0].data.evidenceIds,['sentry','commit1']);
 assert.equal(out.audit.filter((a:any)=>a.action==='approved').length,1);
});
test('missing commit stays low, rejection cannot be overturned by a second request',async()=>{
 const {auth,counters}=await harness();
 await auth('/integrations/poll',{});
 const p='/incidents/demo-export';
 const row=await (await auth(p)).json() as any;
 assert.equal(row.reports[0].data.confidence,'low');
 assert.equal(row.reports[0].data.model,'fallback');
 assert.deepEqual(await (await auth(p+'/decision',{approve:false})).json(),{status:'rejected',issue:null});
 assert.deepEqual(await (await auth(p+'/decision',{approve:true})).json(),{status:'rejected',issue:null});
 assert.equal(counters.issues,0);
});
test('lost GitHub response is never reposted; reconciliation only attaches existing issue',async()=>{
 let calls=0;
 const {auth}=await harness(p=>({...p,issue:async()=>{calls++;throw Error('response lost')},findIssue:async marker=>marker.includes('demo-checkout')?'https://github.com/example/checkout/issues/42':null}));
 await auth('/integrations/poll',{});
 assert.deepEqual(await (await auth(checkout+'/decision',{approve:true})).json(),{status:'uncertain',issue:null});
 await auth(checkout+'/decision',{approve:true});
 const fixed=await (await auth(checkout+'/reconcile',{})).json();
 assert.deepEqual(fixed,{status:'created',issue:'https://github.com/example/checkout/issues/42'});
 assert.equal(calls,1);
});
test('unauthenticated requests, bad origin, and non-admin consent are denied',async()=>{
 const {app,auth}=await harness();
 const db=sqlite();
 assert.equal((await app.request('/api/incidents')).status,401);
 assert.equal((await app.request('/api/auth/demo',{method:'POST',headers:{Origin:'https://example.com'}})).status,403);
 assert.equal((await auth(checkout+'/decision',{approve:'yes'})).status,400);
 const cfg={APP_ORIGIN:base,MEMBER_GITHUB_IDS:'21'};
 const memberApp=createApp(db,cfg,fixtureProviders());
 const {sha}=await import('../src/providers');
 const session='a'.repeat(43);await db.run('INSERT INTO sessions VALUES(?,?,?,?)',await sha(session),'member','21',Date.now()+10000);
 const me=await memberApp.request('/api/integrations/consent',{method:'POST',headers:{Origin:base,Cookie:'ip_session='+session,'Content-Type':'application/json'},body:JSON.stringify({enabled:true,notice:'gemini-evidence-v1'})});
 assert.equal(me.status,403);
});
test('consent is revocable and analysis cannot call provider without it',async()=>{
 let calls=0;
 const {auth}=await harness(p=>({...p,analyze:async(e)=>{calls++;return p.analyze(e)}}));
 await auth('/integrations/poll',{});
 await auth('/integrations/consent',{enabled:false,notice:'gemini-evidence-v1'});
 assert.equal((await auth(checkout+'/analyze',{})).status,403);
 assert.equal(calls,1);
});
test('redacts common secrets and does not trust AI-generated evidence IDs',async()=>{
 const input='Bearer some-auth-token | password="my local secret" | ghp_1234567890123456789 | https://hooks.slack.com/services/FOO/BAR/BAZ';
 for(const x of ['some-auth-token','my local secret','ghp_1234567890123456789','/FOO/BAR/BAZ'])assert.ok(!redact(input).includes(x));
 const {auth}=await harness(p=>({...p,analyze:async()=>({summary:'test',cause:'test',confidence:'high',evidenceIds:['invented','sentry'],steps:[]})}));
 await auth('/integrations/poll',{});
 const r=await (await auth(checkout)).json() as any;
 assert.equal(r.reports[0].data.confidence,'low');assert.deepEqual(r.reports[0].data.evidenceIds,['sentry']);
});
test('Sentry unauthorized and unavailable are mapped without leaking response',async (ctx)=>{
 const p=liveProviders({SENTRY_TOKEN:'test-token',SENTRY_ORG:'sandbox',SENTRY_PROJECT:'checkout'});
 const f=ctx.mock.method(globalThis,'fetch',async()=>new Response('sensitive backend details',{status:401}));
 await assert.rejects(p.list(),{message:'sentry_auth'});
 assert.equal(f.mock.callCount(),1);
 f.mock.mockImplementation(async()=>new Response('sensitive backend details',{status:503}));
 await assert.rejects(p.list(),{message:'sentry_unavailable'});
 assert.equal(f.mock.callCount(),3);
});
test('OAuth state check rejects forged callbacks before contacting GitHub',async(ctx)=>{
 const f=ctx.mock.method(globalThis,'fetch',async()=>{throw Error('must not fetch')});
 const app=createApp(sqlite(),{APP_ORIGIN:'https://test.incidentpilot.example',GH_OAUTH_CLIENT_ID:'test',GH_OAUTH_CLIENT_SECRET:'fixture',ADMIN_GITHUB_IDS:'21'},fixtureProviders());
 const res=await app.request('/api/auth/login');
 const link=new URL(res.headers.get('location')!);
 assert.equal(link.searchParams.get('code_challenge_method'),'S256');
 assert.match(res.headers.get('set-cookie')!,/^__Host-ip_oauth=/);
 const answer=await app.request('/api/auth/callback?state=forged&code=sample',{headers:{Cookie:res.headers.get('set-cookie')!.split(';')[0]}});
 assert.equal(answer.status,403);assert.equal(f.mock.callCount(),0);
});
test('refuses to open a demo database in live mode',async()=>{
 const {db}=await harness();
 const out=await createApp(db,{APP_ORIGIN:base},fixtureProviders()).request('/api/health');
 assert.equal(out.status,503);assert.deepEqual(await out.json(),{error:'database_mode_mismatch'});
});
test('failed poll is visible to the team without leaking upstream data',async()=>{
 const {auth}=await harness(p=>({...p,list:async()=>{throw Error('private upstream details')}}));
 assert.equal((await auth('/integrations/poll',{})).status,500);
 const cfg=await (await auth('/integrations')).json() as any;
 assert.equal(cfg.pollError.code,'poll_failed');
 assert.equal(JSON.stringify(cfg).includes('private upstream'),false);
});
test('outbound requests accept direct responses but never follow redirects carrying credentials', async(ctx)=>{
 const {upstream}=await import('../src/providers');
 const url='https://github.com/login/oauth/access_token';
 let status=302;
 const mock=ctx.mock.method(globalThis,'fetch',async(input:RequestInfo|URL,init?:RequestInit)=>{
  assert.equal(input,url);
  assert.equal(init?.redirect,'manual');
  return status===302
   ? new Response(null,{status,headers:{Location:'https://example.com/'} })
   : Response.json({error:'bad_verification_code'});
 });
 await assert.rejects(upstream(url,{method:'POST',body:'code=synthetic'},'oauth',1),{message:'oauth_unexpected_redirect'});
 assert.equal(mock.mock.callCount(),1);
 status=200;
 const result=await upstream(url,{method:'POST',body:'code=synthetic'},'oauth');
 assert.deepEqual(await result.json(),{error:'bad_verification_code'});
 assert.equal(mock.mock.callCount(),2);
});
test('Sentry lists only the configured project on the supported endpoint and fetches the latest fresh event', async(ctx)=>{
 const api='https://eu.sentry.io';
 const conf={SENTRY_TOKEN:'test-token',SENTRY_ORG:'sandbox',SENTRY_PROJECT:'checkout-demo',SENTRY_BASE_URL:api};
 const now=new Date().toISOString();
 const mock=ctx.mock.method(globalThis,'fetch',async(input:RequestInfo|URL,init?:RequestInit)=>{
  const u=new URL(String(input));
  assert.equal(u.origin,api);
  assert.equal(new Headers(init?.headers).get('authorization'),'Bearer test-token');
  if(u.pathname==='/api/0/organizations/sandbox/issues/'){
   assert.deepEqual(Object.fromEntries(u.searchParams),{project:'checkout-demo',sort:'new',query:'is:unresolved',limit:'12'});
   return Response.json([{id:'42',title:'Checkout failed',firstSeen:now},{id:'43',firstSeen:'2000-01-01T00:00:00.000Z'}]);
  }
  assert.equal(u.pathname,'/api/0/organizations/sandbox/issues/42/events/latest/');
  return Response.json({eventID:'fixture-event',dateCreated:now,release:'fixture-release'});
 });
 const rows=await liveProviders(conf).list();
 assert.deepEqual(rows.map(({id,release})=>({id,release})),[{id:'42',release:'fixture-release'}]);
 await assert.rejects(liveProviders({...conf,SENTRY_PROJECT:'-1'}).list(),{message:'sentry_not_configured'});
 assert.equal(mock.mock.callCount(),2);
});
