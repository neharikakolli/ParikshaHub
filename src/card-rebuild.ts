import {randomUUID} from 'node:crypto';
export function registerCardRebuild(route:any,pool:any){
    route('post','/cards/rebuild',async(r:any)=>{
        if(r.user?.role!=='admin'){
            throw Error('Administrator required');
        }
        const result=await pool.query(`
            INSERT INTO allocation.outbox(id,payload)
            SELECT
                $1 || '-' || s.id,
                jsonb_build_object(
                    'id',s.id,
                    'centre',s.centre,
                    'shift',s.shift,
                    'revision',s.revision,
                    'priority',5
                )
            FROM allocation.seats s
            LEFT JOIN allocation.cards c
            ON c.id=s.id
            AND c.revision=s.revision
            WHERE s.centre IS NOT NULL
            AND (c.id IS NULL OR $3::boolean)
            AND ($2::text IS NULL OR s.id=$2)
        `,[
            'rebuild-'+randomUUID(),
            r.body?.id || null, r.body?.force === true
        ]);
        return {queued:result.rowCount};
    });
}