import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import pg from 'pg';
import QRCode from 'qrcode';
import {score} from './core.js';
import {
    S3Client,GetObjectCommand
} from '@aws-sdk/client-s3';
const pool=new pg.Pool({
    connectionString:process.env.DATABASE_URL
});
const s3=new S3Client({
    region:'us-east-1',
    endpoint:process.env.S3_ENDPOINT,
    forcePathStyle:true,
    credentials:{
        accessKeyId:'demoaccess',
        secretAccessKey:'demopassword'
    }
});
async function main(){
    const login=await fetch(
        'http://application:3000/auth/login',{
            method:'POST',
            headers:{'Content-Type':'application/json'},
            body:JSON.stringify({
                email:'admin@parikshahub.com',
                password:process.env.ADMIN_PASSWORD
            })
        }
    );
    assert(login.ok);
    const auth=await login.json();
    async function api(
        service:string,path:string,body?:any
    ){
        const response=await fetch(
            'http://'+service+':3000'+path,{
                method:body===undefined?'GET':'POST',
                headers:{
                    'Content-Type':'application/json',
                    Authorization:'Bearer '+auth.token
                },
                body:body===undefined
                    ?undefined:JSON.stringify(body)
            }
        );
        const text=await response.text();
        assert(response.ok,path+': '+text);
        return JSON.parse(text);
    }
    const id='image-e2e-'+randomUUID();
    const version='image-publication-'+randomUUID();
    const seed=42;
    let state=seed;
    const options=['A','B','C','D',null];
    const answers=Array.from({length:150},()=>{
        state=(
            Math.imul(state,1664525)+1013904223
        )>>>0;
        return options[state%options.length];
    });
    const image=await QRCode.toDataURL(
        JSON.stringify({
            type:'synthetic-demo-answer-sheet',
            id,shift:'1',answers
        })
    );
    const uploaded=await api(
        'simulator','/hub/upload',{
            id,shift:'1',seed,image,
            duplicate:true
        }
    );
    assert.equal(uploaded.status,'Completed');
    console.log('PASS: Scanning hub uploaded image and answers');
    const sheet=await pool.query(`
        SELECT s.*,i.sha256,
               i.object_key AS image_key
        FROM scoring.sheets s
        JOIN scoring.sheet_images i
          ON i.candidate_id=s.id
        WHERE s.id=$1
    `,[id]);
    assert.equal(sheet.rowCount,1);
    assert.deepEqual(sheet.rows[0].answers,answers);
    const stored=await s3.send(
        new GetObjectCommand({
            Bucket:'exam',
            Key:sheet.rows[0].image_key
        })
    );
    const bytes=Buffer.from(
        await stored.Body!.transformToByteArray()
    );
    assert.deepEqual(
        bytes,
        Buffer.from(image.split(',')[1],'base64')
    );
    const sha256=createHash('sha256')
        .update(bytes).digest('hex');
    assert.equal(sha256,sheet.rows[0].sha256);
    console.log('PASS: Original image linked to extracted answers');
    const key=Array(150).fill(['A']);
    await api('scoring','/keys',{version,key});
    let complete=false;
    for(let i=0;i<300;i++){
        const pending=await pool.query(`
            SELECT COUNT(*)::int AS n
            FROM scoring.sheets s
            WHERE NOT EXISTS(
                SELECT 1 FROM scoring.marks m
                WHERE m.id=s.id AND m.version=$1
            )
        `,[version]);
        if(pending.rows[0].n===0){
            complete=true;
            break;
        }
        await new Promise(r=>setTimeout(r,1000));
    }
    assert(complete,'Scoring completion timeout');
    const expected=score(answers,key);
    const marks=await pool.query(`
        SELECT * FROM scoring.marks
        WHERE id=$1 AND version=$2
    `,[id,version]);
    assert.equal(marks.rowCount,1);
    assert.equal(Number(marks.rows[0].raw),expected.raw);
    assert.equal(Number(marks.rows[0].wrong),expected.wrong);
    console.log('PASS: Image-backed answer sheet scored correctly');
    await api('scoring','/publish',{
        version,
        reason:'Image provenance integration verification'
    });
    console.log('PASS: Results published');
    const trace=await api(
        'scoring','/trace/'+version+'/'+id
    );
    assert.equal(trace.imageProvenance,'available');
    assert.equal(trace.image_sha256,sha256);
    assert.equal(trace.key_version,version);
    assert(trace.normalization_version>0);
    assert.equal(Number(trace.raw),expected.raw);
    const overall=trace.normalization.overall;
    const shift=trace.normalization.shifts['1'];
    const normalized=shift.sd===0
        ?overall.mean
        :((expected.raw-shift.mean)/shift.sd)
            *overall.sd+overall.mean;
    assert.equal(
        Number(normalized.toFixed(2)),
        Number(trace.normalized)
    );
    console.log('PASS: Published mark linked to original image');
    console.log('PASS: Answer-key version verified');
    console.log('PASS: Normalization revision verified');
    console.log('PASS: Published marks independently verified');
    console.log('INVARIANT 5 IMAGE INTEGRATION PASSED');
}
main().catch(e=>{
    console.error(e);
    process.exitCode=1;
}).finally(async()=>{
    s3.destroy();
    await pool.end();
});