import {MAX_FILE} from './model.js';
import {previewImagePixels} from './phase1.js';

// Decode a bounded local image and export only visible pixels. The encoder does not copy source metadata.
export async function cleanImage(mime,base64,budget){
  if(!['image/jpeg','image/png','image/webp'].includes(mime)||typeof base64!=='string'||base64.length>Math.ceil(MAX_FILE/3)*4)throw Error('The selected image is damaged or too large.');
  const declared=previewImagePixels(mime,base64);
  if(!declared||(budget.pixels+=declared)>90000000)throw Error('Choose fewer or smaller images.');
  const image=new Image();
  image.src='data:'+mime+';base64,'+base64;
  await image.decode();
  const pixels=image.naturalWidth*image.naturalHeight;
  if(pixels!==declared)throw Error('Choose fewer or smaller images.');
  const scale=Math.min(1,2000/Math.max(image.naturalWidth,image.naturalHeight));
  const canvas=document.createElement('canvas');
  canvas.width=Math.max(1,Math.round(image.naturalWidth*scale));canvas.height=Math.max(1,Math.round(image.naturalHeight*scale));
  try{
    const ctx=canvas.getContext('2d');
    ctx.drawImage(image,0,0,canvas.width,canvas.height);
    const type=mime==='image/jpeg'?'image/jpeg':'image/png';
    const data=canvas.toDataURL(type,0.9).split(',')[1];
    if(!data||data.length>Math.ceil(MAX_FILE/3)*4||(budget.bytes+=data.length)>16*1024*1024)throw Error('These images are too large to share together.');
    return {mime:type,base64:data};
  }finally{canvas.width=canvas.height=0;}
}
export function pageNumbers(input){
  const pages=new Set();
  for(const item of input.replaceAll('–','-').split(',')){
    const match=/^\s*([1-9]\d{0,4})(?:\s*-\s*([1-9]\d{0,4}))?\s*$/.exec(item);
    if(!match)throw Error('Enter PDF pages such as 1, 3-5.');
    const first=Number(match[1]),last=Number(match[2]||first);
    if(last<first||last-first>=25)throw Error('Choose up to 25 PDF pages in ascending ranges.');
    for(let n=first;n<=last;n++)pages.add(n);
    if(pages.size>25)throw Error('Choose up to 25 pages per attachment.');
  }
  return [...pages].sort((a,b)=>a-b);
}
