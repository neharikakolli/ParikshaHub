import assert from 'node:assert/strict';
import pg from 'pg';
const pool=new pg.Pool({
    connectionString:process.env.DATABASE_URL
});
const version=process.env.TEST_VERSION!;
const mode=process.env.CHECK_MODE;
const sleep=(ms:number)=>new Promise(r=>setTimeout(r,ms));
async function main(){
    if(mode==='correct'){
        const source=await pool.query(`
            SELECT p.version,p.data,a.normalization
            FROM scoring.publications p
            JOIN scoring.publication_audit a
              ON a.version=p.version
            WHERE p.release_at<=NOW()
            AND (
                SELECT COUNT(*)
                FROM jsonb_object_keys(
                    a.normalization->'shifts'
                )
            )>=2
            ORDER BY a.revision DESC LIMIT 1
        `);
        assert(source.rowCount,
            'Multi-shift publication required');
        const old=source.rows[0];
        const shift=Object.keys(
            old.normalization.shifts
        ).find(s=>
            old.normalization.shifts[s].sd>0
        );
        assert(shift,'Nonzero shift variance required');
        const stats=old.normalization.shifts[shift];
        const login=await fetch(
            'http://application:3000/auth/login',{
                method:'POST',
                headers:{'Content-Type':'application/json'},
                body:JSON.stringify({
                    email:'admin@parikshahub.com',
                    password:process.env.ADMIN_PASSWORD
                })
            }
        );
        assert(login.ok);
        const session=await login.json();
        const r=await fetch(
            'http://scoring:3000/normalization/correct',{
                method:'POST',
                headers:{
                    'Content-Type':'application/json',
                    Authorization:'Bearer '+session.token
                },
                body:JSON.stringify({
                    previousVersion:old.version,
                    version,
                    reason:'Demo shift statistics correction',
                    corrections:{
                        [shift]:{
                            mean:stats.mean-1000,
                            sd:stats.sd
                        }
                    }
                })
            }
        );
        const body=await r.text();
        assert(r.ok,body);
        const updated=(await pool.query(`
            SELECT data FROM scoring.publications
            WHERE version=$1
        `,[version])).rows[0].data;
        assert.equal(updated.length,old.data.length);
        for(const row of updated){
            const before=old.data.find(
                (x:any)=>x.id===row.id
            );
            assert.equal(row.raw,before.raw);
            assert.equal(row.wrong,before.wrong);
        }
        assert(updated.some((r:any)=>
            r.rank!==old.data.find(
                (x:any)=>x.id===r.id
            ).rank
        ));
        const original=(await pool.query(`
            SELECT data FROM scoring.publications
            WHERE version=$1
        `,[old.version])).rows[0].data;
        assert.deepEqual(original,old.data);
        console.log('PASS: Raw marks unchanged');
        console.log('PASS: Merit ranks corrected');
        console.log('PASS: Original publication preserved');
        for(let i=0;i<180;i++){
            const pending=await pool.query(`
                SELECT COUNT(*)::int AS n
                FROM scoring.notifications
                WHERE version=$1
                AND channel='department'
                AND attempts>0
            `,[version]);
            if(pending.rows[0].n>0){
                console.log(
                    'PASS: Department outage recorded'
                );
                return;
            }
            await sleep(1000);
        }
        throw Error('Department retry not observed');
    }
    for(let i=0;i<180;i++){
        const delivered=await pool.query(`
            SELECT COUNT(*)::int AS n
            FROM scoring.notifications n
            JOIN simulator.deliveries d ON d.id=n.id
            WHERE n.version=$1
            AND n.channel='department'
            AND n.status='delivered'
            AND d.delivered=true
        `,[version]);
        if(delivered.rows[0].n===40){
            console.log('PASS: All 40 departments notified');
            console.log('SCENARIO 14 PASSED');
            return;
        }
        await sleep(1000);
    }
    throw Error('Department recovery timeout');
}
main().catch(e=>{
    console.error(e);
    process.exitCode=1;
}).finally(()=>pool.end());