import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {Queue} from 'bullmq';
import IORedis from 'ioredis';
const pool=new pg.Pool({
    connectionString:process.env.DATABASE_URL
});
const redis=new IORedis(
    process.env.REDIS_URL!,
    {maxRetriesPerRequest:null}
);
const queue=new Queue('cards',{connection:redis});
const prefix='target-'+randomUUID();
const sleep=(ms:number)=>
    new Promise(r=>setTimeout(r,ms));
async function call(
    service:string,path:string,
    body?:any,token?:string
){
    const response=await fetch(
        'http://'+service+':3000'+path,
        {
            method:body===undefined?'GET':'POST',
            headers:{
                'Content-Type':'application/json',
                ...(token?{
                    Authorization:'Bearer '+token
                }:{})
            },
            ...(body===undefined?{}:{
                body:JSON.stringify(body)
            })
        }
    );
    const text=await response.text();
    assert(response.ok,
        service+path+' '+response.status+' '+text
    );
    return JSON.parse(text);
}
async function candidate(){
    const email=randomUUID()+'@example.test';
    const password=randomUUID();
    await call('application','/auth/register',{
        email,password
    });
    const session=await call(
        'application','/auth/login',{
            email,password
        }
    );
    const result=await pool.query(
        'SELECT id FROM application.users WHERE email=$1',
        [email]
    );
    return {
        id:result.rows[0].id,
        token:session.token
    };
}
async function until(
    fn:()=>Promise<any>,
    description:string,
    attempts=180
){
    for(let i=0;i<attempts;i++){
        const value=await fn();
        if(value)return value;
        await sleep(1000);
    }
    throw Error('Timeout: '+description);
}
async function main(){
    const admin=await call(
        'application','/auth/login',{
            email:'admin@parikshahub.com',
            password:process.env.ADMIN_PASSWORD
        }
    );
    const token=admin.token;
    const user=await candidate();
    const mode=process.env.CHECK_MODE;
    // ==================================
    // SCENARIO 5: PHOTO PRIORITY
    // ==================================
    if(mode==='photo'){
        const candidates=[
            {
                id:user.id,
                time:0,
                prefs:['A','B','C'],
                accessible:false,
                scribe:false
            },
            ...Array.from({length:300},(_,i)=>({
                id:prefix+'-'+i,
                time:i+1,
                prefs:['A','B','C'],
                accessible:false,
                scribe:false
            }))
        ];
        await call('allocation','/allocate/shifts',{
            candidates,
            centres:[{
                id:prefix+'-centre',
                district:'A',
                capacity:400,
                accessible:true,
                scribes:400
            }]
        },token);
        const photo=
            'data:image/png;base64,'+
            'iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB'+
            'CAQAAAC1HAwCAAAAC0lEQVR42mP8'+
            '/x8AAwMCAO+jRZkAAAAASUVORK5CYII=';
        const changed=await call(
            'allocation','/me/photo',
            {photo},user.token
        );
        const job=await until(async()=>{
            const jobs=await queue.getJobs(
                ['prioritized','waiting'],
                0,2000
            );
            return jobs.find(j=>
                j.data.id===user.id &&
                Number(j.data.revision)===
                    Number(changed.revision)
            );
        },'Photo priority job');
        assert.equal(job.opts.priority,1);
        const bulk=await until(async()=>{
            const jobs=await queue.getJobs(
                ['prioritized','waiting'],
                0,2000
            );
            return jobs.filter(j=>
                String(j.data.id).startsWith(prefix)
            ).length>=100;
        },'Bulk queue');
        assert(bulk);
        const jobs=await queue.getJobs(
            ['prioritized','waiting'],
            0,2000
        );
        const bulkJobs=jobs.filter(j=>
            String(j.data.id).startsWith(prefix)
        );
        assert(bulkJobs.every(j=>
            Number(j.opts.priority)>1
        ));
        console.log('PASS: Photo job priority = 1');
        console.log('PASS: Bulk jobs have lower priority');
        console.log(JSON.stringify({
            id:user.id,
            token:user.token,
            revision:changed.revision,
            prefix
        }));
        return;
    }
    // ==================================
    // SCENARIOS 8 AND 9
    // ==================================
    const bad=prefix+'-unreadable';
    const good1=prefix+'-valid1';
    const good2=prefix+'-valid2';
    const version=prefix+'-key';
    await call('scoring','/review/flag',{
        id:bad,
        shift:'1',
        reason:'Unreadable sheet'
    },token);
    for(const id of [good1,good2]){
        await call('scoring','/upload/part',{
            id,
            part:0,
            data:Array(150).fill('A')
        },token);
        await call('scoring','/upload/finish',{
            id,
            shift:'1',
            parts:1
        },token);
    }
    await call('scoring','/keys',{
        version,
        key:Array(150).fill('A')
    },token);
    await until(async()=>{
        const result=await pool.query(`
            SELECT id,raw
            FROM scoring.marks
            WHERE version=$1
            AND id=ANY($2::text[])
        `,[version,[good1,good2]]);
        return result.rows.length===2;
    },'Valid sheets scored');
    const pending=await pool.query(`
        SELECT status
        FROM scoring.manual_review
        WHERE id=$1
    `,[bad]);
    assert.equal(pending.rows[0].status,'pending');
    const unreadable=await pool.query(`
        SELECT COUNT(*)::int AS n
        FROM scoring.marks
        WHERE id=$1 AND version=$2
    `,[bad,version]);
    assert.equal(unreadable.rows[0].n,0);
    console.log('PASS: Both valid sheets scored');
    console.log('PASS: Unreadable sheet remains pending');
    console.log('PASS: Manual review did not block scoring');
    await call('scoring','/review/resolve',{
        id:bad,
        answers:Array(150).fill('A')
    },token);
    await until(async()=>{
        const result=await pool.query(`
            SELECT id FROM scoring.marks
            WHERE version=$1 AND id=$2
        `,[version,bad]);
        return result.rowCount===1;
    },'Resolved sheet scored');
    console.log('SCENARIO 8 PASSED');
    // ==================================
    // SCENARIO 9: CONCURRENT REFUNDS
    // ==================================
    const requests=await Promise.all(
        Array.from({length:20},()=>
            call('scoring','/objections',{
                version,
                question:1,
                reason:'Concurrent payment test'
            },user.token)
        )
    );
    const ids=new Set(requests.map(r=>r.id));
    assert.equal(ids.size,1);
    const objectionId=requests[0].id;
    assert(objectionId);
    const decisions=await Promise.all(
        Array.from({length:20},()=>
            call('scoring','/objections/decide',{
                id:objectionId,
                upheld:true
            },token)
        )
    );
    assert.equal(decisions.length,20);
    const refunds=await pool.query(`
        SELECT COUNT(*)::int AS n,
               COALESCE(SUM(amount),0)::int AS amount
        FROM scoring.refunds
        WHERE objection_id=$1
    `,[objectionId]);
    assert.equal(refunds.rows[0].n,1);
    assert.equal(refunds.rows[0].amount,100);
    const payments=await pool.query(`
        SELECT COUNT(*)::int AS n,
               COALESCE(SUM(amount),0)::int AS amount
        FROM scoring.objection_payments
        WHERE objection_id=$1
    `,[objectionId]);
    assert.equal(payments.rows[0].n,1);
    assert.equal(payments.rows[0].amount,100);
    console.log('PASS: 20 concurrent objection requests');
    console.log('PASS: Exactly one payment of INR 100');
    console.log('PASS: 20 concurrent refund requests');
    console.log('PASS: Exactly one refund of INR 100');
    console.log('SCENARIO 9 PASSED');
}
main().catch(e=>{
    console.error(e);
    process.exitCode=1;
}).finally(async()=>{
    await queue.close();
    await redis.quit();
    await pool.end();
});