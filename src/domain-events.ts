import pg from 'pg';
import Redis from 'ioredis';
import {Queue,Worker} from 'bullmq';
const pool=new pg.Pool({
    connectionString:process.env.DATABASE_URL
});
const redis=new Redis(
    process.env.REDIS_URL!,
    {maxRetriesPerRequest:null}
);
const queue=new Queue('domain-events',{
    connection:redis
});
const schemas=[
    'application',
    'allocation',
    'scoring'
];
function decode(event:any){
    if(event.schema_version===1)
        return event.payload;
    if(event.schema_version===2)
        return event.payload.data;
    throw Error('Unsupported event version');
}
async function initialize(){
    await pool.query(`
        CREATE TABLE IF NOT EXISTS
        scoring.domain_event_inbox(
            event_id TEXT PRIMARY KEY,
            event_type TEXT NOT NULL,
            schema_version INTEGER NOT NULL,
            payload JSONB NOT NULL,
            received_at TIMESTAMPTZ DEFAULT NOW()
        )
    `);
    const worker=new Worker(
        'domain-events',
        async job=>{
            const event=job.data;
            const payload=decode(event);
            if(!payload || typeof payload!=='object'){
                throw Error('Invalid event payload');
            }
            await pool.query(`
                INSERT INTO scoring.domain_event_inbox
                (
                    event_id,event_type,
                    schema_version,payload
                )
                VALUES($1,$2,$3,$4)
                ON CONFLICT DO NOTHING
            `,[
                event.event_id,
                event.event_type,
                event.schema_version,
                JSON.stringify(payload)
            ]);
            console.log(JSON.stringify({
                event:'DomainEventConsumed', correlationId: job.data.correlationId || job.data.event_id,
                eventId:event.event_id,
                eventType:event.event_type
            }));
        },
        {
            connection:redis,
            concurrency:5
        }
    );
    worker.on('failed',(job,error)=>{
        console.error(JSON.stringify({
            event:'DomainEventFailed',
            jobId:job?.id,
            attempts:job?.attemptsMade,
            reason:error.message
        }));
    });
    let workflowRunning=false;
setInterval(async()=>{
    if(workflowRunning)return;
    workflowRunning=true;
    try{
        await pool.query(
            'SELECT scoring.refresh_workflows()'
        );
    }catch(error){
        console.error('Workflow refresh retry',error);
    }finally{
        workflowRunning=false;
    }
},3000);
console.log('Republication workflow tracker ready');
let running=false;
    setInterval(async()=>{
        if(running)return;
        running=true;
        try{
            const counts=await queue.getJobCounts(
                'waiting','active',
                'delayed','prioritized'
            );
            const pending=Object.values(counts)
                .reduce((a,b)=>a+Number(b),0);
            if(pending>=10000)return;
            for(const schema of schemas){
                const rows=await pool.query(`
                    SELECT *
                    FROM ${schema}.domain_outbox
                    WHERE dispatched_at IS NULL
                    ORDER BY created_at
                    LIMIT 100
                `);
                for(const event of rows.rows){
                    await queue.add(
                        event.event_type,
                        { ...event, correlationId: event.correlationId || event.payload?.correlationId || event.event_id },
                        {
                            jobId:event.event_id,
                            attempts:8,
                            backoff:{
                                type:'exponential',
                                delay:1000
                            },
                            priority:
                                event.event_type===
                                'PaymentConfirmed'
                                ? 1 : 10,
                            removeOnComplete:false,
                            removeOnFail:false
                        }
                    );
                    await pool.query(`
                        UPDATE ${schema}.domain_outbox
                        SET dispatched_at=NOW()
                        WHERE event_id=$1
                    `,[event.event_id]);
                }
            }
        }catch(error){
            console.error('Outbox dispatch retry',error);
        }finally{
            running=false;
        }
    },1000);
    console.log('Domain event dispatcher ready');
}
initialize().catch(error=>{
    console.error(error);
    process.exit(1);
});