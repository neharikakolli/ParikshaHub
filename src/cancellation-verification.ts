import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
const pool=new pg.Pool({
    connectionString:process.env.DATABASE_URL
});
const prefix='cancel-test-'+randomUUID();
const affected=Array.from(
    {length:10},(_,i)=>prefix+'-A'+i
);
const unaffected=Array.from(
    {length:5},(_,i)=>prefix+'-B'+i
);
const candidates=[
    ...affected.map((id,i)=>({
        id,time:i,prefs:['A','B','C'],
        accessible:false,scribe:false
    })),
    ...unaffected.map((id,i)=>({
        id,time:100+i,prefs:['B','C','A'],
        accessible:false,scribe:false
    }))
];
const centres=[
    {id:prefix+'-A',district:'A',capacity:20,
     accessible:true,scribes:20},
    {id:prefix+'-B',district:'B',capacity:20,
     accessible:true,scribes:20},
    {id:prefix+'-C',district:'C',capacity:20,
     accessible:true,scribes:20}
];
const sleep=(ms:number)=>new Promise(r=>setTimeout(r,ms));
async function main(){
    const login=await fetch(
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
    assert(login.ok,'Admin login failed');
    const session=await login.json();
    async function call(path:string,body:any){
        const response=await fetch(
            'http://allocation:3000'+path,
            {
                method:'POST',
                headers:{
                    'Content-Type':'application/json',
                    Authorization:'Bearer '+session.token
                },
                body:JSON.stringify(body)
            }
        );
        if(!response.ok){
            throw Error(await response.text());
        }
        return response.json();
    }
    async function waitCards(){
        for(let i=0;i<120;i++){
            const result=await pool.query(`
                SELECT COUNT(*)::int AS n
                FROM allocation.cards c
                JOIN allocation.seats s ON s.id=c.id
                WHERE s.id LIKE $1
                AND s.revision=c.revision
            `,[prefix+'%']);
            if(result.rows[0].n===15)return;
            await sleep(1000);
        }
        throw Error('Card generation timeout');
    }
    await call('/allocate/shifts',{candidates,centres});
    await waitCards();
    const before=(await pool.query(`
        SELECT s.id,s.centre,s.shift,s.revision,c.token
        FROM allocation.seats s
        JOIN allocation.cards c ON c.id=s.id
        WHERE s.id LIKE $1
    `,[prefix+'%'])).rows;
    await call('/allocate/cancel',{
        cancelledCentre:prefix+'-A'
    });
    await waitCards();
    const after=(await pool.query(`
        SELECT s.id,s.centre,s.shift,s.revision,c.token
        FROM allocation.seats s
        JOIN allocation.cards c ON c.id=s.id
        WHERE s.id LIKE $1
    `,[prefix+'%'])).rows;
    assert.equal(after.length,15);
    for(const id of unaffected){
        assert.deepEqual(
            after.find(r=>r.id===id),
            before.find(r=>r.id===id),
            'Unaffected candidate changed'
        );
    }
    for(const id of affected){
        const old=before.find(r=>r.id===id);
        const current=after.find(r=>r.id===id);
        assert.notEqual(old.centre,current.centre);
        assert.notEqual(old.token,current.token);
        const response=await fetch(
            'http://allocation:3000/verify/'+old.token
        );
        const data=await response.json();
        assert.equal(data.valid,false,'Old QR still valid');
    }
    console.log('PASS: 10 affected candidates moved');
    console.log('PASS: 5 unaffected candidates unchanged');
    console.log('PASS: Old QR codes invalidated');
    // Replay the cancellation request.
    // An explicit rejection of an already cancelled
    // centre is acceptable.
    try{
        await call('/allocate/cancel',{
            cancelledCentre:prefix+'-A'
        });
    }catch(e){
        console.log('Cancellation replay rejected:',String(e));
    }
    const replay=(await pool.query(`
        SELECT s.id,s.centre,s.shift,s.revision,c.token
        FROM allocation.seats s
        JOIN allocation.cards c ON c.id=s.id
        WHERE s.id LIKE $1
    `,[prefix+'%'])).rows;
    const sort=(rows:any[])=>rows.sort(
        (a,b)=>a.id.localeCompare(b.id)
    );
    assert.deepEqual(sort(replay),sort(after));
    for(let i=0;i<120;i++){
        const notifications=(await pool.query(`
            SELECT n.candidate_id,n.channel,n.status,
                   d.delivered
            FROM scoring.notifications n
            LEFT JOIN simulator.deliveries d ON d.id=n.id
            WHERE n.candidate_id=ANY($1::text[])
        `,[affected])).rows;
        for(const id of affected){
            const rows=notifications.filter(
                n=>n.candidate_id===id
            );
            assert.equal(
                new Set(rows.map(n=>n.channel)).size,
                rows.length,
                'Duplicate channel notification'
            );
        }
        const reached=affected.every(id=>
            notifications.some(n=>
                n.candidate_id===id &&
                n.status==='delivered' &&
                n.delivered===true
            )
        );
        if(reached){
            const unwanted=await pool.query(`
                SELECT COUNT(*)::int AS n
                FROM scoring.notifications
                WHERE candidate_id=ANY($1::text[])
            `,[unaffected]);
            assert.equal(unwanted.rows[0].n,0);
            console.log('PASS: Cancellation replay safe');
            console.log('PASS: All affected candidates notified');
            console.log('PASS: No duplicate channel records');
            console.log('PASS: No unaffected notifications');
            console.log('SCENARIO 3 PASSED');
            return;
        }
        await sleep(1000);
    }
    throw Error('Cancellation notification delivery incomplete');
}
main().catch(e=>{
    console.error(e);
    process.exitCode=1;
}).finally(()=>pool.end());