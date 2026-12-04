// English BERT WordPiece followed by mean pooling and L2 normalization.
// The packaged Potion table already contains the distilled token weights.
export function createEncoder(tokens, values) {
  const vocab=new Map(tokens.map((token,id)=>[token,id]));
  const width=64;
  if(values.length!==tokens.length*width)throw Error('Invalid embedding table.');
  return function encode(text) {
    const words=text.toLowerCase().normalize('NFD').replace(/\p{M}/gu,'')
      .match(/[\p{L}\p{N}]+|[^\s\p{L}\p{N}\p{C}]/gu)||[];
    const vector=new Float32Array(width);
    for(const word of words){
      if(word.length>100)continue;
      let start=0;
      const ids=[];
      while(start<word.length){
        let end=word.length,id;
        while(end>start){
          id=vocab.get((start?'##':'')+word.slice(start,end));
          if(id!==undefined)break;
          end--;
        }
        if(id===undefined)break;
        ids.push(id);start=end;
      }
      if(start!==word.length)continue;
      for(const id of ids){
        const offset=id*width;
        for(let i=0;i<width;i++)vector[i]+=values[offset+i];
      }
    }
    const norm=Math.hypot(...vector);
    if(!norm)return null;
    for(let i=0;i<width;i++)vector[i]/=norm;
    return vector;
  };
}

// Workspace updates replace task objects. Weak keys let removed tasks and their
// vectors go away together, without storing search data on disk.
const titleVectors=new WeakMap();

export async function relatedTasks(query,rows,isCurrent) {
  if(!isCurrent())return [];
  const {encode}=await import('./potion.js');
  if(!isCurrent())return [];
  const needle=encode(query), best=[];
  if(!needle)return best;
  let deadline=performance.now()+8;
  for(const task of rows){
    if(performance.now()>=deadline){
      await new Promise(resolve=>setTimeout(resolve,0));
      if(!isCurrent())return [];
      deadline=performance.now()+8;
    }
    let cached=titleVectors.get(task);
    if(!cached||cached.title!==task.title){
      cached={title:task.title,vector:encode(task.title)};
      titleVectors.set(task,cached);
    }
    const vector=cached.vector;
    if(!vector)continue;
    let score=0;
    for(let i=0;i<needle.length;i++)score+=needle[i]*vector[i];
    if(score<0.35)continue;
    if(best.length===5&&score<=best[4].score)continue;
    best.push({task,score});best.sort((a,b)=>b.score-a.score||a.task.id.localeCompare(b.task.id));
    if(best.length>5)best.pop();
  }
  return best;
}
