import { Hono } from 'hono';
import {getCookie,setCookie,deleteCookie} from 'hono/cookie';
import {analyze,audit,consent,CONSENT,decide,detail,enforceMode,Fault,poll,reconcile} from './core';
import {b64u,sha,upstream} from './providers';
import type {Config,DB,Providers,User} from './types';
const random=()=>b64u(crypto.getRandomValues(new Uint8Array(32)));
export function mode(e:Config){return e.DEMO_MODE==='1'}
export function origin(e:Config){
 const u=new URL(e.APP_ORIGIN||'http://localhost:3000');
 if(u.origin!==u.href.slice(0,-1)||u.username||u.password||!(u.protocol==='https:'||(['localhost','127.0.0.1'].includes(u.hostname)&&u.protocol==='http:')))throw new Fault('invalid_app_origin',503);
 return u.origin;
}
const allowed=(s:string|undefined,id:string)=>!!id&&(s??'').split(',').map(s=>s.trim()).includes(id);
export function createApp(db:DB,e:Config,p:Providers){
 const app=new Hono<{Variables:{user:User}}>();const base=origin(e),demo=mode(e);
 if(demo&&!['localhost','127.0.0.1'].includes(new URL(base).hostname))throw new Error('Demo is loopback-only');
 const opts={httpOnly:true,secure:base.startsWith('https:'),sameSite:'Lax' as const,path:'/'};
 const sessionKey=opts.secure?'__Host-ip_session':'ip_session',oauthKey=opts.secure?'__Host-ip_oauth':'ip_oauth';
 const authReady=!!(e.GH_OAUTH_CLIENT_ID&&e.GH_OAUTH_CLIENT_SECRET&&e.ADMIN_GITHUB_IDS);
 const role=(id:string)=>allowed(e.ADMIN_GITHUB_IDS,id)?'admin':allowed(e.MEMBER_GITHUB_IDS,id)?'member':null;
 const oauthCallback=base+'/api/auth/callback';
 const session=async(login:string,id:string)=>{
  const raw=random();await db.run('DELETE FROM sessions WHERE expires<?',Date.now());
  await db.run('INSERT INTO sessions VALUES(?,?,?,?)',await sha(raw),login,id,Date.now()+8*3600000);
  return raw;
 };
 const getUser=async(raw?:string):Promise<User|null>=>{
  if(!raw||!/^[A-Za-z0-9_-]{43}$/.test(raw))return null;
  const [s]=await db.all<{login:string;github_id:string}>('SELECT login,github_id FROM sessions WHERE hash=? AND expires>?',await sha(raw),Date.now());
  if(!s)return null;
  const r=demo&&s.github_id==='fixture'?'admin':role(s.github_id);
  return r?{login:s.login,role:r}:null;
 };
 app.onError((err,c)=>c.json({error:err instanceof Fault?err.code:'internal_error'},err instanceof Fault?err.status as 400:500));
 app.use('/api/*',async(c,next)=>{
  if(c.req.method==='POST'&&c.req.header('Origin')!==base)throw new Fault('bad_origin',403);
  await enforceMode(db,demo);
  c.header('Cache-Control','no-store');c.header('X-Content-Type-Options','nosniff');c.header('Referrer-Policy','no-referrer');
  await next();
 });
 app.get('/api/health',async(c)=>{await db.all('SELECT 1');return c.json({status:'ok'})});
 app.get('/api/session',async(c)=>c.json({user:await getUser(getCookie(c,sessionKey)),demo,authReady}));
 app.get('/api/auth/login',async(c)=>{
  if(!authReady||demo)throw new Fault('oauth_unavailable',503);
  const state=random(),verifier=random();
  setCookie(c,oauthKey,state+'.'+verifier,{...opts,maxAge:600});
  const qs=new URLSearchParams({client_id:e.GH_OAUTH_CLIENT_ID!,redirect_uri:oauthCallback,state,code_challenge:await sha(verifier),code_challenge_method:'S256',scope:'read:user'});
  return c.redirect('https://github.com/login/oauth/authorize?'+qs);
 });
 app.get('/api/auth/callback',async(c)=>{
  if(!authReady||demo)throw new Fault('oauth_unavailable',503);
  const [state,verifier]=(getCookie(c,oauthKey)??'').split('.');
  const code=c.req.query('code');
  deleteCookie(c,oauthKey,opts);
  if(!state||!verifier||state!==c.req.query('state')||!code)throw new Fault('invalid_oauth_state',403);
  const result=await (await upstream('https://github.com/login/oauth/access_token',{method:'POST',headers:{Accept:'application/json','Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({client_id:e.GH_OAUTH_CLIENT_ID!,client_secret:e.GH_OAUTH_CLIENT_SECRET!,code,redirect_uri:oauthCallback,code_verifier:verifier})},'oauth')).json() as {access_token?:string};
  if(!result.access_token)throw new Fault('oauth_failed',403);
  const user=await (await upstream('https://api.github.com/user',{headers:{Authorization:'Bearer '+result.access_token,Accept:'application/vnd.github+json','User-Agent':'IncidentPilot/0.1'}},'oauth')).json() as {id:number;login:string};
  if(!role(String(user.id))||!/^[\w-]{1,39}$/.test(user.login))throw new Fault('not_allowlisted',403);
  setCookie(c,sessionKey,await session(user.login,String(user.id)),{...opts,maxAge:8*3600});
  return c.redirect('/');
 });
 app.post('/api/auth/demo',async(c)=>{
  if(!demo)throw new Fault('not_found',404);
  setCookie(c,sessionKey,await session('demo-admin','fixture'),{...opts,maxAge:8*3600});
  if(!await consent(db))await db.run('INSERT INTO settings VALUES(?,?) ON CONFLICT(key) DO NOTHING','consent',CONSENT);
  return c.json({ok:true});
 });
 app.use('/api/*',async(c,next)=>{
  const user=await getUser(getCookie(c,sessionKey));
  if(!user)throw new Fault('unauthorized',401);
  c.set('user',user);await next();
 });
 function admin(user:User){if(user.role!=='admin')throw new Fault('admin_required',403)}
 app.post('/api/auth/logout',async(c)=>{
  await db.run('DELETE FROM sessions WHERE hash=?',await sha(getCookie(c,sessionKey)??''));
  deleteCookie(c,sessionKey,opts);return c.json({ok:true});
 });
 app.get('/api/incidents',async(c)=>c.json(await db.all('SELECT id,title,updated,status,issue FROM incidents ORDER BY updated DESC LIMIT 100')));
 app.get('/api/incidents/:id',async(c)=>c.json(await detail(db,c.req.param('id'))));
 app.post('/api/incidents/:id/analyze',async(c)=>c.json(await analyze(db,p,c.req.param('id'),c.get('user').login,base)));
 app.post('/api/incidents/:id/reconcile',async(c)=>{admin(c.get('user'));return c.json(await reconcile(db,p,c.req.param('id'),c.get('user').login,base))});
 app.post('/api/incidents/:id/decision',async(c)=>{
  const b=await c.req.json().catch(()=>null);
  if(!b||typeof b.approve!=='boolean')throw new Fault('bad_decision',400);
  const r=await decide(db,p,c.req.param('id'),c.get('user').login,b.approve,base);
  return c.json(r,r.status==='creating'?202:200);
 });
 app.get('/api/integrations',async(c)=>{
  const [last]=await db.all<{value:string}>('SELECT value FROM settings WHERE key=?','lastPoll');
  const [error]=await db.all<{value:string}>('SELECT value FROM settings WHERE key=?','lastPollError');
  return c.json({configured:p.configured(),consent:await consent(db),lastPoll:last?JSON.parse(last.value):null,pollError:error?JSON.parse(error.value):null});
 });
 app.post('/api/integrations/consent',async(c)=>{
  admin(c.get('user'));const b=await c.req.json().catch(()=>null);
  if(!b||typeof b.enabled!=='boolean'||b.notice!==CONSENT)throw new Fault('bad_consent',400);
  await db.run('INSERT INTO settings VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value','consent',b.enabled?CONSENT:'disabled');
  await audit(db,c.get('user').login,b.enabled?'consent_enabled':'consent_revoked');
  return c.json({consent:b.enabled});
 });
 app.post('/api/integrations/poll',async(c)=>{admin(c.get('user'));return c.json(await poll(db,p,base))});
 app.all('/api/*',()=>{throw new Fault('not_found',404)});
 return app;
}
