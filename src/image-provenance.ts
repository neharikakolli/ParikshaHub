import {createHash} from 'node:crypto';
export function registerImageProvenance(
    route:any,pool:any,put:any
){
    route('post','/upload/image',async(r:any)=>{
        if(!['admin','evaluator'].includes(r.user?.role)){
            throw Error('Authorized scanning staff required');
        }
        const {id,image}=r.body;
        if(
            typeof id!=='string' ||
            !id.trim() ||
            typeof image!=='string' ||
            image.length>10000000
        ){
            throw Error('Invalid image upload');
        }
        const match=image.match(
            /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/=]+)$/
        );
        if(!match){
            throw Error('PNG or JPEG image required');
        }
        const bytes=Buffer.from(match[2],'base64');
        const png=bytes.length>24 &&
            bytes.subarray(0,8).toString('hex')
                ==='89504e470d0a1a0a';
        const jpeg=bytes.length>4 &&
            bytes[0]===255 &&
            bytes[1]===216 &&
            bytes[bytes.length-2]===255 &&
            bytes[bytes.length-1]===217;
        if(
            (match[1]==='png'&&!png) ||
            (match[1]==='jpeg'&&!jpeg)
        ){
            throw Error('Invalid image signature');
        }
        const sha256=createHash('sha256')
            .update(bytes).digest('hex');
        const key='sheet-images/'+sha256+
            (png?'.png':'.jpg');
        const c=await pool.connect();
        try{
            await c.query('BEGIN');
            await c.query(
                'SELECT pg_advisory_xact_lock(hashtext($1))',
                [id]
            );
            const old=await c.query(`
                SELECT * FROM scoring.sheet_images
                WHERE candidate_id=$1
            `,[id]);
            if(old.rowCount){
                if(old.rows[0].sha256!==sha256){
                    throw Error('Original image cannot be replaced');
                }
                await c.query('COMMIT');
                return {
                    id,sha256,
                    status:'already_stored'
                };
            }
            const existing=await c.query(`
                SELECT id FROM scoring.sheets
                WHERE id=$1
            `,[id]);
            if(existing.rowCount){
                throw Error(
                    'Image must be uploaded before sheet completion'
                );
            }
            await put(key,bytes);
            await c.query(`
                INSERT INTO scoring.sheet_images
                (candidate_id,object_key,sha256,media_type)
                VALUES($1,$2,$3,$4)
            `,[id,key,sha256,'image/'+match[1]]);
            await c.query('COMMIT');
            return {id,sha256,status:'stored'};
        }catch(e){
            await c.query('ROLLBACK');
            throw e;
        }finally{
            c.release();
        }
    });
    route('get','/trace/:version/:id',async(r:any)=>{
        if(r.user?.role!=='admin'){
            throw Error('Administrator required');
        }
        const result=await pool.query(`
            SELECT
                t.*,
                i.object_key AS image_object_key,
                i.sha256 AS image_sha256,
                i.media_type,
                a.revision AS normalization_version,
                a.normalization,
                a.reason
            FROM scoring.mark_trace t
            JOIN scoring.publication_audit a
              ON a.version=t.version
            LEFT JOIN scoring.sheet_images i
              ON i.candidate_id=t.candidate_id
            WHERE t.version=$1
            AND t.candidate_id=$2
        `,[r.params.version,r.params.id]);
        if(!result.rowCount){
            throw Error('Mark trace not found');
        }
        return {
            ...result.rows[0],
            imageProvenance:
                result.rows[0].image_sha256
                ?'available':'legacy_json_only'
        };
    });
}