import assert from 'node:assert/strict';
import pg from 'pg';
import {Queue} from 'bullmq';
import Redis from 'ioredis';
import {randomUUID} from 'node:crypto';
import {score} from './core.js';
const pool=new pg.Pool({
    connectionString:process.env.DATABASE_URL
});
const redis=new Redis(process.env.REDIS_URL!,{
    maxRetriesPerRequest:null
});
const queue=new Queue('scores',{connection:redis});
const version='compat-'+randomUUID();
async function main(){
    const fixtures=(await pool.query(`
        SELECT id,answers FROM scoring.sheets s
        WHERE NOT EXISTS(
            SELECT 1 FROM scoring.attendance a
            WHERE a.candidate_id=s.id
            AND a.status='absent'
        )
        ORDER BY id LIMIT 20
    `)).rows;
    assert.equal(fixtures.length,20);
    const key=Array(150).fill(['A']);
    await pool.query(`
        INSERT INTO scoring.keys(version,data)
        VALUES($1,$2)
    `,[version,JSON.stringify(key)]);
    async function produce(rows:any[],modern:boolean){
        for(const row of rows){
            const data=modern
                ? {
                    schemaVersion:2,
                    payload:{
                        candidateId:row.id,
                        keyVersion:version
                    }
                }
                : {id:row.id,version};
            await queue.add('scoring',data,{
                jobId:randomUUID(),
                attempts:8
            });
        }
        console.log(
            'PASS: '+(modern?'V2':'Legacy')+
            ' producer submitted 10 events'
        );
    }
    await Promise.all([
        produce(fixtures.slice(0,10),false),
        produce(fixtures.slice(10),true)
    ]);
    for(let i=0;i<180;i++){
        const marks=(await pool.query(`
            SELECT id,raw,wrong
            FROM scoring.marks
            WHERE version=$1
        `,[version])).rows;
        if(marks.length===20){
            assert.equal(
                new Set(marks.map(r=>r.id)).size,20
            );
            for(const fixture of fixtures){
                const expected=score(fixture.answers,key);
                const actual=marks.find(
                    r=>r.id===fixture.id
                );
                assert(actual);
                assert.equal(Number(actual.raw),expected.raw);
                assert.equal(Number(actual.wrong),expected.wrong);
            }
            console.log('PASS: Both event formats processed');
            console.log('PASS: All 20 marks correct');
            console.log('PASS: No duplicate marks');
            console.log('SCENARIO 17 MIXED EVENT TEST PASSED');
            return;
        }
        await new Promise(r=>setTimeout(r,1000));
    }
    throw Error('Compatibility timeout');
}
main().catch(e=>{
    console.error(e);
    process.exitCode=1;
}).finally(async()=>{
    await queue.close();
    await redis.quit();
    await pool.end();
});