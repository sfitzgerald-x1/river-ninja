// The four monochrome planes carry data, not pigment. Decode before the first
// draw, using a software canvas; only the original RGBA8 array reaches WebGL.
async function unpack(blob:Blob){
  const header=new DataView(await blob.slice(0,30).arrayBuffer());
  if(header.getUint32(12)!==0x56503820 || header.getUint32(4,true)+8!==blob.size ||
    header.getUint16(26,true)!==2048 || header.getUint16(28,true)!==4096) throw Error('Invalid WebP');
  const image=await createImageBitmap(blob.slice(0,blob.size,'image/webp'),{colorSpaceConversion:'none'});
  try {
    const ctx=new OffscreenCanvas(2048,512).getContext('2d',{willReadFrequently:true})!;
    const bytes=new Uint8Array(8*512*512*4);
    for(let layer=0;layer<8;layer++){
      ctx.drawImage(image,0,-layer*512);
      const {data}=ctx.getImageData(0,0,2048,512);
      for(let y=0;y<512;y++) for(let x=0;x<512;x++){
        const i=4*(y*2048+x),j=4*((layer*512+y)*512+x);
        bytes[j]=data[i]; bytes[j+1]=data[i+2048]; bytes[j+2]=data[i+4096]; bytes[j+3]=data[i+6144];
      }
    }
    return bytes.buffer;
  } finally { image.close(); }
}
self.onmessage=({data})=>unpack(data).then(buffer=>self.postMessage(buffer,{transfer:[buffer]}),()=>self.postMessage(null));
