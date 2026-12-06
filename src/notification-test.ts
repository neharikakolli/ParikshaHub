import pg from 'pg';
import assert from 'node:assert/strict';
const pool = new pg.Pool({
    connectionString: process.env.DATABASE_URL
});
async function main() {
    const response = await fetch(
        'http://application:3000/auth/login',
        {
            method:'POST',
            headers:{'Content-Type':'application/json'},
            body:JSON.stringify({
                email:'admin@parikshahub.com',
                password:process.env.ADMIN_PASSWORD
            })
        }
    );
    const auth = await response.json();
    assert(response.ok && auth.token);
    const headers = {
        'Content-Type':'application/json',
        Authorization:'Bearer '+auth.token
    };
    const version =
        'demo-b8d172e2-5c63-4bc9-a451-765a395d1169-revised';
    const started = await fetch(
        'http://scoring:3000/notifications/start',
        {
            method:'POST',
            headers,
            body:JSON.stringify({version})
        }
    );
    const body = await started.json();
    console.log('Notification start:',body);
    assert(started.ok,JSON.stringify(body));
    for(let i=0;i<24;i++){
        await new Promise(r=>setTimeout(r,5000));
        const stats = await pool.query(`
            SELECT channel,status,COUNT(*)::int AS total
            FROM scoring.notifications
            WHERE version=$1
            AND channel IN ('sms','whatsapp')
            GROUP BY channel,status
            ORDER BY channel,status
        `,[version]);
        console.table(stats.rows);
        const delivered = await pool.query(`
            SELECT COUNT(DISTINCT candidate_id)::int AS total
            FROM scoring.notifications
            WHERE version=$1
            AND channel IN ('sms','whatsapp')
            AND status='delivered'
        `,[version]);
        if(delivered.rows[0].total===23){
            console.log('PASS: All 23 candidates notified');
            const fallback = await pool.query(`
                SELECT COUNT(*)::int AS total
                FROM scoring.notifications
                WHERE version=$1
                AND channel='whatsapp'
                AND status='delivered'
            `,[version]);
            console.log(
                'WhatsApp fallback deliveries:',
                fallback.rows[0].total
            );
            if(fallback.rows[0].total===0){
                console.log(
                    'Fallback not exercised in this sample'
                );
            }else{
                console.log(
                    'PASS: Automatic WhatsApp fallback'
                );
            }
            return;
        }
    }
    throw Error('Notification delivery incomplete');
}
main().catch(e=>{
    console.error(e);
    process.exitCode=1;
}).finally(()=>pool.end());
