import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import pg from 'pg';
const pool=new pg.Pool({
    connectionString:process.env.DATABASE_URL
});
const prefix='sms-test-'+randomUUID();
const hash=(s:string)=>
    createHash('sha256').update(s).digest('hex');
const sleep=(ms:number)=>
    new Promise(r=>setTimeout(r,ms));
async function send(id:string,channel='sms'){
    const r=await fetch(
        'http://simulator:3000/notify/send',{
            method:'POST',
            headers:{
                'Content-Type':'application/json',
                Authorization:'Bearer '+process.env.DEMO_TOKEN
            },
            body:JSON.stringify({id,channel})
        }
    );
    return {
        status:r.status,
        ok:r.ok,
        text:await r.text()
    };
}
async function main(){
    // 1. RATE LIMIT VERIFICATION
    await sleep(1100);
    const start=performance.now();
    const burst=await Promise.all(
        Array.from({length:200},(_,i)=>
            send(prefix+'-burst-'+i)
        )
    );
    const elapsed=performance.now()-start;
    const accepted=burst.filter(r=>r.ok).length;
    const limited=burst.filter(r=>
        !r.ok && /rate limit/i.test(r.text)
    ).length;
    assert(limited>0,'Rate limit not exercised');
    console.log('Burst requests: 200');
    console.log('Accepted: '+accepted);
    console.log('Rate limited: '+limited);
    console.log('Elapsed ms: '+elapsed.toFixed(2));
    if(elapsed<1000){
        assert(accepted<=100);
    }
    console.log('PASS: SMS rate limiter exercised');
    await sleep(1100);
    // 2. CONCURRENT DEDUPLICATION
    const duplicateId=prefix+'-duplicate';
    const duplicateRequests=await Promise.all(
        Array.from({length:20},()=>
            send(duplicateId)
        )
    );
    assert(duplicateRequests.every(r=>r.ok));
    const deliveries=await pool.query(`
        SELECT COUNT(*)::int AS n
        FROM simulator.deliveries
        WHERE id=$1
    `,[duplicateId]);
    assert.equal(deliveries.rows[0].n,1);
    console.log('PASS: 20 concurrent duplicate requests');
    console.log('PASS: Exactly one simulator delivery record');
    // 3. AUTOMATIC WHATSAPP FALLBACK
    const version=prefix+'-fallback';
    const candidates=[];
    for(let i=0;candidates.length<5;i++){
        const candidate=prefix+'-candidate-'+i;
        const id=hash(JSON.stringify([
            candidate,version,'sms'
        ]));
        if(parseInt(hash(id).slice(0,8),16)%100<2){
            candidates.push(candidate);
            await pool.query(`
                INSERT INTO scoring.notifications
                (id,candidate_id,version,channel)
                VALUES($1,$2,$3,'sms')
                ON CONFLICT DO NOTHING
            `,[id,candidate,version]);
        }
    }
    let completed=false;
    for(let i=0;i<180;i++){
        const result=await pool.query(`
            SELECT candidate_id,channel,status
            FROM scoring.notifications
            WHERE version=$1
        `,[version]);
        const rows=result.rows;
        completed=candidates.every(candidate=>
            rows.some(r=>
                r.candidate_id===candidate &&
                r.channel==='sms' &&
                r.status==='fallback'
            ) &&
            rows.some(r=>
                r.candidate_id===candidate &&
                r.channel==='whatsapp' &&
                r.status==='delivered'
            )
        );
        if(completed){
            assert.equal(rows.length,10);
            const verified=await pool.query(`
                SELECT COUNT(*)::int AS n
                FROM scoring.notifications n
                JOIN simulator.deliveries d
                  ON d.id=n.id
                WHERE n.version=$1
                AND n.channel='whatsapp'
                AND n.status='delivered'
                AND d.delivered=true
            `,[version]);
            assert.equal(verified.rows[0].n,5);
            console.log('PASS: Five silent SMS failures');
            console.log('PASS: Five automatic WhatsApp deliveries');
            console.log('PASS: No duplicate channel records');
            break;
        }
        await sleep(1000);
    }
    assert(completed,'Automatic fallback timeout');
    console.log('SCENARIO 13 PASSED');
}
main().catch(e=>{
    console.error(e);
    process.exitCode=1;
}).finally(()=>pool.end());