import type {DB,EventRecord,Evidence,Incident,Providers,Report} from './types';
const now=()=>new Date().toISOString();
export const CONSENT='gemini-evidence-v1';
export class Fault extends Error{constructor(public code:string,public status=502){super(code)}}
export function redact(s:string){
 return s.replace(/-----BEGIN [^-]+KEY-----[\s\S]*?-----END [^-]+KEY-----/g,'[REDACTED]')
 .replace(/https:\/\/(?:hooks\.slack\.com|[^\s/@:]+:[^\s/@]+@)[^\s"']*/gi,'[REDACTED]')
 .replace(/\b(?:gh[pousr]_[A-Za-z0-9_]{12,}|github_pat_[A-Za-z0-9_]{12,}|AIza[A-Za-z0-9_-]{20,}|sntrys_[A-Za-z0-9_]{12,}|xox[baprs]-[A-Za-z0-9-]+|AKIA[A-Z0-9]{16}|eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)\b/g,'[REDACTED]')
 .replace(/\bBearer\s+[A-Za-z0-9._~+\/-]+/gi,'Bearer [REDACTED]')
 .replace(/(["']?(?:authorization|password|passwd|secret|token|api[_-]?key|client[_-]?secret)["']?\s*[:=]\s*)(?:"[^"\r\n]*"|'[^'\r\n]*'|[^\s,;}]+)/gi,'$1[REDACTED]');
}
export function safeLink(raw:string,host?:string){try{const u=new URL(raw);return u.protocol==='https:'&&!u.username&&!u.password&&(!host||u.hostname===host)?u.origin+u.pathname:''}catch{return ''}}
const one=async<T>(db:DB,sql:string,...args:(string|number|null)[])=>(await db.all<T>(sql,...args))[0];
export async function enforceMode(db:DB,demo:boolean){
 const expected=demo?'demo':'live';
 const row=await one<{value:string}>(db,'SELECT value FROM settings WHERE key=?','mode');
 if(row?.value===expected)return;
 if(row||!await db.run('INSERT INTO settings VALUES(?,?) ON CONFLICT(key) DO NOTHING','mode',expected)){
  const current=await one<{value:string}>(db,'SELECT value FROM settings WHERE key=?','mode');
  if(current?.value!==expected)throw new Fault('database_mode_mismatch',503);
 }
}
export async function audit(db:DB,actor:string,action:string,incident:string|null=null){await db.run('INSERT INTO audit(incident,at,actor,action) VALUES(?,?,?,?)',incident,now(),actor,action)}
export async function consent(db:DB){return (await one<{value:string}>(db,'SELECT value FROM settings WHERE key=?','consent'))?.value===CONSENT}
export async function detail(db:DB,id:string){
 const row=await one<Incident>(db,'SELECT * FROM incidents WHERE id=?',id);
 if(!row)throw new Fault('not_found',404);
 return {...row,event:JSON.parse(row.event) as EventRecord,reports:(await db.all<{id:string;created:string;data:string}>('SELECT id,created,data FROM reports WHERE incident=? ORDER BY created DESC,id DESC LIMIT 50',id)).map(r=>({...r,data:JSON.parse(r.data) as Report})),audit:await db.all('SELECT at,actor,action FROM audit WHERE incident=? ORDER BY id DESC LIMIT 100',id)};
}
async function lease<T>(db:DB,key:string,fn:()=>Promise<T>){
 const t=Date.now(),owner=crypto.randomUUID();
 if(!await db.run('INSERT INTO locks(key,owner,until) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET owner=excluded.owner,until=excluded.until WHERE locks.until<?',key,owner,t+240000,t))throw new Fault('busy',409);
 try{return await fn()}finally{await db.run('DELETE FROM locks WHERE key=? AND owner=?',key,owner)}
}
function decodeReport(raw:unknown,evidence:Evidence[],model:string):Report{
 const x=raw as Record<string,unknown>|null;
 if(!x||typeof x.summary!=='string'||typeof x.cause!=='string'||!Array.isArray(x.steps)||!Array.isArray(x.evidenceIds)||!['low','medium','high'].includes(String(x.confidence)))throw new Fault('invalid_ai_report');
 const ids=[...new Set(x.evidenceIds.filter((id):id is string=>typeof id==='string'&&evidence.some(e=>e.id===id)))];
 return {summary:redact(x.summary).slice(0,2000),cause:redact(x.cause).slice(0,2000),confidence:ids.length>=2?x.confidence as Report['confidence']:'low',steps:x.steps.filter((s):s is string=>typeof s==='string').slice(0,6).map(s=>redact(s).slice(0,400)),evidenceIds:ids,evidence,model};
}
async function slack(db:DB,p:Providers,id:string,base:string,message:string){
 if(!p.configured().slack)return;
 try{await p.notify(`IncidentPilot: ${message} — ${base}/?incident=${encodeURIComponent(id)}`);await audit(db,'system','slack_sent',id)}
 catch{await audit(db,'system','slack_failed',id)}
}
export async function analyze(db:DB,p:Providers,id:string,actor:string,base:string){
 return lease(db,'analysis:'+id,async()=>{
  if(!await consent(db))throw new Fault('consent_required',403);
  const x=await detail(db,id),ev=x.event;
  try{
   const proof:Evidence[]=[{id:'sentry',type:'sentry',url:safeLink(ev.url),detail:redact(ev.log).slice(0,9000)},...await p.commits(ev)];
   const evidence=proof.map(e=>({...e,detail:redact(e.detail).slice(0,5000),url:safeLink(e.url,e.type==='github'?'github.com':undefined)})).filter(e=>e.url);
   if(!evidence.some(e=>e.type==='github')){
    const data:Report={summary:'Insufficient evidence / Недостатъчно доказателства',cause:'No linked release or nearby commit was available. / Няма свързан release или близък commit.',confidence:'low',evidenceIds:evidence.map(e=>e.id),steps:['Verify the deployed release SHA. / Провери SHA на разположената версия.'],evidence,model:'fallback'};
    await db.run('INSERT INTO reports VALUES(?,?,?,?)',crypto.randomUUID(),id,now(),JSON.stringify(data));
    await audit(db,actor,'insufficient_evidence',id);await slack(db,p,id,base,'Analysis: insufficient evidence');return data;
   }
   const data=decodeReport(await p.analyze(evidence),evidence,p.model);
   await db.run('INSERT INTO reports VALUES(?,?,?,?)',crypto.randomUUID(),id,now(),JSON.stringify(data));
   await audit(db,actor,'analysis_done',id);await slack(db,p,id,base,'Analysis ready ('+data.confidence+' confidence)');return data;
  }catch(e){await audit(db,actor,e instanceof Fault?e.code:'analysis_failed',id);throw e}
 });
}
export async function poll(db:DB,p:Providers,base:string){return lease(db,'poll',async()=>{
 let seen=0,added=0,processed=0,failed=0;
 try{for(const r of await p.list()){
  seen++;if(!/^[a-zA-Z0-9_-]{1,70}$/.test(r.id))continue;
  const event={...r,title:redact(r.title).slice(0,260),log:redact(r.log).slice(0,16000),url:safeLink(r.url)};
  const n=await db.run('INSERT INTO incidents(id,title,updated,event) VALUES(?,?,?,?) ON CONFLICT(id) DO NOTHING',r.id,event.title,event.at,JSON.stringify(event));
  if(n){added++;await audit(db,'system','sentry_ingested',r.id)}
 }
 if(await consent(db)&&p.configured().github&&p.configured().gemini){
  const next=await db.all<{id:string}>(`SELECT id FROM incidents i WHERE NOT EXISTS (SELECT 1 FROM reports WHERE incident=i.id) ORDER BY (SELECT COUNT(*) FROM audit a WHERE a.incident=i.id AND a.action!='sentry_ingested'),updated LIMIT 2`);
  for(const item of next){try{await analyze(db,p,item.id,'system',base);processed++}catch{failed++}}
 }
 const stats={seen,added,processed,failed};await db.run('DELETE FROM settings WHERE key=?','lastPollError');await db.run('INSERT INTO settings VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value','lastPoll',JSON.stringify({at:now(),...stats}));return stats;
 }catch(e){
 const code=e instanceof Fault?e.code:'poll_failed';
 await db.run('INSERT INTO settings VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value','lastPollError',JSON.stringify({at:now(),code}));
 await audit(db,'system',code);throw e;
 }
})}
export async function decide(db:DB,p:Providers,id:string,actor:string,approve:boolean,base:string){
 const x=await detail(db,id);
 if(x.status==='created'||x.status==='rejected')return {status:x.status,issue:x.issue};
 if(x.status!=='pending')return {status:x.status,issue:x.issue};
 if(!approve){
   if(await db.run(`UPDATE incidents SET status='rejected' WHERE id=? AND status='pending'`,id))await audit(db,actor,'rejected',id);
   const y=await detail(db,id);return {status:y.status,issue:y.issue};
 }
 if(!p.configured().github)throw new Fault('github_not_configured',409);
 const r=x.reports[0]?.data;if(!r)throw new Fault('analysis_required',409);
 const at=now();
 if(!await db.run(`UPDATE incidents SET status='creating',approval_at=? WHERE id=? AND status='pending'`,at,id)){
   const y=await detail(db,id);return {status:y.status,issue:y.issue};
 }
 await audit(db,actor,'approved',id);
 const marker='<!-- incidentpilot:'+id+' -->';
 let issue:string;
 try{issue=await p.issue('[IncidentPilot] '+x.title.slice(0,180),[marker,'Human-approved hypothesis; verify before changing code.',r.summary,r.cause,'Evidence:',...r.evidence.filter(e=>r.evidenceIds.includes(e.id)).map(e=>e.url),'Incident: '+base+'/?incident='+encodeURIComponent(id)].map(t=>t.replace(/@/g,'＠')).join('\n\n'))}
 catch{await db.run(`UPDATE incidents SET status='uncertain' WHERE id=? AND status='creating'`,id);await audit(db,'system','issue_uncertain',id);return {status:'uncertain',issue:null}}
 await db.run(`UPDATE incidents SET status='created',issue=? WHERE id=? AND status='creating'`,issue,id);
 await audit(db,'system','issue_created',id);
 if(safeLink(issue,'github.com'))await slack(db,p,id,base,'GitHub issue created: '+issue);
 return {status:'created',issue};
}
export async function reconcile(db:DB,p:Providers,id:string,actor:string,base:string){
 return lease(db,'reconcile:'+id,async()=>{
  const x=await detail(db,id);if(x.status==='created')return {status:x.status,issue:x.issue};
  if(x.status!=='uncertain'&&!(x.status==='creating'&&x.approval_at&&Date.now()-Date.parse(x.approval_at)>120000))throw new Fault('not_reconcilable',409);
  const url=await p.findIssue('<!-- incidentpilot:'+id+' -->');
  if(!url){await audit(db,actor,'issue_not_found_no_retry',id);return {status:x.status,issue:null}}
  if(await db.run(`UPDATE incidents SET status='created', issue=? WHERE id=? AND status IN ('creating','uncertain')`,url,id)){await audit(db,actor,'issue_reconciled',id);await slack(db,p,id,base,'GitHub issue reconciled: '+url)}
  return {status:'created',issue:url};
 });
}
