import assert from 'node:assert/strict';
import pg from 'pg';
import {randomUUID} from 'node:crypto';
const pool=new pg.Pool({
    connectionString:process.env.DATABASE_URL
});
const app='http://application:3000';
const sim='http://simulator:3000';
let seed=20261206;
function random(){
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    return seed/4294967296;
}
async function request(
    host:string,path:string,token:string,
    body?:any,correlationId=randomUUID()
){
    const response=await fetch(host+path,{
        method:body===undefined?'GET':'POST',
        headers:{
            'Content-Type':'application/json',
            Authorization:'Bearer '+token,
            'X-Correlation-ID':correlationId
        },
        ...(body===undefined?{}:{
            body:JSON.stringify(body)
        }),
        signal:AbortSignal.timeout(30000)
    });
    const text=await response.text();
    let data:any;
    try{data=JSON.parse(text);}
    catch{data=text;}
    return {
        status:response.status,
        data,
        correlationId:response.headers.get(
            'x-correlation-id'
        )
    };
}
async function main(){
    const admin=await request(
        app,'/auth/login','',{
            email:'admin@parikshahub.com',
            password:process.env.ADMIN_PASSWORD
        }
    );
    assert.equal(admin.status,200);
    const token=admin.data.token;
    // Verify normalization lineage
    const missing=await pool.query(`
        SELECT a.version
        FROM scoring.publication_audit a
        LEFT JOIN scoring.normalization_versions n
        ON n.publication_version=a.version
        WHERE n.normalization_id IS NULL
        OR n.parameters<>a.normalization
    `);
    assert.equal(missing.rowCount,0);
    console.log(
        'PASS: Independent normalization version records'
    );
    // Verify persistent controllable clock
    const oldClock=await request(
        app,'/clock',token
    );
    assert.equal(oldClock.status,200);
    try{
        const time='2030-01-01T10:00:00.000Z';
        const set=await request(
            app,'/clock/set',token,{time}
        );
        assert.equal(set.status,200);
        const read=await request(
            app,'/clock',token
        );
        assert.equal(read.status,200);
        assert.equal(
            new Date(read.data.now).toISOString(),
            time
        );
        console.log('PASS: Controllable persistent clock');
    }finally{
        const reset=await request(
            app,'/clock/set',token,{
                time:oldClock.data.fixed_time
            }
        );
        assert.equal(reset.status,200);
    }
    // Verify request correlation
    const correlationId=randomUUID();
    const health=await request(
        app,'/health',token,
        undefined,correlationId
    );
    assert.equal(health.status,200);
    assert.equal(
        health.correlationId,correlationId
    );
    console.log('PASS: HTTP correlation ID retained');
    // Seeded random payment action sequences
    const ids:string[]=[];
    for(let i=0;i<5;i++){
        const email=
            'random-'+randomUUID()+'@example.test';
        const password=randomUUID();
        const register=await request(
            app,'/auth/register','',{
                email,password
            }
        );
        assert.equal(register.status,201);
        const login=await request(
            app,'/auth/login','',{
                email,password
            }
        );
        assert.equal(login.status,200);
        ids.push(login.data.user.id);
    }
    for(let i=0;i<40;i++){
        const id=ids[
            Math.floor(random()*ids.length)
        ];
        const action=Math.floor(random()*3);
        if(action===0){
            const response=await request(
                sim,'/payment',token,{
                    id,gateway:id
                }
            );
            assert.equal(response.status,200);
        }else if(action===1){
            const response=await request(
                app,'/payment/callback',
                process.env.DEMO_TOKEN!,{
                    id,gateway:id,status:'success'
                }
            );
            assert.equal(response.status,200);
        }else{
            const response=await request(
                app,'/payment/callback',
                process.env.DEMO_TOKEN!,{
                    id,gateway:id,status:'failed'
                }
            );
            assert.equal(response.status,200);
        }
        const duplicates=await pool.query(`
            SELECT id,COUNT(*)
            FROM application.payments
            WHERE id=ANY($1::text[])
            GROUP BY id
            HAVING COUNT(*)>1
        `,[ids]);
        assert.equal(duplicates.rowCount,0);
    }
    console.log(
        'PASS: 40 seeded randomized payment actions'
    );
    console.log(
        'PASS: No duplicate payment records'
    );
    console.log('BATCH 9 AND 10 CHECKS PASSED');
}
try{
    await main();
}finally{
    await pool.end();
}