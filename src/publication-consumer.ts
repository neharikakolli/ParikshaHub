import {createHash} from 'node:crypto';
const hash=(value:string)=>
    createHash('sha256')
        .update(value)
        .digest('hex');
export function decodePublicationEvent(event:any){
    const version=Number(event.schema_version);
    if(version===1){
        return event.payload;
    }
    if(version===2){
        return event.payload.data;
    }
    throw Error(
        'Unsupported publication event version: '+version
    );
}
export function registerPublicationConsumer(
    pool:any
){
    let running=false;
    async function processEvents(){
        if(running)return;
        running=true;
        try{
            await pool.query(`
                CREATE TABLE IF NOT EXISTS
                scoring.publication_consumers(
                    event_id TEXT NOT NULL,
                    consumer TEXT NOT NULL,
                    processed_at TIMESTAMPTZ
                        NOT NULL DEFAULT NOW(),
                    PRIMARY KEY(event_id,consumer)
                )
            `);
            const events=await pool.query(`
                SELECT e.*
                FROM scoring.event_history e
                WHERE e.event_type='ResultsPublished'
                  AND NOT EXISTS(
                    SELECT 1
                    FROM scoring.publication_consumers c
                    WHERE c.event_id=e.event_id
                      AND c.consumer='notifications'
                  )
                  AND e.schema_version IN (1,2)
                  AND CASE
                    WHEN e.schema_version=1
                    THEN (
                        e.payload->>'releaseAt'
                    )::timestamptz<=NOW()
                    WHEN e.schema_version=2
                    THEN (
                        e.payload->'data'->>'releaseAt'
                    )::timestamptz<=NOW()
                    ELSE false
                  END
                ORDER BY e.created_at
                LIMIT 10
            `);
            for(const event of events.rows){
                const payload=
                    decodePublicationEvent(event);
                if(!payload?.version ||
                   !Array.isArray(payload.results)){
                    console.error(
                        'Invalid publication event',
                        event.event_id
                    );
                    continue;
                }
                const client=await pool.connect();
                try{
                    await client.query('BEGIN');
                    const claim=await client.query(`
                        INSERT INTO
                        scoring.publication_consumers
                        (event_id,consumer)
                        VALUES($1,'notifications')
                        ON CONFLICT DO NOTHING
                        RETURNING event_id
                    `,[event.event_id]);
                    if(!claim.rowCount){
                        await client.query('ROLLBACK');
                        continue;
                    }
                    for(const candidate of payload.results){
                        const id=hash(JSON.stringify([
                            candidate.id,
                            payload.version,
                            'sms'
                        ]));
                        await client.query(`
                            INSERT INTO scoring.notifications
                            (id,candidate_id,version,channel)
                            VALUES($1,$2,$3,'sms')
                            ON CONFLICT DO NOTHING
                        `,[
                            id,
                            candidate.id,
                            payload.version
                        ]);
                    }
                    await client.query('COMMIT');
                    console.log(JSON.stringify({
                        event:'PublicationEventConsumed',
                        eventId:event.event_id,
                        schemaVersion:event.schema_version,
                        version:payload.version,
                        candidates:payload.results.length
                    }));
                }catch(error){
                    await client.query('ROLLBACK');
                    console.error(error);
                }finally{
                    client.release();
                }
            }
        }catch(error){
            console.error(
                'Publication consumer retry',error
            );
        }finally{
            running=false;
        }
    }
    setInterval(processEvents,3000);
    console.log(
        'Durable publication event consumer started'
    );
}