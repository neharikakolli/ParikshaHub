import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {S3Client,GetObjectCommand} from '@aws-sdk/client-s3';
import {score} from './core.js';
import {selectShiftKey} from './revision-routes.js';
const pool=new pg.Pool({
    connectionString:process.env.DATABASE_URL
});
const s3=new S3Client({
    region:'us-east-1',
    endpoint:process.env.S3_ENDPOINT,
    forcePathStyle:true,
    credentials:{
        accessKeyId:'demoaccess',
        secretAccessKey:'demopassword'
    }
});
async function post(service:string,path:string,body:any,token:string){
    const r=await fetch(
        'http://'+service+':3000'+path,{
            method:'POST',
            headers:{
                'Content-Type':'application/json',
                Authorization:'Bearer '+token
            },
            body:JSON.stringify(body)
        }
    );
    const text=await r.text();
    assert(r.ok,path+': '+text);
    return JSON.parse(text);
}
async function main(){
    const email=randomUUID()+'@example.test';
    const password=randomUUID();
    await post('application','/auth/register',{
        email,password
    },'');
    const login=await post(
        'application','/auth/login',{
            email,password
        },''
    );
    const id=login.user.id;
    const gateway='concurrent-'+randomUUID();
    // INVARIANT 1
    await Promise.all(
        Array.from({length:20},()=>
            post('simulator','/payment',{
                id,gateway,timeout:true
            },login.token)
        )
    );
    await Promise.all(
        Array.from({length:20},()=>
            post('application','/payment/callback',{
                id,gateway,status:'success'
            },process.env.DEMO_TOKEN!)
        )
    );
    const charges=await pool.query(`
        SELECT * FROM simulator.charges
        WHERE id=$1
    `,[id]);
    const payments=await pool.query(`
        SELECT * FROM application.payments
        WHERE id=$1
    `,[id]);
    assert.equal(charges.rowCount,1);
    assert.equal(payments.rowCount,1);
    assert.equal(Number(charges.rows[0].amount),500);
    console.log('PASS: 20 concurrent payment requests');
    console.log('PASS: 20 concurrent payment callbacks');
    console.log('PASS: Exactly one charge and payment');
    // INVARIANT 5
    const traces=await pool.query(`
        SELECT
            t.version,t.candidate_id,
            t.sheet_object_key,t.key_version,
            t.shift,t.raw,t.wrong,t.normalized,
            t.merit_rank,
            k.data AS answer_key,
            a.normalization,
            a.revision,
            s.answers
        FROM scoring.mark_trace t
        JOIN scoring.keys k
          ON k.version=t.key_version
        JOIN scoring.publication_audit a
          ON a.version=t.version
        JOIN scoring.sheets s
          ON s.id=t.candidate_id
        ORDER BY t.version,t.candidate_id
    `);
    assert(traces.rowCount>0);
    const count=await pool.query(`
        SELECT COUNT(*)::int AS n
        FROM scoring.mark_trace
    `);
    assert.equal(
        traces.rowCount,
        count.rows[0].n,
        'Missing provenance links'
    );
    const objects=new Map<string,any>();
    for(const row of traces.rows){
        assert(row.sheet_object_key);
        assert(row.key_version);
        assert(row.revision);
        if(!objects.has(row.sheet_object_key)){
            const object=await s3.send(
                new GetObjectCommand({
                    Bucket:'exam',
                    Key:row.sheet_object_key
                })
            );
            const body=await object.Body!.transformToString();
            objects.set(
                row.sheet_object_key,
                JSON.parse(body)
            );
        }
        const answers=objects.get(
            row.sheet_object_key
        );
        assert.deepEqual(answers,row.answers);
        const key=selectShiftKey(
            row.answer_key,row.shift
        );
        const expected=score(answers,key);
        assert.equal(expected.raw,Number(row.raw));
        assert.equal(expected.wrong,Number(row.wrong));
        const overall=row.normalization.overall;
        const shift=row.normalization.shifts[
            String(row.shift)
        ];
        assert(shift);
        const normalized=shift.sd===0
            ? overall.mean
            : ((Number(row.raw)-shift.mean)/shift.sd)
                *overall.sd+overall.mean;
        assert.equal(
            Number(normalized.toFixed(2)),
            Number(row.normalized)
        );
    }
    console.log('PASS: '+objects.size+' stored answer-sheet objects');
    console.log('PASS: '+traces.rowCount+' publication trace records');
    console.log('PASS: Answer-key versions verified');
    console.log('PASS: Raw marks independently recomputed');
    console.log('PASS: Normalization revisions verified');
    console.log('FINAL INVARIANT CHECKS PASSED');
}
main().catch(e=>{
    console.error(e);
    process.exitCode=1;
}).finally(async()=>{
    s3.destroy();
    await pool.end();
});