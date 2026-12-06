import pg from 'pg';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
const pool = new pg.Pool({
    connectionString:process.env.DATABASE_URL
});
async function main(){
    const email='load-'+randomUUID()+'@example.test';
    const password=randomUUID();
    const version='load-'+randomUUID();
    const registration=await fetch(
        'http://application:3000/auth/register',
        {
            method:'POST',
            headers:{'Content-Type':'application/json'},
            body:JSON.stringify({email,password})
        }
    );
    assert(registration.ok,await registration.text());
    const user=await pool.query(`
        SELECT id FROM application.users
        WHERE email=$1
    `,[email]);
    const id=user.rows[0].id;
    const data={
        id,shift:'1',raw:100,
        normalized:100,wrong:0,rank:1
    };
    await pool.query(`
        INSERT INTO scoring.result_read_model
        (version,candidate_id,data,release_at)
        VALUES($1,$2,$3,NOW())
    `,[version,id,JSON.stringify(data)]);
    console.log(JSON.stringify({
        email,password,version
    }));
}
main().catch(e=>{
    console.error(e);
    process.exitCode=1;
}).finally(()=>pool.end());
