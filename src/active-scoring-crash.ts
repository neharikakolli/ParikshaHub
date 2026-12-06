import assert from 'node:assert/strict';
import pg from 'pg';
const pool=new pg.Pool({
    connectionString:process.env.DATABASE_URL
});
const version=process.env.TEST_VERSION!;
const mode=process.env.CHECK_MODE;
const sleep=(ms:number)=>new Promise(r=>setTimeout(r,ms));
async function main(){
    if(mode==='prepare'){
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
        async function post(path:string,body:any){
            const r=await fetch(
                'http://scoring:3000'+path,{
                    method:'POST',
                    headers:{
                        'Content-Type':'application/json',
                        Authorization:'Bearer '+session.token
                    },
                    body:JSON.stringify(body)
                }
            );
            const text=await r.text();
            assert(r.ok,text);
        }
        for(let i=0;i<300;i++){
            const id=version+'-'+i;
            await post('/upload/part',{
                id,part:0,
                data:Array(150).fill('A')
            });
            await post('/upload/finish',{
                id,shift:'1',parts:1
            });
        }
        await post('/keys',{
            version,
            key:Array(150).fill(['A'])
        });
        console.log('300 test sheets queued for scoring');
        return;
    }
    for(let i=0;i<3000;i++){
        const r=await pool.query(`
            SELECT COUNT(*)::int AS total,
                   COUNT(DISTINCT id)::int AS unique_marks,
                   COUNT(*) FILTER(
                       WHERE raw=150
                   )::int AS correct
            FROM scoring.marks
            WHERE version=$1 AND id LIKE $2
        `,[version,version+'-%']);
        const row=r.rows[0];
        if(mode==='progress'){
            if(row.total>0 && row.total<300){
                console.log(
                    'RESCORING_IN_PROGRESS='+row.total
                );
                return;
            }
            if(row.total===300){
                throw Error('Batch completed before interruption');
            }
        }else if(row.total===300){
            assert.equal(row.unique_marks,300);
            assert.equal(row.correct,300);
            console.log('PASS: 300 scored sheets');
            console.log('PASS: No duplicate marks');
            console.log('PASS: No missing marks');
            console.log('PASS: Correct marks preserved');
            return;
        }
        await sleep(100);
    }
    throw Error('Scoring verification timeout');
}
main().catch(e=>{
    console.error(e);
    process.exitCode=1;
}).finally(()=>pool.end());