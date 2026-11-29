export type ImageInfo = { type: "image/jpeg"|"image/png"|"image/webp"; width:number; height:number; bytes:Uint8Array };
const u32=(b:Uint8Array,i:number)=>(b[i]*0x1000000+(b[i+1]<<16)+(b[i+2]<<8)+b[i+3])>>>0;
function dimensions(b:Uint8Array):{type:ImageInfo["type"];width:number;height:number}|null {
  if(b.length>=24&&[137,80,78,71,13,10,26,10].every((v,i)=>b[i]===v))return{type:"image/png",width:u32(b,16),height:u32(b,20)};
  if(b.length>=12&&String.fromCharCode(...b.slice(0,4))==="RIFF"&&String.fromCharCode(...b.slice(8,12))==="WEBP"){
    let p=12;while(p+8<=b.length){const tag=String.fromCharCode(...b.slice(p,p+4)),n=b[p+4]|b[p+5]<<8|b[p+6]<<16|b[p+7]<<24,d=p+8;if(d+n>b.length)break;
      if(tag==="VP8X"&&n>=10)return{type:"image/webp",width:1+b[d+4]+(b[d+5]<<8)+(b[d+6]<<16),height:1+b[d+7]+(b[d+8]<<8)+(b[d+9]<<16)};
      if(tag==="VP8 "&&n>=10)return{type:"image/webp",width:(b[d+6]|b[d+7]<<8)&0x3fff,height:(b[d+8]|b[d+9]<<8)&0x3fff};
      if(tag==="VP8L"&&n>=5){const v=b[d+1]|b[d+2]<<8|b[d+3]<<16|b[d+4]<<24;return{type:"image/webp",width:(v&0x3fff)+1,height:((v>>>14)&0x3fff)+1};}p=d+n+(n&1);
    }return null;
  }
  if(b.length>=4&&b[0]===255&&b[1]===216){let p=2;while(p+4<b.length){if(b[p]!==255){p++;continue;}const m=b[p+1];p+=2;if(m===217||m===218)break;if(m===1||(m>=208&&m<=215))continue;const n=(b[p]<<8)|b[p+1];if(n<2||p+n>b.length)break;if([192,193,194,195,197,198,199,201,202,203,205,206,207].includes(m))return{type:"image/jpeg",height:(b[p+3]<<8)|b[p+4],width:(b[p+5]<<8)|b[p+6]};p+=n;}}
  return null;
}
function join(parts:Uint8Array[]){const n=parts.reduce((a,x)=>a+x.length,0),o=new Uint8Array(n);let p=0;for(const x of parts){o.set(x,p);p+=x.length;}return o;}
function strip(b:Uint8Array,t:ImageInfo["type"]){
  if(t==="image/jpeg"){const a=[b.slice(0,2)];let p=2;while(p+4<=b.length&&b[p]===255){const m=b[p+1];if(m===218){let e=p+2+((b[p+2]<<8)|b[p+3]);while(e+1<b.length&&!(b[e]===255&&b[e+1]===217))e++;a.push(b.slice(p,e+1<b.length?e+2:b.length));break;}const n=(b[p+2]<<8)|b[p+3];if(n<2||p+2+n>b.length){a.push(b.slice(p));break;}if(![225,237,254,226].includes(m))a.push(b.slice(p,p+2+n));p+=2+n;}return join(a);}
  if(t==="image/png"){const a=[b.slice(0,8)];let p=8;while(p+12<=b.length){const n=u32(b,p),tag=String.fromCharCode(...b.slice(p+4,p+8)),e=p+12+n;if(e>b.length)break;if(!["eXIf","tEXt","zTXt","iTXt"].includes(tag))a.push(b.slice(p,e));p=e;if(tag==="IEND")break;}return join(a);}
  const riffEnd=Math.min(b.length,8+((b[4]|b[5]<<8|b[6]<<16|b[7]<<24)>>>0)),a=[b.slice(0,12)];let p=12;while(p+8<=riffEnd){const tag=String.fromCharCode(...b.slice(p,p+4)),n=b[p+4]|b[p+5]<<8|b[p+6]<<16|b[p+7]<<24,e=p+8+n+(n&1);if(e>riffEnd)break;if(!["EXIF","XMP ","ICCP"].includes(tag))a.push(b.slice(p,e));p=e;}const o=join(a);const z=o.length-8;o[4]=z&255;o[5]=(z>>>8)&255;o[6]=(z>>>16)&255;o[7]=(z>>>24)&255;return o;
}
export async function readSafeImage(file:File,maxBytes:number,maxPixels=64_000_000):Promise<ImageInfo>{
  if(file.size>maxBytes)throw new Error("Picture is too large.");const raw=new Uint8Array(await file.arrayBuffer()),d=dimensions(raw);if(!d)throw new Error("Use a valid JPG, PNG or WEBP picture.");if(!d.width||!d.height||d.width*d.height>maxPixels)throw new Error("Picture dimensions are too large.");return{...d,bytes:strip(raw,d.type)};
}
