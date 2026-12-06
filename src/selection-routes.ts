import {createHash} from 'node:crypto';
export function registerSelectionRoutes(
    route:any,pool:any
){
    route('get','/selection/verify/:version/:id',
        async(r:any)=>{
        if(r.user?.role!=='admin' &&
           r.user?.id!==r.params.id){
            throw Error('Access denied');
        }
        const latest=await pool.query(`
            SELECT a.version,a.revision
            FROM scoring.publication_audit a
            JOIN scoring.publications p
              ON p.version=a.version
            WHERE p.release_at<=public.exam_now()
            ORDER BY a.revision DESC
            LIMIT 1
        `);
        if(!latest.rowCount ||
           latest.rows[0].version!==r.params.version){
            return {valid:false,status:'superseded'};
        }
        const result=await pool.query(`
            SELECT merit_rank
            FROM scoring.mark_trace
            WHERE version=$1 AND candidate_id=$2
        `,[r.params.version,r.params.id]);
        if(!result.rowCount){
            return {valid:false,status:'not_found'};
        }
        const withdrawn=await pool.query(`
            SELECT event_id
            FROM scoring.event_history
            WHERE event_type='SelectionWithdrawn'
              AND payload->>'candidateId'=$1
        `,[r.params.id]);
        if(withdrawn.rowCount){
            return {valid:false,status:'withdrawn'};
        }
        const rank=Number(result.rows[0].merit_rank);
        return {
            valid:Number.isInteger(rank) && rank>0 && rank<=3200,
            status:Number.isInteger(rank) && rank>0 && rank<=3200?'selected':'not_selected',
            version:r.params.version
        };
    });
    route('post','/selection/withdraw',
        async(r:any)=>{
        if(r.user?.role!=='admin'){
            throw Error('Administrator required');
        }
        const {id,reason}=r.body;
        if(typeof id!=='string' || !id.trim() ||
           typeof reason!=='string' || !reason.trim()){
            throw Error('Candidate and reason required');
        }
        const eventId=createHash('sha256')
            .update('SelectionWithdrawn:'+id)
            .digest('hex');
        await pool.query(`
            INSERT INTO scoring.event_history
            (event_id,event_type,schema_version,payload)
            VALUES($1,'SelectionWithdrawn',1,$2)
            ON CONFLICT DO NOTHING
        `,[eventId,JSON.stringify({
            candidateId:id,reason
        })]);
        return {status:'withdrawn'};
    });
}