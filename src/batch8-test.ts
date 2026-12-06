import assert from 'node:assert/strict';
import pg from 'pg';
import {randomUUID} from 'node:crypto';
import {generateOMR} from './omr-image.js';
const pool=new pg.Pool({
    connectionString:process.env.DATABASE_URL
});
const sleep=(ms:number)=>
    new Promise(r=>setTimeout(r,ms));
async function run(){
    const image=generateOMR(
        'test','1',Array(150).fill('A')
    );
    const bytes=Buffer.from(
        image.split(',')[1],'base64'
    );
    assert.equal(bytes.readUInt32BE(16),900);
    assert.equal(bytes.readUInt32BE(20),1100);
    assert.equal(
        image,
        generateOMR('test','1',Array(150).fill('A'))
    );
    assert.notEqual(
        image,
        generateOMR('test','1',Array(150).fill('B'))
    );
    console.log('PASS: Generated deterministic OMR image');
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
    assert.ok(login.ok);
    const {token}=await login.json();
    const headers={
        'Content-Type':'application/json',
        Authorization:'Bearer '+token
    };
    const id='omr-test-'+randomUUID();
    const upload=await fetch(
        'http://simulator:3000/hub/upload',{
            method:'POST',
            headers,
            body:JSON.stringify({
                id,shift:'1',seed:42
            })
        }
    );
    assert.ok(upload.ok,await upload.text());
    const stored=await pool.query(`
        SELECT i.sha256,s.answers
        FROM scoring.sheet_images i
        JOIN scoring.sheets s
        ON s.id=i.candidate_id
        WHERE s.id=$1
    `,[id]);
    assert.equal(stored.rowCount,1);
    assert.equal(stored.rows[0].answers.length,150);
    console.log('PASS: Generated sheet uploaded and linked');
    const existing=await pool.query(`
        SELECT c.*
        FROM allocation.cards c
        JOIN allocation.seats s
        ON s.id=c.id
        AND s.revision=c.revision
        LIMIT 1
    `);
    assert.equal(existing.rowCount,1);
    const card=existing.rows[0];
    try{
        await pool.query(`
            DELETE FROM allocation.cards
            WHERE id=$1 AND revision=$2
        `,[card.id,card.revision]);
        const response=await fetch(
            'http://allocation:3000/cards/rebuild',{
                method:'POST',
                headers,
                body:JSON.stringify({id:card.id})
            }
        );
        assert.ok(response.ok,await response.text());
        let restored=false;
        for(let i=0;i<90;i++){
            const result=await pool.query(`
                SELECT * FROM allocation.cards
                WHERE id=$1 AND revision=$2
            `,[card.id,card.revision]);
            if(result.rowCount){
                assert.equal(result.rows[0].token,card.token);
                assert.equal(
                    result.rows[0].object_key,
                    card.object_key
                );
                restored=true;
                break;
            }
            await sleep(1000);
        }
        assert.ok(restored);
        console.log('PASS: Deleted card metadata rebuilt');
        const qr=await fetch(
            'http://allocation:3000/verify/'+card.token
        );
        assert.ok(qr.ok);
        const result=await qr.json();
        assert.equal(result.valid,true);
        console.log('PASS: Rebuilt QR token valid');
    }finally{
        await pool.query(`
            INSERT INTO allocation.cards
            (id,object_key,revision,token)
            SELECT $1,$2,$3,$4
            FROM allocation.seats
            WHERE id=$1 AND revision=$3
            ON CONFLICT DO NOTHING
        `,[
            card.id,
            card.object_key,
            card.revision,
            card.token
        ]);
    }
}
try{
    await run();
    console.log('BATCH 8 CHECKS PASSED');
}finally{
    await pool.end();
}