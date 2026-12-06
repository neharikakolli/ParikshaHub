import assert from 'node:assert/strict';
import pg from 'pg';
import Redis from 'ioredis';
import {Queue} from 'bullmq';
import {randomUUID} from 'node:crypto';
import {score} from './core.js';
const pool=new pg.Pool({
    connectionString:process.env.DATABASE_URL
});
const redis=new Redis(
    process.env.REDIS_URL!,
    {maxRetriesPerRequest:null}
);
const cards=new Queue('cards',{
    connection:redis
});
const scores=new Queue('scores',{
    connection:redis
});
const sleep=(ms:number)=>
    new Promise(r=>setTimeout(r,ms));
async function main(){
    const cardWorkers=await cards.getWorkers();
    const scoreWorkers=await scores.getWorkers();
    assert.ok(cardWorkers.length>=2);
    assert.ok(scoreWorkers.length>=2);
    console.log(
        'PASS: Card worker replicas:',
        cardWorkers.length
    );
    console.log(
        'PASS: Scoring worker replicas:',
        scoreWorkers.length
    );
    const prefix='replica-'+randomUUID();
    const seats=(await pool.query(`
        SELECT id,centre,shift,revision
        FROM allocation.seats
        WHERE centre IS NOT NULL
        LIMIT 50
    `)).rows;
    assert.ok(seats.length>0);
    const cardJobs=[];
    for(const seat of seats){
        const jobId=prefix+'-card-'+seat.id;
        const job=await cards.add(
            'allocation',
            seat,{
                jobId,
                attempts:8,
                backoff:{
                    type:'exponential',
                    delay:1000
                }
            }
        );
        cardJobs.push(job);
        // Submit duplicate job ID
        await cards.add(
            'allocation',
            seat,{jobId}
        );
    }
    const sheets=(await pool.query(`
        SELECT s.*
        FROM scoring.sheets s
        WHERE NOT EXISTS(
            SELECT 1
            FROM scoring.attendance a
            WHERE a.candidate_id=s.id
            AND a.status='absent'
        )
        LIMIT 50
    `)).rows;
    assert.ok(sheets.length>0);
    const version=prefix+'-key';
    const key=Array(150).fill('A');
    await pool.query(`
        INSERT INTO scoring.keys(version,data)
        VALUES($1,$2)
    `,[version,JSON.stringify(key)]);
    const scoreJobs=[];
    for(const sheet of sheets){
        const jobId=prefix+'-score-'+sheet.id;
        const payload={
            schemaVersion:2,
            payload:{
                candidateId:sheet.id,
                keyVersion:version
            }
        };
        const job=await scores.add(
            'scoring',payload,{
                jobId,
                attempts:8,
                backoff:{
                    type:'exponential',
                    delay:1000
                }
            }
        );
        scoreJobs.push(job);
        await scores.add(
            'scoring',payload,{jobId}
        );
    }
    let complete=false;
    for(let i=0;i<180;i++){
        const states=await Promise.all(
            [...cardJobs,...scoreJobs]
                .map(j=>j.getState())
        );
        if(states.includes('failed')){
            throw Error('Replica job failed');
        }
        if(states.every(s=>s==='completed')){
            complete=true;
            break;
        }
        await sleep(1000);
    }
    assert.ok(complete,'Replica jobs timed out');
    for(const seat of seats){
        const result=await pool.query(`
            SELECT *
            FROM allocation.cards
            WHERE id=$1 AND revision=$2
        `,[seat.id,seat.revision]);
        assert.equal(result.rowCount,1);
    }
    for(const sheet of sheets){
        const result=await pool.query(`
            SELECT *
            FROM scoring.marks
            WHERE id=$1 AND version=$2
        `,[sheet.id,version]);
        assert.equal(result.rowCount,1);
        const expected=score(sheet.answers,key);
        assert.equal(
            Number(result.rows[0].raw),
            expected.raw
        );
        assert.equal(
            Number(result.rows[0].wrong),
            expected.wrong
        );
    }
    console.log(
        `PASS: ${seats.length} card jobs verified`
    );
    console.log(
        `PASS: ${sheets.length} scoring jobs verified`
    );
    console.log(
        'PASS: Duplicate job submissions did not create duplicate records'
    );
    console.log('REPLICA VERIFICATION PASSED');
}
try{
    await main();
}finally{
    await cards.close();
    await scores.close();
    await redis.quit();
    await pool.end();
}