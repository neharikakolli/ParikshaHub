import {withTrace} from './trace-context.js';
import { registerRecoveryRoutes } from './recovery-routes.js';
import {Queue,Worker,QueueEvents} from 'bullmq';
import Redis from 'ioredis';
export function registerQueuedWorker(
    route:any,
    register:any,
    queueName:string,
    isWorker:boolean
){
    const connection=new Redis(
        process.env.REDIS_URL!,
        {maxRetriesPerRequest:null}
    );
    const MAX_PENDING=Number(
    process.env.MAX_PENDING_JOBS || 5000
);
const handlers=new Map<string,any>();
    const queue=new Queue(queueName,{connection});
    if(isWorker){
        register((
            method:string,
            path:string,
            handler:any
        )=>{
            handlers.set(method+':'+path,handler);
        });
        const worker=new Worker(
            queueName,
            async job=>{
                const handler=handlers.get(job.data.handler);
                if(!handler){
                    throw Error('Unknown queued operation');
                }
                return withTrace(job.data.correlationId || String(job.id), () => handler({
                    body:job.data.body,correlationId:job.data.correlationId,
                    user:job.data.user,
                    headers:{
                        authorization:job.data.authorization
                    },
                    params:{},
                    query:{}
                }));
            },
            {
                connection,
                concurrency:1,
                lockDuration:120000
            }
        );
        worker.on('completed',job=>{
            console.log(JSON.stringify({
                worker:queueName,
                jobId:job.id,correlationId:job.data.correlationId || String(job.id),
                status:'completed'
            }));
        });
        worker.on('failed',(job,error)=>{
            console.error(JSON.stringify({
                worker:queueName,
                jobId:job?.id,
                status:'failed',
                error:error.message
            }));
        });
        console.log(queueName+' worker started');
        return;
    }
    registerRecoveryRoutes(route,queue);
    const events=new QueueEvents(
        queueName,{connection}
    );
    register((
        method:string,
        path:string,
        handler:any
    )=>{
        if(method!=='post'){
            route(method,path,handler);
            return;
        }
        route(method,path,async(r:any)=>{
            await events.waitUntilReady();
const counts=await queue.getJobCounts(
    'waiting','active','delayed','prioritized'
);
const pending=Object.values(counts)
    .reduce((sum,n)=>sum+Number(n),0);
if(pending>=MAX_PENDING){
    throw Error(
        'Queue overloaded. Retry later.'
    );
}
const priority=
    path.includes('/cancel') ? 1 :
    path.includes('/upload') ? 5 : 10;
            const job=await queue.add(
                'process',{
                    handler:method+':'+path,
                    body:r.body,
                    user:r.user,
                    authorization:r.headers.authorization,correlationId:r.correlationId
                },{
                    priority,
                    attempts:8,
                    backoff:{
                        type:'exponential',
                        delay:2000
                    },
                    removeOnComplete:true,
                    removeOnFail:false
                }
            );
            return job.waitUntilFinished(
                events,300000
            );
        });
    });
    route('get','/workers/'+queueName+'/status',
        async(r:any)=>{
        if(r.user?.role!=='admin'){
            throw Error('Administrator required');
        }
        return queue.getJobCounts(
            'waiting','active','completed',
            'failed','delayed'
        );
    });
}