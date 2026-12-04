import {Miniflare,convertV4MiniflareOptions} from 'miniflare';
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
const mf=new Miniflare(convertV4MiniflareOptions({workers:[{name:'incidentpilot-test',modules:true,script:await readFile(process.argv[2],'utf8'),compatibilityDate:'2025-11-01',bindings:{APP_ORIGIN:'http://127.0.0.1:3000',DEMO_MODE:'1'},d1Databases:['DB']}] }));
try {
 const db=await mf.getD1Database('DB','incidentpilot-test');
 for(const sql of (await readFile('migrations/0001_init.sql','utf8')).split(';').map(s=>s.trim()).filter(Boolean))await db.prepare(sql).run();
 const base='http://127.0.0.1:3000',call=(path,options)=>mf.dispatchFetch(base+'/api'+path,options);
 assert.equal((await call('/health')).status,200);
 const login=await call('/auth/demo',{method:'POST',headers:{Origin:base}});
 assert.equal(login.status,200);
 const auth={Origin:base,Cookie:login.headers.get('set-cookie').split(';')[0],'Content-Type':'application/json'};
 const poll=await call('/integrations/poll',{method:'POST',headers:auth,body:'{}'});
 assert.deepEqual(await poll.json(),{seen:2,added:2,processed:2,failed:0});
 for(let i=0;i<2;i++){
  const r=await call('/incidents/demo-checkout/decision',{method:'POST',headers:auth,body:JSON.stringify({approve:true})});
  assert.deepEqual(await r.json(),{status:'created',issue:'https://github.com/example/checkout/issues/1'});
 }
 console.log('Worker + actual local D1 bindings: demo poll and repeat approval passed.');
}finally{await mf.dispose()}
