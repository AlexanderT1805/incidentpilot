import {readFileSync,writeFileSync} from 'node:fs';

const databaseId=process.env.INCIDENTPILOT_D1_DATABASE_ID;
if(!databaseId||!/^\p{ASCII}{36}$/u.test(databaseId)||!/^([a-f0-9]{8}-)([a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(databaseId)||databaseId==='00000000-0000-0000-0000-000000000000')
 throw new Error('Set INCIDENTPILOT_D1_DATABASE_ID to your provisioned D1 database UUID in the build environment.');
const config=JSON.parse(readFileSync('wrangler.jsonc','utf8'));
config.d1_databases[0].database_id=databaseId;
config.keep_vars=true;
writeFileSync('wrangler.production.json',JSON.stringify(config,null,2)+'\n',{mode:0o600});
