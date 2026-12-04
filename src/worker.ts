import {createApp,mode,origin} from './app';
import {enforceMode,poll} from './core';
import {fixtureProviders,liveProviders} from './providers';
import type {Config,DB,SQL} from './types';
type Stmt={bind(...args:SQL[]):Stmt;all<T>():Promise<{results:T[]}>;run():Promise<{meta:{changes:number}}>};
type Env={DB:{prepare(s:string):Stmt};ASSETS:{fetch(request:Request):Promise<Response>}}&Config;
const dbOf=(env:Env):DB=>({run:async(s,...a)=>(await env.DB.prepare(s).bind(...a).run()).meta.changes,all:async<T>(s:string,...a:SQL[])=>(await env.DB.prepare(s).bind(...a).all<T>()).results});
export default {
 fetch(request:Request,env:Env){
  if(!new URL(request.url).pathname.startsWith('/api/'))return env.ASSETS.fetch(request);
  return createApp(dbOf(env),env,mode(env)?fixtureProviders():liveProviders(env)).fetch(request);
 },
 async scheduled(_controller:unknown,env:Env){
  if(mode(env))return;
  const p=liveProviders(env);if(p.configured().sentry){const db=dbOf(env);await enforceMode(db,false);await poll(db,p,origin(env));}
 }
};
