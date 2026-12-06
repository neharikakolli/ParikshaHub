import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
const login=await fetch(
    'http://application:3000/auth/login',{
        method:'POST',
        headers:{
            'Content-Type':'application/json'
        },
        body:JSON.stringify({
            email:process.env.CANDIDATE_EMAIL,
            password:process.env.CANDIDATE_PASSWORD
        })
    }
);
assert.ok(login.ok,'Load candidate login failed');
const {token}=await login.json();
const url=
    'http://results:3000/me/results/'
    +encodeURIComponent(
        process.env.RESULT_VERSION!
    );
const levels=[50,100,250,500,1000];
const results:any[]=[];
const baseline=await fetch(url,{
    headers:{
        Authorization:'Bearer '+token
    }
});
assert.ok(baseline.ok,'Baseline lookup failed');
const expected=await baseline.json();
for(const concurrency of levels){
    const started=performance.now();
    const responses=await Promise.all(
        Array.from({length:concurrency},async()=>{
            const start=performance.now();
            try{
                const response=await fetch(url,{
                    headers:{
                        Authorization:'Bearer '+token
                    },
                    signal:AbortSignal.timeout(15000)
                });
                const body=await response.json();
                return {
                    status:response.status,
                    ok:response.ok &&
                        body.raw===expected.raw &&
                        body.normalized===expected.normalized &&
                        body.rank===expected.rank,
                    ms:performance.now()-start
                };
            }catch{
                return {
                    status:0,
                    ok:false,
                    ms:performance.now()-start
                };
            }
        })
    );
    const elapsed=performance.now()-started;
    const latencies=responses
        .map(r=>r.ms)
        .sort((a,b)=>a-b);
    const success=responses.filter(r=>r.ok).length;
    const p95=latencies[
        Math.ceil(latencies.length*0.95)-1
    ];
    const statusCodes:Record<string,number>={};
    for(const r of responses){
        statusCodes[r.status]=
            (statusCodes[r.status]||0)+1;
    }
    const row={
        concurrency,
        success,
        failed:concurrency-success,
        elapsedMs:Math.round(elapsed),
        p95Ms:Math.round(p95),
        throughput:Number(
            (success/(elapsed/1000)).toFixed(2)
        ),
        statusCodes
    };
    results.push(row);
    console.log(JSON.stringify(row));
    await new Promise(r=>setTimeout(r,2000));
    // Avoid overwhelming the local machine
    if(row.failed>concurrency*0.05){
        console.log(
            'Stopping: failure rate exceeded 5%'
        );
        break;
    }
}
console.table(results.map(
    ({statusCodes,...r})=>r
));
const threshold=results.find(
    r=>r.failed>0 || r.p95Ms>2000
);
console.log(JSON.stringify({
    thresholdConcurrency:
        threshold?.concurrency??null,
    thresholdDefinition:
        'Any failure or p95 above 2000 ms',
    highestTested:
        results[results.length-1].concurrency
}));
console.log('LOAD SATURATION MEASUREMENT COMPLETED');