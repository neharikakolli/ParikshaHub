import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { decodeScoreEvent } from './event-routes.js';
const pool = new pg.Pool({
    connectionString: process.env.DATABASE_URL
});
const hosts = [
    'http://application:3000',
    'http://allocation:3000',
    'http://scoring:3000',
    'http://simulator:3000',
    'http://results:3000'
];
const uid = 'integration-' + randomUUID();
const results: any[] = [];
const sleep = (ms:number) =>
    new Promise(r=>setTimeout(r,ms));
async function request(
    service:number,
    path:string,
    token:string,
    body?:any
) {
    const response = await fetch(
        hosts[service]+path,{
            headers:{
                'Content-Type':'application/json',
                Authorization:`Bearer ${token}`
            },
            ...(body===undefined?{}:{
                method:'POST',
                body:JSON.stringify(body)
            }),
            signal:AbortSignal.timeout(30000)
        }
    );
    const text = await response.text();
    let data:any;
    try { data=JSON.parse(text); }
    catch { data=text; }
    return {status:response.status,data};
}
async function login(email:string,password:string) {
    const r=await request(0,'/auth/login','',{
        email,password
    });
    assert.equal(r.status,200);
    return r.data;
}
const admin = await login(
    'admin@parikshahub.com',
    process.env.ADMIN_PASSWORD!
);
const token=admin.token;
const email=uid+'@example.test';
const password='Integration@2026';
const registered=await request(
    0,'/auth/register','',{email,password}
);
assert.equal(registered.status,201);
const candidate=await login(email,password);
const cid=candidate.user.id;
const ct=candidate.token;
async function api(i:number,path:string,body?:any,t=token) {
    const r=await request(i,path,t,body);
    assert.equal(r.status,200,JSON.stringify(r.data));
    return r.data;
}
async function wait(fn:()=>Promise<boolean>,seconds=120) {
    for(let i=0;i<seconds;i++){
        if(await fn()) return;
        await sleep(1000);
    }
    throw Error('Timed out');
}
async function check(n:number,name:string,fn:()=>Promise<void>){
    try{
        await fn();
        results.push({scenario:n,name,status:'PASS'});
        console.log(`PASS ${n}: ${name}`);
    }catch(e:any){
        results.push({
            scenario:n,name,status:'FAIL',
            error:e.message
        });
        console.error(`FAIL ${n}: ${name}`,e.message);
    }
}
const version=uid+'-key';
try{
await check(1,'Delayed payment and duplicate callback',async()=>{
    await api(3,'/payment',{
        id:cid,gateway:uid,timeout:true
    });
    await api(3,'/payment/advance-clock',{id:cid});
    await wait(async()=>{
        const p=await pool.query(
            'SELECT * FROM application.payments WHERE id=$1',
            [cid]
        );
        return p.rowCount===1;
    });
    await api(3,'/payment',{
        id:cid,gateway:uid
    });
    const p=await pool.query(
        'SELECT * FROM application.payments WHERE id=$1',
        [cid]
    );
    assert.equal(p.rowCount,1);
});
await check(3,'Centre cancellation and old QR invalidation',async()=>{
    const allocated=await api(1,'/allocate/shifts',{
        candidates:[
            {
                id:cid,time:1,prefs:['D'],
                accessible:false,scribe:false
            },
            {
                id:uid+'-other',time:2,prefs:['D'],
                accessible:false,scribe:false
            }
        ],
        centres:[
            {
                id:uid+'-A',district:'D',
                capacity:1,accessible:true,scribes:1
            },
            {
                id:uid+'-B',district:'D',
                capacity:10,accessible:true,scribes:10
            }
        ]
    });
    await wait(async()=>{
        const s=await pool.query(
            'SELECT token FROM allocation.cards WHERE id=$1',
            [cid]
        );
        return Boolean(s.rows[0]?.token);
    });
    const old=(await pool.query(
        'SELECT c.token,s.centre FROM allocation.cards c JOIN allocation.seats s ON c.id=s.id WHERE c.id=$1',
        [cid]
    )).rows[0];
    await api(1,'/allocate/cancel',{
        cancelledCentre:old.centre
    });
    const qr=await request(
        1,'/verify/'+old.token,''
    );
    assert.equal(qr.data.valid,false);
    await wait(async()=>{
        const s=await pool.query(
            'SELECT token FROM allocation.cards WHERE id=$1',
            [cid]
        );
        return Boolean(s.rows[0]?.token &&
            s.rows[0].token!==old.token);
    });
});
await check(5,'Photo update and card regeneration',async()=>{
    const old=(await pool.query(
        'SELECT revision FROM allocation.seats WHERE id=$1',
        [cid]
    )).rows[0];
    assert.ok(old);
    const photo='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR1sAAAAASUVORK5CYII=';
    await api(1,'/me/photo',{photo},ct);
    await wait(async()=>{
        const s=await pool.query(
            `SELECT s.revision,c.revision AS card_revision
             FROM allocation.seats s
             JOIN allocation.cards c ON c.id=s.id
             WHERE s.id=$1`,[cid]
        );
        return Number(s.rows[0]?.revision)>
            Number(old.revision) &&
            s.rows[0]?.revision===s.rows[0]?.card_revision;
    });
});
await check(6,'Concurrent admit card downloads',async()=>{
    const start=Date.now();
    const responses=await Promise.all(
        Array.from({length:100},async()=>{
            const t=Date.now();
            const r=await fetch(
                hosts[1]+'/me/admit-card',{
                    headers:{Authorization:`Bearer ${ct}`},
                    signal:AbortSignal.timeout(30000)
                }
            );
            const bytes=Buffer.from(await r.arrayBuffer());
            return {
                ok:r.ok && bytes.subarray(0,4).toString()==='%PDF',
                ms:Date.now()-t
            };
        })
    );
    const times=responses.map(x=>x.ms).sort((a,b)=>a-b);
    const success=responses.filter(x=>x.ok).length;
    console.log(JSON.stringify({
        test:'admit-card-load',
        requests:100,
        success,
        failed:100-success,
        elapsedMs:Date.now()-start,
        p95Ms:times[94]
    }));
    assert.equal(success,100);
});
await check(8,'Manual review resolution',async()=>{
    const id=uid+'-review';
    await api(2,'/review/flag',{
        id,shift:'1',reason:'Unreadable sheet'
    });
    const pending=await api(2,'/review/pending');
    assert.ok(pending.some((x:any)=>x.id===id));
    await api(2,'/review/resolve',{
        id,answers:Array(150).fill('A')
    });
    const row=await pool.query(
        'SELECT status FROM scoring.manual_review WHERE id=$1',
        [id]
    );
    assert.equal(row.rows[0].status,'resolved');
});
await check(9,'Objection payment and refund idempotency',async()=>{
    await api(2,'/keys',{
        version,key:Array(150).fill(['A'])
    });
    const body={
        version,question:1,reason:'Demo objection'
    };
    const a=await api(2,'/objections',body,ct);
    const b=await api(2,'/objections',body,ct);
    assert.equal(a.id,b.id);
    await api(2,'/objections/decide',{
        id:a.id,upheld:true
    });
    await api(2,'/objections/decide',{
        id:a.id,upheld:true
    });
    const payments=await pool.query(
        'SELECT * FROM scoring.objection_payments WHERE objection_id=$1',
        [a.id]
    );
    const refunds=await pool.query(
        'SELECT * FROM scoring.refunds WHERE objection_id=$1',
        [a.id]
    );
    assert.equal(payments.rowCount,1);
    assert.equal(payments.rows[0].status,'refunded');
    assert.equal(refunds.rowCount,1);
    assert.equal(Number(refunds.rows[0].amount),100);
});
await check(15,'Out-of-order and duplicate attendance',async()=>{
    const id=uid+'-attendance';
    const event={
        eventId:uid+'-event2',
        candidateId:id,
        centre:'D1',shift:'1',
        status:'present',
        sequence:2,
        recordedAt:new Date().toISOString()
    };
    await api(2,'/attendance/sync',{events:[event]});
    await api(2,'/attendance/sync',{
        events:[
            event,
            {
                ...event,eventId:uid+'-event1',
                sequence:1,status:'absent'
            }
        ]
    });
    const row=await pool.query(
        'SELECT status,sequence FROM scoring.attendance WHERE candidate_id=$1',
        [id]
    );
    assert.equal(row.rows[0].status,'present');
    assert.equal(Number(row.rows[0].sequence),2);
});
await check(16,'Corrupt sheet isolation',async()=>{
    const id=uid+'-corrupt';
    await api(2,'/upload/part',{
        id,part:0,data:['INVALID']
    });
    const finish=await api(2,'/upload/finish',{
        id,parts:1,shift:'1'
    });
    assert.equal(finish.status,'manual_review');
    const row=await pool.query(
        'SELECT * FROM scoring.manual_review WHERE id=$1',
        [id]
    );
    assert.equal(row.rowCount,1);
    await api(2,'/review/resolve',{
        id,answers:Array(150).fill('A')
    });
});
await check(17,'Old and new event compatibility',async()=>{
    assert.deepEqual(
        decodeScoreEvent({id:cid,version}),
        decodeScoreEvent({
            schemaVersion:2,
            payload:{
                candidateId:cid,keyVersion:version
            }
        })
    );
    await api(2,'/upload/part',{
        id:cid,part:0,data:Array(150).fill('A')
    });
    await api(2,'/upload/finish',{
        id:cid,parts:1,shift:'1'
    });
    await wait(async()=>{
        const r=await pool.query(
            'SELECT * FROM scoring.marks WHERE id=$1 AND version=$2',
            [cid,version]
        );
        return r.rowCount===1;
    });
    const row=await pool.query(
        'SELECT raw FROM scoring.marks WHERE id=$1 AND version=$2',
        [cid,version]
    );
    assert.equal(Number(row.rows[0].raw),150);
});
await check(12,'Scheduled result visibility',async()=>{
    const v=uid+'-scheduled';
    const release=new Date(Date.now()+8000);
    await pool.query(`
        INSERT INTO scoring.result_read_model
        (version,candidate_id,data,release_at)
        VALUES($1,$2,$3,$4)
    `,[v,cid,JSON.stringify({
        id:cid,raw:150,normalized:150
    }),release]);
    const before=await request(
        4,'/me/results/'+v,ct
    );
    assert.equal(before.status,404);
    await sleep(8500);
    const after=await request(
        4,'/me/results/'+v,ct
    );
    assert.equal(after.status,200);
    assert.equal(after.data.raw,150);
});
await check(13,'Notification simulator idempotency and SMS drops',async()=>{
    const internal=process.env.DEMO_TOKEN!;
    let dropped=0;
    for(let i=0;i<100;i++){
        const id=uid+'-sms-'+i;
        await api(3,'/notify/send',{
            id,channel:'sms'
        },internal);
        const receipt=await api(
            3,'/notify/status',{id},internal
        );
        if(!receipt.delivered){
            dropped++;
            await api(3,'/notify/send',{
                id:id+'-wa',channel:'whatsapp'
            },internal);
            let fallback:any={delivered:false};
            for(let attempt=0;attempt<8;attempt++){
                await sleep(500);
                fallback=await api(
                    3,'/notify/status',
                    {id:id+'-wa'},internal
                );
                if(fallback.delivered) break;
            }
            assert.equal(
                fallback.delivered,
                true,
                'WhatsApp fallback receipt not delivered'
            );
        }
    }
    console.log('Simulated SMS drops:',dropped);
});
await check(18,'Merit snapshot reconstruction',async()=>{
    const v=uid+'-rebuild';
    const now=new Date().toISOString();
    const data=[{
        id:cid,raw:150,normalized:150,
        wrong:0,rank:1,shift:'1'
    }];
    await pool.query(`
        INSERT INTO scoring.event_history
        (event_id,event_type,schema_version,payload)
        VALUES($1,'ResultsPublished',1,$2)
    `,[uid+'-history',JSON.stringify({
        version:v,results:data,
        releaseAt:now,
        publishedAt:now,
        reason:'Integration recovery test'
    })]);
    await api(2,'/merit/rebuild',{version:v});
    const p=await pool.query(
        'SELECT data FROM scoring.publications WHERE version=$1',
        [v]
    );
    assert.deepEqual(p.rows[0].data,data);
    const r=await pool.query(
        'SELECT data FROM scoring.result_read_model WHERE version=$1 AND candidate_id=$2',
        [v,cid]
    );
    assert.deepEqual(r.rows[0].data,data[0]);
});
}finally{
    console.table(results);
    console.log(JSON.stringify({
        passed:results.filter(x=>x.status==='PASS').length,
        failed:results.filter(x=>x.status==='FAIL').length,
        total:results.length
    }));
    await pool.end();
    if(results.some(x=>x.status==='FAIL')){
        process.exitCode=1;
    }
}
