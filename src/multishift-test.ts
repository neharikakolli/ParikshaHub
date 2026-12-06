import pg from 'pg';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
const pool = new pg.Pool({
    connectionString:process.env.DATABASE_URL
});
async function main(){
    const login = await fetch(
        'http://application:3000/auth/login',
        {
            method:'POST',
            headers:{'Content-Type':'application/json'},
            body:JSON.stringify({
                email:'admin@parikshahub.com',
                password:process.env.ADMIN_PASSWORD
            })
        }
    );
    const auth = await login.json();
    assert(login.ok && auth.token);
    async function post(path:string,body:any){
        const response = await fetch(
            'http://scoring:3000'+path,
            {
                method:'POST',
                headers:{
                    'Content-Type':'application/json',
                    Authorization:'Bearer '+auth.token
                },
                body:JSON.stringify(body)
            }
        );
        const result = await response.json();
        assert(response.ok,
            path+': '+JSON.stringify(result));
        return result;
    }
    const prefix = 'multishift-'+randomUUID();
    const fixtures = [
        {shift:'1',answers:['A','A','A','A']},
        {shift:'1',answers:['B','B','B','B']},
        {shift:'1',answers:['C','C','C','C']},
        {shift:'2',answers:['A','A','A','A']},
        {shift:'2',answers:['A','A','B','B']},
        {shift:'2',answers:['B','B','B','B']}
    ];
    for(let i=0;i<fixtures.length;i++){
        const id=prefix+'-'+i;
        const f=fixtures[i];
        await post('/upload/part',{
            id,shift:f.shift,part:0,
            data:f.answers
        });
        await post('/upload/finish',{
            id,shift:f.shift,parts:1
        });
    }
    console.log('PASS: Six multi-shift sheets uploaded');
    const shifts = await pool.query(
        'SELECT DISTINCT shift FROM scoring.sheets'
    );
    const originalKey:any={};
    const revisedKey:any={};
    for(const row of shifts.rows){
        const shift=String(row.shift);
        originalKey[shift]=[
            ['A'],['A'],['A'],['A']
        ];
        revisedKey[shift]=shift==='1'
            ? [['B'],['B'],['B'],null]
            : originalKey[shift];
    }
    const original=prefix+'-original';
    const revised=prefix+'-revised';
    async function publish(
        version:string,key:any,reason:string
    ){
        await post('/keys',{version,key});
        for(let i=0;i<60;i++){
            const pending=await pool.query(`
                SELECT COUNT(*)::int AS total
                FROM scoring.sheets s
                WHERE NOT EXISTS(
                    SELECT 1 FROM scoring.marks m
                    WHERE m.id=s.id AND m.version=$1
                )
            `,[version]);
            if(pending.rows[0].total===0){
                const result=await post('/publish',{
                    version,reason
                });
                console.log('Published:',result);
                return;
            }
            await new Promise(r=>setTimeout(r,2000));
        }
        throw Error('Scoring incomplete: '+version);
    }
    await publish(
        original,originalKey,
        'Multi-shift baseline'
    );
    const old=await pool.query(`
        SELECT data FROM scoring.publications
        WHERE version=$1
    `,[original]);
    const snapshot=JSON.stringify(old.rows[0].data);
    await publish(
        revised,revisedKey,
        'Shift 1 answer key correction'
    );
    const comparison=await pool.query(`
        SELECT
            a.candidate_id,
            a.shift,
            a.raw AS old_raw,
            b.raw AS new_raw,
            a.normalized AS old_normalized,
            b.normalized AS new_normalized,
            a.merit_rank AS old_rank,
            b.merit_rank AS new_rank
        FROM scoring.mark_trace a
        JOIN scoring.mark_trace b
          ON a.candidate_id=b.candidate_id
        WHERE a.version=$1 AND b.version=$2
        AND a.candidate_id LIKE $3
        ORDER BY a.candidate_id
    `,[original,revised,prefix+'%']);
    console.table(comparison.rows);
    assert.equal(comparison.rowCount,6);
    assert(comparison.rows.some(
        r=>r.old_rank!==r.new_rank
    ));
    assert(comparison.rows.some(
        r=>r.shift==='2' &&
        Number(r.old_normalized)!==
        Number(r.new_normalized)
    ));
    const preserved=await pool.query(`
        SELECT data FROM scoring.publications
        WHERE version=$1
    `,[original]);
    assert.equal(
        JSON.stringify(preserved.rows[0].data),
        snapshot
    );
    const audit=await pool.query(`
        SELECT revision,version,previous_version,
               reason,normalization
        FROM scoring.publication_audit
        WHERE version IN ($1,$2)
        ORDER BY revision
    `,[original,revised]);
    assert.equal(audit.rowCount,2);
    assert.equal(
        audit.rows[1].previous_version,original
    );
    console.log(JSON.stringify(audit.rows,null,2));
    console.log('PASS: Actual worker rescoring');
    console.log('PASS: Multi-shift republication');
    console.log('PASS: Merit rank changes');
    console.log('PASS: Original publication preserved');
    console.log('PASS: Revision audit chain');
}
main().catch(e=>{
    console.error(e);
    process.exitCode=1;
}).finally(()=>pool.end());
