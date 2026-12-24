// Emoticons must be standalone. Leave technical text, paths and links alone.
const faces=new Map(Object.entries({':)':'🙂',':-)':'🙂',':(':'😞',':-(':'😞',':D':'😃',';)':'😉',":'(":'😢','<3':'❤️'}));
const standalone=/(^|\s)(:-?[()]|:D|;\)|:'\(|<3)(?=$|[\s!?,]|\.(?!\d))/g;
function literal(line){
  return /(?:`|:\/\/|^\s{4}|[{}]|=>|^ *(?:https?:|www\.|\[\[file:))/i.test(line);
}
export function emoticons(text){
  if(!text||!/[;:<]/.test(text))return text;
  return text.split('\n').map(line=>literal(line)?line:line.replace(standalone,(_,space,face)=>space+faces.get(face))).join('\n');
}

// Wait for a delimiter so "a <3.14" and a partially typed address stay literal.
export function typedFace(before){
  const line=before.slice(before.lastIndexOf('\n')+1);
  if(literal(line))return;
  const match=/(?:^|\s)(:-?[()]|:D|;\)|:'\(|<3)([ !?,])$/.exec(line);
  if(match)return {original:match[1]+match[2],replacement:faces.get(match[1])+match[2]};
}

export function enableEmoticons(){
  const fields='[data-journal-title],#task-title,#inline-title,#capture-title,#step-rows input,input[name="name"],input[name="title"],input[name="step"],textarea[name="steps"]';
  const pending=new WeakMap();
  document.addEventListener('input',event=>{
    const field=event.target;
    if(!field.matches(fields)||field.selectionStart==null)return;
    pending.delete(field);
    if(!event.isTrusted||event.isComposing||event.inputType!=='insertText')return;
    const end=field.selectionStart, face=typedFace(field.value.slice(0,end));
    if(!face)return;
    const start=end-face.original.length;
    field.setRangeText(face.replacement,start,end,'end');
    pending.set(field,{...face,start,value:field.value});
  },true);
  const undo=event=>{
    const field=event.target,match=pending.get(field);
    if(!match||field.value!==match.value||field.selectionStart!==match.start+match.replacement.length||field.selectionStart!==field.selectionEnd)return;
    if(event.isComposing||!(event.inputType==='historyUndo'||event.key==='Backspace'||(event.ctrlKey||event.metaKey)&&!event.shiftKey&&event.key?.toLowerCase()==='z'))return;
    event.preventDefault();
    field.setRangeText(match.original,match.start,field.selectionStart,'end');
    field.dispatchEvent(new Event('input',{bubbles:true}));
  };
  document.addEventListener('keydown',undo,true);
  document.addEventListener('beforeinput',undo,true);
}
