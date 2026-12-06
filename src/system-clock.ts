export function registerClockRoutes(route:any,pool:any){
    route('get','/clock',async(r:any)=>{
        if(r.user?.role!=='admin'){
            throw Error('Administrator required');
        }
        const result=await pool.query(`
            SELECT public.exam_now() AS now,
            fixed_time
            FROM public.system_clock
            WHERE id=1
        `);
        return result.rows[0];
    });
    route('post','/clock/set',async(r:any)=>{
        if(r.user?.role!=='admin'){
            throw Error('Administrator required');
        }
        const value=r.body?.time;
        if(value!==null &&
           (typeof value!=='string' ||
           !Number.isFinite(Date.parse(value)))){
            throw Error('Valid timestamp or null required');
        }
        await pool.query(`
            UPDATE public.system_clock
            SET fixed_time=$1
            WHERE id=1
        `,[value]);
        return {
            mode:value===null?'real':'fixed',
            time:value
        };
    });
}