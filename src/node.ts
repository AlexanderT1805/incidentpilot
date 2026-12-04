import {serve} from '@hono/node-server';
import {serveStatic} from '@hono/node-server/serve-static';
import {DatabaseSync} from 'node:sqlite';
import {mkdirSync,readFileSync} from 'node:fs';
import {dirname} from 'node:path';
import {createApp,mode,origin} from './app';
import {enforceMode,poll} from './core';
import {fixtureProviders,liveProviders} from './providers';
import type {DB} from './types';
export function sqlite(path=':memory:'):DB{
 if(path!==':memory:')mkdirSync(dirname(path),{recursive:true});
 const db=new DatabaseSync(path);
 db.exec('PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA busy_timeout=2000;');
 db.exec(readFileSync(new URL('../migrations/0001_init.sql',import.meta.url),'utf8'));
 return {run:async(sql,...args)=>Number(db.prepare(sql).run(...args).changes),all:async<T>(sql:string,...args:(string|number|null)[])=>db.prepare(sql).all(...args) as T[]};
}
if(process.argv[1]&&new URL(import.meta.url).pathname===process.argv[1]){
 const e=process.env,db=sqlite(e.DB_PATH||(mode(e)?'data/demo.sqlite':'data/incidentpilot.sqlite')),p=mode(e)?fixtureProviders():liveProviders(e);
 await enforceMode(db,mode(e));
 const app=createApp(db,e,p);
 app.use('*',serveStatic({root:'./dist'}));
 const handle=setInterval(()=>{if(!mode(e)&&p.configured().sentry)void poll(db,p,origin(e)).catch(()=>console.warn('Polling failed; consult audit/health.'))},Math.max(Number(e.POLL_MS)||300000,60000));
 handle.unref();
 serve({fetch:app.fetch,port:Number(e.PORT)||3000,hostname:e.HOST||(mode(e)?'127.0.0.1':'0.0.0.0')});
 console.log('IncidentPilot listening on '+origin(e));
}
