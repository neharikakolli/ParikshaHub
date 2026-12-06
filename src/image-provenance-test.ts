import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import pg from 'pg';
import QRCode from 'qrcode';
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
    const id='image-test-'+randomUUID();
    const image=await QRCode.toDataURL(
        'Synthetic answer sheet '+id
    );
    async function upload(image:string){
        return fetch(
            'http://scoring:3000/upload/image',{
                method:'POST',
                headers:{
                    'Content-Type':'application/json',
                    Authorization:'Bearer '+auth.token
                },
                body:JSON.stringify({id,image})
            }
        );
    }
    const first=await upload(image);
    const result=await first.json();
    assert(first.ok,JSON.stringify(result));
    const repeat=await upload(image);
    assert(repeat.ok);
    assert.equal(
        (await repeat.json()).status,
        'already_stored'
    );
    const different=await QRCode.toDataURL(
        'Different image '+id
    );
    const replacement=await upload(different);
    assert(!replacement.ok);
    const row=await pool.query(`
        SELECT * FROM scoring.sheet_images
        WHERE candidate_id=$1
    `,[id]);
    assert.equal(row.rowCount,1);
    const record=row.rows[0];
    const object=await s3.send(
        new GetObjectCommand({
            Bucket:'exam',
            Key:record.object_key
        })
    );
    const stored=Buffer.from(
        await object.Body!.transformToByteArray()
    );
    const original=Buffer.from(
        image.split(',')[1],'base64'
    );
    assert.deepEqual(stored,original);
    assert.equal(
        createHash('sha256')
            .update(stored).digest('hex'),
        record.sha256
    );
    console.log('PASS: Original PNG stored');
    console.log('PASS: Exact original bytes recovered');
    console.log('PASS: SHA-256 image integrity');
    console.log('PASS: Duplicate upload idempotent');
    console.log('PASS: Image replacement rejected');
    console.log('IMAGE STORAGE VERIFICATION PASSED');
}
main().catch(e=>{
    console.error(e);
    process.exitCode=1;
}).finally(async()=>{
    s3.destroy();
    await pool.end();
});