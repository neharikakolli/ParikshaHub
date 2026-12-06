import {deflateSync} from 'node:zlib';
import {createHash} from 'node:crypto';
function crc32(buffer:Buffer){
    let crc=0xffffffff;
    for(const byte of buffer){
        crc^=byte;
        for(let i=0;i<8;i++){
            crc=(crc>>>1)^(
                (crc&1)?0xedb88320:0
            );
        }
    }
    return (crc^0xffffffff)>>>0;
}
function chunk(type:string,data:Buffer){
    const name=Buffer.from(type);
    const length=Buffer.alloc(4);
    const crc=Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    crc.writeUInt32BE(
        crc32(Buffer.concat([name,data]))
    );
    return Buffer.concat([
        length,name,data,crc
    ]);
}
export function generateOMR(
    id:string,
    shift:string,
    answers:(string|null)[]
){
    if(answers.length!==150){
        throw Error('150 answers required');
    }
    const width=900;
    const height=1100;
    const pixels=Buffer.alloc(
        width*height,255
    );
    function pixel(x:number,y:number,v:number){
        if(x>=0 && x<width &&
           y>=0 && y<height){
            pixels[y*width+x]=v;
        }
    }
    function rectangle(
        x:number,y:number,w:number,h:number
    ){
        for(let dy=0;dy<h;dy++){
            for(let dx=0;dx<w;dx++){
                pixel(x+dx,y+dy,0);
            }
        }
    }
    // Registration markers
    rectangle(25,25,25,25);
    rectangle(width-50,25,25,25);
    rectangle(25,height-50,25,25);
    rectangle(width-50,height-50,25,25);
    // Deterministic sheet identifier
    const digest=createHash('sha256')
        .update(id+'|'+shift)
        .digest();
    for(let i=0;i<256;i++){
        if(digest[i>>3]&(1<<(i%8))){
            rectangle(
                65+(i%128)*6,
                55+Math.floor(i/128)*18,
                4,14
            );
        }
    }
    // 150 questions in three columns
    for(let q=0;q<150;q++){
        const column=Math.floor(q/50);
        const row=q%50;
        const x=65+column*280;
        const y=120+row*18;
        for(let a=0;a<4;a++){
            const cx=x+35+a*45;
            const selected=
                answers[q]==='ABCD'[a];
            for(let dy=-7;dy<=7;dy++){
                for(let dx=-7;dx<=7;dx++){
                    const d=dx*dx+dy*dy;
                    if(
                        (d>=30 && d<=49) ||
                        (selected && d<=49)
                    ){
                        pixel(cx+dx,y+dy,0);
                    }
                }
            }
        }
    }
    const raw=Buffer.alloc(
        (width+1)*height
    );
    for(let y=0;y<height;y++){
        pixels.copy(
            raw,
            y*(width+1)+1,
            y*width,
            (y+1)*width
        );
    }
    const header=Buffer.alloc(13);
    header.writeUInt32BE(width,0);
    header.writeUInt32BE(height,4);
    header[8]=8;
    header[9]=0;
    const png=Buffer.concat([
        Buffer.from([
            137,80,78,71,13,10,26,10
        ]),
        chunk('IHDR',header),
        chunk('IDAT',deflateSync(raw)),
        chunk('IEND',Buffer.alloc(0))
    ]);
    return 'data:image/png;base64,'+
        png.toString('base64');
}