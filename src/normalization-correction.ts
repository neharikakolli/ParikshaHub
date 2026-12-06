import {rankResults} from './merit.js';
import {createHash} from 'node:crypto';
export function registerNormalizationCorrection(
    route:any,pool:any
){
    route('post','/normalization/correct',async(req:any)=>{
        if(req.user?.role!=='admin'){
            throw Error('Administrator required');
        }
        const {
            previousVersion,
            version,
            reason,
            corrections
        }=req.body;
        if(
            typeof version!=='string' ||
            !version.trim() ||
            typeof previousVersion!=='string' ||
            version===previousVersion ||
            typeof reason!=='string' ||
            !reason.trim() ||
            !corrections ||
            typeof corrections!=='object' ||
            !Object.keys(corrections).length
        ){
            throw Error('Invalid correction request');
        }
        const c=await pool.connect();
        try{
            await c.query('BEGIN');
            await c.query(`
                LOCK TABLE scoring.publication_audit
                IN EXCLUSIVE MODE
            `);
            const source=await c.query(`
                SELECT p.data,a.normalization,a.revision
                FROM scoring.publications p
                JOIN scoring.publication_audit a
                  ON a.version=p.version
                WHERE p.version=$1
                AND p.release_at<=public.exam_now()
            `,[previousVersion]);
            if(!source.rowCount){
                throw Error('Released source required');
            }
            const old=source.rows[0];
            const normalization=JSON.parse(
                JSON.stringify(old.normalization)
            );
            for(const [shift,value] of
                Object.entries(corrections)){
                const v=value as any;
                if(
                    !normalization.shifts[shift] ||
                    !Number.isFinite(v.mean) ||
                    !Number.isFinite(v.sd) ||
                    v.sd<0
                ){
                    throw Error('Invalid shift statistics');
                }
                normalization.shifts[shift]={
                    ...normalization.shifts[shift],
                    mean:v.mean,
                    sd:v.sd
                };
            }
            normalization.correction={
                previousVersion,
                reason,
                corrections
            };
            const results=rankResults(
                old.data.map((r:any)=>{
                    const s=normalization.shifts[
                        String(r.shift)
                    ];
                    const overall=normalization.overall;
                    const normalized=s.sd===0
                        ? overall.mean
                        : (
                            (Number(r.raw)-s.mean)/s.sd
                        )*overall.sd+overall.mean;
                    return {
                        ...r,
                        normalized:Number(
                            normalized.toFixed(2)
                        )
                    };
                })
            );
            const latest=await c.query(`
                SELECT COALESCE(MAX(revision),0)+1 AS n
                FROM scoring.publication_audit
            `);
            const revision=Number(latest.rows[0].n);
            await c.query(`
                INSERT INTO scoring.publications
                (version,data,release_at,reason)
                VALUES($1,$2,NOW(),$3)
            `,[version,JSON.stringify(results),reason]);
            await c.query(`
                INSERT INTO scoring.publication_audit
                (version,revision,previous_version,
                 reason,normalization)
                VALUES($1,$2,$3,$4,$5)
            `,[
                version,revision,previousVersion,
                reason,JSON.stringify(normalization)
            ]);
            await c.query(`
                INSERT INTO scoring.mark_trace
                (version,candidate_id,sheet_object_key,
                 key_version,shift,raw,wrong,normalized,
                 merit_rank,previous_rank)
                SELECT
                    $1,t.candidate_id,t.sheet_object_key,
                    t.key_version,t.shift,t.raw,t.wrong,
                    (r->>'normalized')::numeric,
                    (r->>'rank')::integer,t.merit_rank
                FROM scoring.mark_trace t
                JOIN jsonb_array_elements($2::jsonb) r
                  ON r->>'id'=t.candidate_id
                WHERE t.version=$3
            `,[
                version,JSON.stringify(results),
                previousVersion
            ]);
            await c.query(`
                INSERT INTO scoring.result_read_model
                (version,candidate_id,data,release_at)
                SELECT p.version,r->>'id',r,p.release_at
                FROM scoring.publications p
                CROSS JOIN LATERAL
                    jsonb_array_elements(p.data) r
                WHERE p.version=$1
            `,[version]);
            await c.query(`
                INSERT INTO scoring.event_history
                (event_id,event_type,schema_version,payload)
                SELECT $1,'ResultsPublished',1,
                    jsonb_build_object(
                        'version',version,
                        'results',data,
                        'releaseAt',release_at,
                        'reason',reason,
                        'publishedAt',published_at
                    )
                FROM scoring.publications
                WHERE version=$2
            `,[
                createHash('sha256')
                    .update('ResultsPublished:'+version)
                    .digest('hex'),
                version
            ]);
            await c.query('COMMIT');
            return {
                version,revision,
                candidates:results.length
            };
        }catch(e){
            await c.query('ROLLBACK');
            throw e;
        }finally{
            c.release();
        }
    });
}