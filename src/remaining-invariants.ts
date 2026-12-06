import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
const pool=new pg.Pool({
    connectionString:process.env.DATABASE_URL
});
const sleep=(ms:number)=>
    new Promise(r=>setTimeout(r,ms));
async function request(
    service:string,path:string,
    token:string,body?:any
){
    const response=await fetch(
        'http://'+service+':3000'+path,{
            method:body===undefined?'GET':'POST',
            headers:{
                'Content-Type':'application/json',
                Authorization:'Bearer '+token
            },
            body:body===undefined
                ?undefined:JSON.stringify(body)
        }
    );
    const text=await response.text();
    let data:any;
    try{data=JSON.parse(text);}
    catch{data=text;}
    return {
        ok:response.ok,
        status:response.status,
        data
    };
}
async function main(){
    const admin=await request(
        'application','/auth/login','',{
            email:'admin@parikshahub.com',
            password:process.env.ADMIN_PASSWORD
        }
    );
    assert(admin.ok);
    const at=admin.data.token;
    async function api(
        service:string,path:string,body?:any
    ){
        const r=await request(service,path,at,body);
        assert(r.ok,path+': '+JSON.stringify(r.data));
        return r.data;
    }
    async function candidate(){
        const email=randomUUID()+'@example.test';
        const password=randomUUID();
        await api('application','/auth/register',{
            email,password
        });
        return api('application','/auth/login',{
            email,password
        });
    }
    console.log('=== INVARIANT 6 ===');
    const invalidVersion='incomplete-'+randomUUID();
    const rejected=await request(
        'scoring','/publish',at,{
            version:invalidVersion,
            releaseAt:new Date(
                Date.now()+60000
            ).toISOString()
        }
    );
    assert(!rejected.ok);
    assert(
        JSON.stringify(rejected.data)
            .includes('Scoring is not complete'),
        JSON.stringify(rejected.data)
    );
    const unpublished=await pool.query(`
        SELECT version FROM scoring.publications
        WHERE version=$1
    `,[invalidVersion]);
    assert.equal(unpublished.rowCount,0);
    console.log('PASS: Incomplete scoring blocks publication');
    console.log('PASS: No incomplete publication persisted');
    console.log('=== INVARIANT 8 ===');
    const versions=await pool.query(`
        SELECT a.version,a.revision
        FROM scoring.publication_audit a
        JOIN scoring.publications p
          ON p.version=a.version
        WHERE p.release_at<=NOW()
        ORDER BY a.revision DESC
        LIMIT 2
    `);
    assert.equal(versions.rowCount,2);
    const latest=versions.rows[0].version;
    const previous=versions.rows[1].version;
    const selected=await pool.query(`
        SELECT t.candidate_id
        FROM scoring.mark_trace t
        WHERE t.version=$1
          AND t.merit_rank<=3200
          AND t.candidate_id LIKE 'image-e2e-%'
          AND NOT EXISTS(
            SELECT 1 FROM scoring.event_history e
            WHERE e.event_type='SelectionWithdrawn'
              AND e.payload->>'candidateId'=t.candidate_id
          )
        LIMIT 1
    `,[latest]);
    assert(selected.rowCount,
        'Synthetic image candidate required');
    const id=selected.rows[0].candidate_id;
    const valid=await api(
        'scoring','/selection/verify/'+latest+'/'+id
    );
    assert.equal(valid.valid,true);
    const old=await api(
        'scoring','/selection/verify/'+previous+'/'+id
    );
    assert.equal(old.valid,false);
    assert.equal(old.status,'superseded');
    try{
        await api('scoring','/selection/withdraw',{
            id,reason:'Synthetic withdrawal test'
        });
        const withdrawn=await api(
            'scoring',
            '/selection/verify/'+latest+'/'+id
        );
        assert.equal(withdrawn.valid,false);
        assert.equal(withdrawn.status,'withdrawn');
        console.log('PASS: Current selection valid');
        console.log('PASS: Superseded selection invalid');
        console.log('PASS: Withdrawn selection invalid');
    }finally{
        // Remove only this synthetic test withdrawal.
        await pool.query(`
            DELETE FROM scoring.event_history
            WHERE event_type='SelectionWithdrawn'
              AND payload->>'candidateId'=$1
              AND payload->>'reason'=
                  'Synthetic withdrawal test'
        `,[id]);
    }
    console.log('=== INVARIANT 10 ===');
    const a=await candidate();
    const b=await candidate();
    const denied=await request(
        'scoring','/trace/'+latest+'/'+id,
        a.token
    );
    assert(!denied.ok);
    const adminDenied=await request(
        'scoring','/events/history',a.token
    );
    assert(!adminDenied.ok);
    const draftDenied=await request(
        'scoring','/marks/'+latest,a.token
    );
    assert(!draftDenied.ok);
    const imageDenied=await request(
        'scoring','/upload/image',a.token,{
            id:b.user.id,
            image:'invalid'
        }
    );
    assert(!imageDenied.ok);
    const selectionDenied=await request(
        'scoring',
        '/selection/verify/'+latest+'/'+id,
        a.token
    );
    assert(!selectionDenied.ok);
    const anonymous=await request(
        'results','/me/results/'+latest,''
    );
    assert(!anonymous.ok);
    const otherResult=await request(
        'results','/me/results/'+latest,
        b.token
    );
    assert(!otherResult.ok);
    const photoDenied=await request(
        'allocation','/me/photo','',{
            id:b.user.id,
            photo:'invalid'
        }
    );
    assert(!photoDenied.ok);
    console.log('PASS: Anonymous result access blocked');
    console.log('PASS: Candidate cannot read mark traces');
    console.log('PASS: Candidate cannot read draft marks');
    console.log('PASS: Candidate cannot access event history');
    console.log('PASS: Candidate cannot upload another sheet');
    console.log('PASS: Other selection access blocked');
    console.log('PASS: No result returned to unrelated candidate');
    console.log('PASS: Anonymous photo update blocked');
    console.log('=== INVARIANT 9 ===');
    const publication=await pool.query(`
        SELECT data FROM scoring.publications
        WHERE version=$1
    `,[latest]);
    const ids=publication.rows[0].data
        .map((x:any)=>x.id);
    assert(ids.length>0);
    await Promise.all(
        Array.from({length:3},()=>
            api('scoring','/notifications/start',{
                version:latest
            })
        )
    );
    let delivered=0;
    for(let i=0;i<300;i++){
        const result=await pool.query(`
            SELECT COUNT(DISTINCT n.candidate_id)::int AS n
            FROM scoring.notifications n
            JOIN simulator.deliveries d
              ON d.id=n.id
            WHERE n.version=$1
              AND n.candidate_id=ANY($2::text[])
              AND n.channel IN ('sms','whatsapp')
              AND n.status='delivered'
              AND d.delivered=true
        `,[latest,ids]);
        delivered=result.rows[0].n;
        if(delivered===ids.length)break;
        if(i%15===0){
            console.log(
                'Notification progress:',
                delivered+'/'+ids.length
            );
        }
        await sleep(1000);
    }
    assert.equal(delivered,ids.length);
    const duplicates=await pool.query(`
        SELECT candidate_id,channel,COUNT(*)
        FROM scoring.notifications
        WHERE version=$1
          AND channel IN ('sms','whatsapp')
        GROUP BY candidate_id,channel
        HAVING COUNT(*)>1
    `,[latest]);
    assert.equal(duplicates.rowCount,0);
    console.log(
        'PASS: '+delivered+'/'+ids.length+
        ' candidates successfully notified'
    );
    console.log('PASS: Duplicate notification requests handled');
    console.log('PASS: No duplicate candidate-channel records');
    console.log('FINAL INVARIANTS 6 8 9 10 CHECKS PASSED');
}
main().catch(e=>{
    console.error(e);
    process.exitCode=1;
}).finally(()=>pool.end());