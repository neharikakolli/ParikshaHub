import pg from 'pg';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
const pool = new pg.Pool({
    connectionString:process.env.DATABASE_URL
});
const hash = (s:string) =>
    createHash('sha256').update(s).digest('hex');
async function main(){
    const version = 'fallback-test-'+randomUUID();
    const candidate = '91df9896-2b52-48fe-9919-5326edbc4eed';
    let smsId = '';
    for(let i=0;i<10000;i++){
        const id = hash(version+':'+i);
        if(parseInt(hash(id).slice(0,8),16)%100<2){
            smsId=id;
            break;
        }
    }
    assert(smsId,'Unable to generate SMS failure');
    console.log('PASS: Deterministic SMS failure selected');
    await pool.query(`
        INSERT INTO scoring.notifications
        (id,candidate_id,version,channel)
        VALUES($1,$2,$3,'sms')
    `,[smsId,candidate,version]);
    for(let i=0;i<30;i++){
        await new Promise(r=>setTimeout(r,2000));
        const result = await pool.query(`
            SELECT channel,status,attempts
            FROM scoring.notifications
            WHERE version=$1
            ORDER BY channel
        `,[version]);
        console.table(result.rows);
        const sms = result.rows.find(
            r=>r.channel==='sms'
        );
        const whatsapp = result.rows.find(
            r=>r.channel==='whatsapp'
        );
        if(sms?.status==='fallback' &&
           whatsapp?.status==='delivered'){
            assert.equal(result.rowCount,2);
            const vendor = await pool.query(`
                SELECT channel,delivered
                FROM simulator.deliveries
                WHERE id IN (
                    SELECT id
                    FROM scoring.notifications
                    WHERE version=$1
                )
            `,[version]);
            console.table(vendor.rows);
            assert.equal(vendor.rowCount,2);
            assert(vendor.rows.some(
                r=>r.channel==='sms'&&!r.delivered
            ));
            assert(vendor.rows.some(
                r=>r.channel==='whatsapp'&&r.delivered
            ));
            console.log('PASS: SMS failure detected');
            console.log('PASS: Automatic WhatsApp fallback');
            console.log('PASS: One vendor record per channel');
            return;
        }
    }
    throw Error('Automatic fallback incomplete');
}
main().catch(e=>{
    console.error(e);
    process.exitCode=1;
}).finally(()=>pool.end());
