const login = await fetch(
    'http://application:3000/auth/login',
    {
        method:'POST',
        headers:{'Content-Type':'application/json'},
        body:JSON.stringify({
            email:process.env.CANDIDATE_EMAIL || 'student@parikshahub.com',
            password:process.env.CANDIDATE_PASSWORD
        })
    }
);
if (!login.ok) {
    throw Error('Candidate login failed');
}
const {token} = await login.json();
const url = 'http://results:3000/me/results/' + (process.env.RESULT_VERSION || 'student-v1');
const start = Date.now();
const results = await Promise.all(
    Array.from({length:100},async()=>{
        const t = Date.now();
        try {
            const response = await fetch(url,{
                headers:{
                    Authorization:`Bearer ${token}`
                }
            });
            await response.text();
            return {
                ok:response.ok,
                status:response.status,
                ms:Date.now()-t
            };
        } catch {
            return {
                ok:false,
                status:0,
                ms:Date.now()-t
            };
        }
    })
);
const success = results.filter(x=>x.ok).length;
const elapsed = Date.now()-start;
const times = results.map(x=>x.ms).sort((a,b)=>a-b);
console.log(JSON.stringify({
    requests:100,
    success,
    failed:100-success,
    elapsedMs:elapsed,
    p95Ms:times[94],
    throughputPerSecond:Number((100000/elapsed).toFixed(2)),
    statusCodes:results.reduce((a,x)=>{
        a[x.status]=(a[x.status]||0)+1;
        return a;
    },{} as Record<number,number>)
},null,2));
if(success!==100) process.exitCode=1;
