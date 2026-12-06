import assert from 'node:assert/strict';
import pg from 'pg';
const pool=new pg.Pool({
    connectionString:process.env.DATABASE_URL
});
const id=process.env.CANDIDATE_ID!;
const token=process.env.CANDIDATE_TOKEN!;
const prefix=process.env.BULK_PREFIX!;
const revision=Number(process.env.CARD_REVISION);
async function progress(){
    const result=await pool.query(`
        SELECT COUNT(*)::int AS n
        FROM allocation.cards c
        JOIN allocation.seats s ON s.id=c.id
        WHERE s.id LIKE $1
        AND s.revision=c.revision
    `,[prefix+'%']);
    return result.rows[0].n;
}
async function main(){
    let ready=false;
    for(let i=0;i<300;i++){
        const result=await pool.query(`
            SELECT c.revision
            FROM allocation.cards c
            JOIN allocation.seats s ON s.id=c.id
            WHERE s.id=$1
            AND s.revision=c.revision
        `,[id]);
        if(result.rowCount &&
           Number(result.rows[0].revision)===revision){
            ready=true;
            break;
        }
        await new Promise(r=>setTimeout(r,100));
    }
    assert(ready,'Updated card not generated');
    const before=await progress();
    assert(before<300,
        'Bulk generation completed before priority check'
    );
    console.log(
        'PASS: Updated card ready with bulk cards remaining'
    );
    console.log('Bulk cards completed: '+before+'/300');
    console.log('SCENARIO 5 PASSED');
    const start=performance.now();
    const requests=Array.from({length:100},async()=>{
        const response=await fetch(
            'http://allocation:3000/me/admit-card',
            {
                headers:{
                    Authorization:'Bearer '+token
                }
            }
        );
        const data=Buffer.from(
            await response.arrayBuffer()
        );
        return response.ok &&
            data.subarray(0,5).toString()==='%PDF-';
    });
    const results=await Promise.all(requests);
    const elapsed=performance.now()-start;
    const after=await progress();
    const success=results.filter(Boolean).length;
    assert.equal(success,100);
    assert(before<300);
    console.log('Successful downloads: '+success);
    console.log('Failed downloads: '+(100-success));
    console.log('Elapsed ms: '+elapsed.toFixed(2));
    console.log('Bulk before downloads: '+before);
    console.log('Bulk after downloads: '+after);
    assert(after>before,
        'No overlapping generation progress observed'
    );
    console.log('PASS: Generation continued during downloads');
    console.log('SCENARIO 6 PASSED');
}
main().catch(e=>{
    console.error(e);
    process.exitCode=1;
}).finally(()=>pool.end());