import pg from 'pg';
const pool = new pg.Pool({
    connectionString: process.env.DATABASE_URL
});
async function main(){
    const checks = [
        {
            name:'Duplicate scored sheets per key',
            sql:`SELECT version,id,COUNT(*)
                 FROM scoring.marks
                 GROUP BY version,id
                 HAVING COUNT(*)>1`
        },
        {
            name:'Duplicate answer sheet IDs',
            sql:`SELECT id,COUNT(*)
                 FROM scoring.sheets
                 GROUP BY id
                 HAVING COUNT(*)>1`
        },
        {
            name:'Duplicate candidate seats',
            sql:`SELECT id,COUNT(*)
                 FROM allocation.seats
                 GROUP BY id
                 HAVING COUNT(*)>1`
        },
        {
            name:'Duplicate notifications',
            sql:`SELECT candidate_id,version,channel,COUNT(*)
                 FROM scoring.notifications
                 GROUP BY candidate_id,version,channel
                 HAVING COUNT(*)>1`
        },
        {
            name:'Duplicate publication revisions',
            sql:`SELECT revision,COUNT(*)
                 FROM scoring.publication_audit
                 GROUP BY revision
                 HAVING COUNT(*)>1`
        },
        {
            name:'Absent candidates with marks',
            sql:`SELECT m.id,m.version
                 FROM scoring.marks m
                 JOIN scoring.attendance a
                 ON a.candidate_id=m.id
                 WHERE a.status='absent'`
        },
        {
            name:'Publication audit without publication',
            sql:`SELECT a.version
                 FROM scoring.publication_audit a
                 LEFT JOIN scoring.publications p
                 ON p.version=a.version
                 WHERE p.version IS NULL`
        },
        {
            name:'Mark trace without source sheet',
            sql:`SELECT t.version,t.candidate_id
                 FROM scoring.mark_trace t
                 LEFT JOIN scoring.sheets s
                 ON s.id=t.candidate_id
                 WHERE s.id IS NULL`
        }
    ];
    let failures=0;
    for(const check of checks){
        try {
            const result=await pool.query(check.sql);
            console.log(JSON.stringify({
                check:check.name,
                violations:result.rowCount,
                status:result.rowCount===0?'PASS':'FAIL'
            }));
            if(result.rowCount){
                failures++;
                console.table(result.rows.slice(0,10));
            }
        } catch(e:any){
            failures++;
            console.log(JSON.stringify({
                check:check.name,
                status:'ERROR',
                error:e.message
            }));
        }
    }
    console.log(JSON.stringify({
        checks:checks.length,
        passed:checks.length-failures,
        failures
    },null,2));
    if(failures) process.exitCode=1;
}
main().catch(e=>{
    console.error(e);
    process.exitCode=1;
}).finally(()=>pool.end());
