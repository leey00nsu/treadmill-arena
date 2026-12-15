import {fixture,until} from "./scripts/runtime/verify-direct.mjs";
import {opened} from "./scripts/runtime/verify-public.mjs";
import assert from "node:assert/strict";
const lab=fixture();
try {
 await lab.start();
 const old=await lab.boot("a");
 await lab.serve(old);
 await until("initial",async()=> (await lab.rows("select count(*)::int from races"))[0][0]===1);
 const next=await lab.boot("b");
 await until("draining",async()=> (await lab.rows("select status from runtime_state join runtime_deployment using(request_id)"))[0][0]==="DRAINING");
 await lab.db.query("update races set created_at=now()-interval '76 seconds',betting_ends_at=now()-interval '16 seconds' where status='BETTING'");
 const active=await lab.serve(next);
 assert.equal(active.publicPending,true);
 console.log("mixed",await lab.rows("select generation,status,public_started_at is not null,public_confirmed_at is null from runtime_deployment order by generation"),"old",(await fetch(old.origin+"/")).status,"new",(await fetch(next.origin+"/")).status);
 await lab.docker("stop","-t","15",old.id);
 await opened(lab,2);
 console.log("mixed ok",lab.probes);
} finally {await lab.close()}
