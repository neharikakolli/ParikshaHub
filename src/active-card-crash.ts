import assert from 'node:assert/strict';
import pg from 'pg';
const pool=new pg.Pool({
    connectionString:process.env.DATABASE_URL
});
const prefix=process.env.TEST_PREFIX!;
const mode=process.env.CHECK_MODE;
const total=300;
async function main(){
    if(mode==='prepare'){
        const login=await fetch(
            'http://application:3000/auth/login',
            {
                method:'POST',
                headers:{
                    'Content-Type':'application/json'
                },
                body:JSON.stringify({
                    email:'admin@parikshahub.com',
                    password:process.env.ADMIN_PASSWORD
                })
            }
        );
        assert(login.ok,'Login failed');
        const session=await login.json();
        const candidates=Array.from(
            {length:total},(_,i)=>({
                id:prefix+'-'+i,
                time:i,
                prefs:['A','B','C'],
                accessible:false,
                scribe:false
            })
        );
        const centres=[{
            id:prefix+'-centre',
            district:'A',
            capacity:300,
            accessible:true,
            scribes:300
        }];
        const response=await fetch(
            'http://allocation:3000/allocate/shifts',
            {
                method:'POST',
                headers:{
                    'Content-Type':'application/json',
                    Authorization:'Bearer '+session.token
                },
                body:JSON.stringify({
                    candidates,centres
                })
            }
        );
        const body=await response.text();
        assert(response.ok,body);
        console.log('300 card jobs requested');
        return;
    }
    async function count(){
        const result=await pool.query(`
            SELECT
                COUNT(*)::int AS total,
                COUNT(DISTINCT s.id)::int AS unique_cards
            FROM allocation.cards c
            JOIN allocation.seats s ON s.id=c.id
            WHERE s.id LIKE $1
            AND s.revision=c.revision
        `,[prefix+'%']);
        return result.rows[0];
    }
    if(mode==='progress'){
        for(let i=0;i<300;i++){
            const row=await count();
            if(row.total>0 && row.total<total){
                console.log('IN_PROGRESS='+row.total);
                return;
            }
            if(row.total===total){
                throw Error('Generation already completed');
            }
            await new Promise(
                r=>setTimeout(r,100)
            );
        }
        throw Error('Generation progress not observed');
    }
    for(let i=0;i<180;i++){
        const row=await count();
        if(row.total===total){
            assert.equal(row.unique_cards,total);
            const missing=await pool.query(`
                SELECT COUNT(*)::int AS n
                FROM allocation.seats s
                LEFT JOIN allocation.cards c
                    ON c.id=s.id
                    AND c.revision=s.revision
                WHERE s.id LIKE $1
                AND c.id IS NULL
            `,[prefix+'%']);
            assert.equal(missing.rows[0].n,0);
            console.log('PASS: 300 current cards');
            console.log('PASS: No missing cards');
            console.log('PASS: No duplicate cards');
            console.log('RECOVERY VERIFIED');
            return;
        }
        await new Promise(r=>setTimeout(r,1000));
    }
    throw Error('Recovery timeout');
}
main().catch(e=>{
    console.error(e);
    process.exitCode=1;
}).finally(()=>pool.end());