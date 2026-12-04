import * as Sentry from '@sentry/node';
import {createServer} from 'node:http';
import {formatDeliveryDate} from './format.mjs';
const dsn=process.env.SENTRY_DSN;
if(!dsn&&!process.env.FIXTURE_LOCAL)throw Error('Set SENTRY_DSN for real ingestion or FIXTURE_LOCAL=1 for local only');
if(dsn&&!/^[a-f0-9]{40}$/i.test(process.env.DEMO_RELEASE??''))throw Error('Set DEMO_RELEASE to the full Git SHA of the fixture commit');
if(dsn) Sentry.init({dsn,release:process.env.DEMO_RELEASE,environment:'incidentpilot-sandbox',sendDefaultPii:false,tracesSampleRate:0});
const server=createServer(async(req,res)=>{
 if(req.url!=='/checkout'||req.method!=='POST'){res.writeHead(404).end();return}
 try{
  const when=req.headers['x-fixture-delivery']==='1'?'2026-12-10T09:30:00Z':null;
  const delivery=formatDeliveryDate(when);
  res.writeHead(200,{'content-type':'application/json'}).end(JSON.stringify({ok:true,delivery}));
 }catch(e){
  const eventId=dsn?Sentry.captureException(e,{tags:{flow:'pickup-checkout',fixture:'incidentpilot'}}):null;
  const flushed=dsn?await Sentry.flush(4000):null;
  res.writeHead(500,{'content-type':'application/json'}).end(JSON.stringify({ok:false,eventId,flushed}));
 }
});
server.listen(3171,'127.0.0.1',()=>console.log('Checkout fixture: http://127.0.0.1:3171/checkout'));
