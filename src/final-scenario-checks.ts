import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
const pool=new pg.Pool({
    connectionString:process.env.DATABASE_URL
});
const prefix='final-'+randomUUID();
const sleep=(ms:number)=>new Promise(r=>setTimeout(r,ms));
let token='';
const results:any[]=[];
async function request(
    service:string,path:string,
    body?:any,t=token
){
    const r=await fetch(
        'http://'+service+':3000'+path,{
            method:body===undefined?'GET':'POST',
            headers:{
                'Content-Type':'application/json',
                Authorization:'Bearer '+t
            },
            ...(body===undefined?{}:{
                body:JSON.stringify(body)
            }),
            signal:AbortSignal.timeout(30000)
        }
    );
    return {status:r.status,data:await r.json()};
}
async function api(
    service:string,path:string,
    body?:any,t=token
){
    const r=await request(service,path,body,t);
    assert(r.status>=200 && r.status<300,
        path+': '+JSON.stringify(r.data));
    return r.data;
}
async function wait(
    fn:()=>Promise<boolean>,label:string
){
    for(let i=0;i<180;i++){
        if(await fn())return;
        await sleep(1000);
    }
    throw Error('Timeout: '+label);
}
async function candidate(){
    const email=randomUUID()+'@example.test';
    const password=randomUUID();
    await api('application','/auth/register',{
        email,password
    });
    const login=await api(
        'application','/auth/login',{email,password}
    );
    return {
        id:login.user.id,
        token:login.token
    };
}
async function upload(
    id:string,shift:string,answers:any[]
){
    await api('scoring','/upload/part',{
        id,part:0,data:answers
    });
    return api('scoring','/upload/finish',{
        id,shift,parts:1
    });
}
async function check(
    n:number,fn:()=>Promise<void>
){
    try{
        await fn();
        results.push({scenario:n,status:'PASS'});
        console.log('SCENARIO '+n+' PASSED');
    }catch(e){
        results.push({
            scenario:n,status:'FAIL',
            error:String(e)
        });
        console.error('SCENARIO '+n+' FAILED',e);
    }
}
async function complete(version:string){
    await wait(async()=>{
        const r=await pool.query(`
            SELECT COUNT(*)::int AS n
            FROM scoring.sheets s
            WHERE NOT EXISTS(
                SELECT 1 FROM scoring.marks m
                WHERE m.id=s.id AND m.version=$1
            )
        `,[version]);
        return r.rows[0].n===0;
    },'Scoring '+version);
}
async function main(){
    const admin=await api(
        'application','/auth/login',{
            email:'admin@parikshahub.com',
            password:process.env.ADMIN_PASSWORD
        }
    );
    token=admin.token;
    const users=await Promise.all(
        Array.from({length:6},()=>candidate())
    );
    const fixtures=[
        ['A','A','A','A'],
        ['B','B','B','B'],
        ['C','C','C','C'],
        ['A','A','A','A'],
        ['A','A','B','B'],
        ['B','B','B','B']
    ];
    for(let i=0;i<6;i++){
        await upload(
            users[i].id,
            i<3?'1':'2',
            fixtures[i]
        );
    }
    const original=prefix+'-original';
    const revised=prefix+'-revised';
    const oldKey:any={};
    const newKey:any={};
    const shifts=await pool.query(
        'SELECT DISTINCT shift FROM scoring.sheets'
    );
    for(const row of shifts.rows){
        const shift=String(row.shift);
        oldKey[shift]=[
            ['A'],['A'],['A'],['A']
        ];
        newKey[shift]=shift==='1'
            ? [['B'],['B'],['B'],null]
            : oldKey[shift];
    }
    let published=false;
    // SCENARIO 10
    await check(10,async()=>{
        await api('scoring','/keys',{
            version:original,key:oldKey
        });
        await complete(original);
        await api('scoring','/publish',{
            version:original,
            reason:'Original combined verification'
        });
        await api('scoring','/keys',{
            version:revised,key:newKey
        });
        await complete(revised);
        await api('scoring','/publish',{
            version:revised,
            reason:'Three revised answers and one dropped'
        });
        published=true;
        const trace=await pool.query(`
            SELECT a.candidate_id,a.shift,
                   a.raw AS old_raw,
                   b.raw AS new_raw,
                   a.normalized AS old_norm,
                   b.normalized AS new_norm,
                   a.merit_rank AS old_rank,
                   b.merit_rank AS new_rank
            FROM scoring.mark_trace a
            JOIN scoring.mark_trace b
              ON a.candidate_id=b.candidate_id
            WHERE a.version=$1 AND b.version=$2
            AND a.candidate_id=ANY($3::text[])
        `,[original,revised,users.map(u=>u.id)]);
        assert.equal(trace.rowCount,6);
        assert(trace.rows.some(r=>
            Number(r.old_raw)!==Number(r.new_raw)
        ));
        assert(trace.rows.some(r=>
            r.shift==='2' &&
            Number(r.old_raw)===Number(r.new_raw) &&
            Number(r.old_norm)!==Number(r.new_norm)
        ));
        for(const user of users){
            const explanation=await api(
                'scoring',
                '/me/changes/'+original+'/'+revised,
                undefined,user.token
            );
            const row=trace.rows.find(
                r=>r.candidate_id===user.id
            );
            assert.equal(
                explanation.previousRaw,
                Number(row.old_raw)
            );
            assert.equal(
                explanation.revisedRaw,
                Number(row.new_raw)
            );
            assert.equal(
                Number(explanation.revisedNormalized),
                Number(row.new_norm)
            );
            assert.equal(
                Number(explanation.revisedRank),
                Number(row.new_rank)
            );
            assert(explanation.correctionReason);
            assert(explanation.explanation);
        }
        console.log('PASS: Actual revised key rescoring');
        console.log('PASS: Cross-shift normalization');
        console.log('PASS: Six candidate explanations');
    });
    // SCENARIO 12
    await check(12,async()=>{
        const version=prefix+'-scheduled';
        await api('scoring','/keys',{
            version,key:oldKey
        });
        await complete(version);
        const releaseAt=new Date(
            Date.now()+15000
        ).toISOString();
        await api('scoring','/publish',{
            version,releaseAt,
            reason:'Simultaneous scheduled release'
        });
        const lookup=()=>Promise.all(
            users.map(u=>request(
                'results','/me/results/'+version,
                undefined,u.token
            ))
        );
        const before=await lookup();
        assert(before.every(r=>r.status===404));
        const times=await pool.query(`
            SELECT COUNT(DISTINCT release_at)::int AS n
            FROM scoring.result_read_model
            WHERE version=$1
        `,[version]);
        assert.equal(times.rows[0].n,1);
        await sleep(Math.max(
            0,Date.parse(releaseAt)-Date.now()+1000
        ));
        const after=await lookup();
        assert(after.every(r=>r.status===200));
        console.log('PASS: Six candidates blocked before release');
        console.log('PASS: Common release timestamp');
        console.log('PASS: Six candidates visible after release');
    });
    // SCENARIO 18
    await check(18,async()=>{
        assert(published,'Scenario 10 publication required');
        const before=await pool.query(`
            SELECT * FROM scoring.publications
            WHERE version=$1
        `,[revised]);
        assert.equal(before.rowCount,1);
        const indexBefore=await pool.query(`
            SELECT * FROM scoring.result_read_model
            WHERE version=$1
            ORDER BY candidate_id
        `,[revised]);
        const history=await pool.query(`
            SELECT payload FROM scoring.event_history
            WHERE event_type='ResultsPublished'
            AND payload->>'version'=$1
        `,[revised]);
        assert.equal(history.rowCount,1);
        const c=await pool.connect();
        try{
            await c.query('BEGIN');
            await c.query(`
                DELETE FROM scoring.result_read_model
                WHERE version=$1
            `,[revised]);
            await c.query(`
                DELETE FROM scoring.publications
                WHERE version=$1
            `,[revised]);
            await c.query('COMMIT');
        }catch(e){
            await c.query('ROLLBACK');
            throw e;
        }finally{
            c.release();
        }
        try{
            const missing=await request(
                'results','/me/results/'+revised,
                undefined,users[0].token
            );
            assert.equal(missing.status,404);
            const restored=await api(
                'scoring','/merit/rebuild',{
                    version:revised
                }
            );
            assert.equal(restored.restored,true);
            const after=await pool.query(`
                SELECT * FROM scoring.publications
                WHERE version=$1
            `,[revised]);
            const indexAfter=await pool.query(`
                SELECT * FROM scoring.result_read_model
                WHERE version=$1
                ORDER BY candidate_id
            `,[revised]);
            assert.deepEqual(after.rows,before.rows);
            assert.deepEqual(indexAfter.rows,indexBefore.rows);
            console.log('PASS: Actual published list deleted');
            console.log('PASS: Publication restored from history');
            console.log('PASS: Exact merit list and index equality');
        }finally{
            await api('scoring','/merit/rebuild',{
                version:revised
            });
        }
    });
    // SCENARIO 15
    await check(15,async()=>{
        const id=prefix+'-attendance';
        const version=prefix+'-attendance-key';
        const event={
            candidateId:id,
            centre:'D1',
            shift:'1',
            recordedAt:new Date().toISOString()
        };
        try{
            await Promise.all([
                upload(id,'1',Array(150).fill('A')),
                api('scoring','/keys',{
                    version,
                    key:Array(150).fill(['A'])
                }),
                api('scoring','/attendance/sync',{
                    events:[{
                        ...event,
                        eventId:prefix+'-present',
                        sequence:1,status:'present'
                    }]
                }),
                api('scoring','/attendance/sync',{
                    events:[{
                        ...event,
                        eventId:prefix+'-absent',
                        sequence:2,status:'absent'
                    }]
                })
            ]);
            await sleep(5000);
            const attendance=await pool.query(`
                SELECT status,sequence
                FROM scoring.attendance
                WHERE candidate_id=$1
            `,[id]);
            assert.equal(
                attendance.rows[0].status,'absent'
            );
            assert.equal(
                Number(attendance.rows[0].sequence),2
            );
            const marks=await pool.query(`
                SELECT * FROM scoring.marks
                WHERE id=$1
            `,[id]);
            assert.equal(marks.rowCount,0);
            const conflicts=await api(
                'scoring','/attendance/conflicts'
            );
            assert(conflicts.some((r:any)=>r.id===id));
            console.log('PASS: Concurrent attendance and scoring');
            console.log('PASS: Latest absence preserved');
            console.log('PASS: Absent candidate has no marks');
            console.log('PASS: Conflict visible');
        }finally{
            await api('scoring','/attendance/sync',{
                events:[{
                    ...event,
                    eventId:prefix+'-corrected',
                    sequence:3,status:'present'
                }]
            });
        }
        await wait(async()=>{
            const r=await pool.query(`
                SELECT * FROM scoring.marks
                WHERE id=$1 AND version=$2
            `,[id,version]);
            return r.rowCount===1;
        },'Attendance correction rescoring');
        console.log('PASS: Corrected attendance triggers scoring');
    });
    // SCENARIO 16
    await check(16,async()=>{
        const bad=prefix+'-corrupt';
        const good=prefix+'-valid';
        const version=prefix+'-corrupt-key';
        const corrupt=await upload(
            bad,'1',['INVALID']
        );
        assert.equal(corrupt.status,'manual_review');
        try{
            await upload(
                good,'1',Array(150).fill('A')
            );
            await api('scoring','/keys',{
                version,
                key:Array(150).fill(['A'])
            });
            await wait(async()=>{
                const r=await pool.query(`
                    SELECT raw FROM scoring.marks
                    WHERE id=$1 AND version=$2
                `,[good,version]);
                return r.rowCount===1 &&
                    Number(r.rows[0].raw)===150;
            },'Valid sheet after corruption');
            const review=await pool.query(`
                SELECT status,reason
                FROM scoring.manual_review
                WHERE id=$1
            `,[bad]);
            assert.equal(review.rows[0].status,'pending');
            assert.equal(
                review.rows[0].reason,
                'Corrupt answer sheet'
            );
            const pending=await api(
                'scoring','/review/pending'
            );
            assert(pending.some((r:any)=>r.id===bad));
            console.log('PASS: Persistent manual-review record');
            console.log('PASS: Corrupt sheet visible to evaluator');
            console.log('PASS: Subsequent valid sheet scored');
        }finally{
            await api('scoring','/review/resolve',{
                id:bad,answers:Array(150).fill('A')
            });
        }
        await wait(async()=>{
            const r=await pool.query(`
                SELECT * FROM scoring.marks
                WHERE id=$1 AND version=$2
            `,[bad,version]);
            return r.rowCount===1;
        },'Corrupt sheet resolution');
        console.log('PASS: Resolved sheet scored');
    });
    console.table(results);
    if(results.some(r=>r.status==='FAIL')){
        process.exitCode=1;
    }
}
main().catch(e=>{
    console.error(e);
    process.exitCode=1;
}).finally(()=>pool.end());