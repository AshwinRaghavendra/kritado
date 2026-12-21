import {dateOf,dayKey} from './model.js';

export const $ = id => document.getElementById(id);
// Some keyboards send a composition boundary key before isComposing changes.
export const composing = event => event.isComposing || event.keyCode === 229;
// Keep the preview within its UTF-16 budget without splitting a surrogate pair.
export function previewSlice(text,start,end) {
  return text.slice(start,end).replace(/^[\uDC00-\uDFFF]|[\uD800-\uDBFF]$/g,'');
}
export const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
// Names are selected by the UI. All symbols are bundled in the local document.
export function icon(name) {
  const id=escape(name);
  return '<svg class="ui-icon icon-'+id+'" aria-hidden="true" focusable="false" viewBox="0 0 24 24"><use href="#ki-'+id+'"></use></svg>';
}
export const fmt = (date, options) => dateOf(date).toLocaleDateString(undefined, options);
export const longDate = date => fmt(date, { weekday:'long',month:'long',day:'numeric',year:'numeric' });
export const now = () => dayKey();
export const weekDayFormat = new Intl.DateTimeFormat(undefined,{weekday:'short'});
export const timeFormat = new Intl.DateTimeFormat(undefined,{hour:'numeric',minute:'2-digit'});

export function formatClock(day,time,minutes=0) {
  if (!day||!time) return '';
  const date=new Date(day+'T'+time);
  if (!Number.isFinite(date.valueOf())) return time;
  return minutes ? timeFormat.format(date)+' – '+timeFormat.format(new Date(date.getTime()+minutes*60000)) : timeFormat.format(date);
}

export function formError(){return '<p class="form-error" id="form-error" role="alert" hidden></p>';}
