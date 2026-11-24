import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';

export function installAndroidBrand(source,resources) {
  const svg=readFileSync(source,'utf8');
  const panel=svg.match(/<rect\b[^>]*>/)?.[0];
  const glyph=svg.match(/<path\b[^>]*>/)?.[0];
  const attr=(tag,name)=>tag?.match(new RegExp('(?:^| )'+name+'="([^"]+)"'))?.[1];
  const fill=attr(panel,'fill'), stroke=attr(glyph,'stroke');
  const radius=Number(attr(panel,'rx')), weight=Number(attr(glyph,'stroke-width')), shape=attr(glyph,'d');
  if(!svg.includes('viewBox="0 0 108 108"')||!/^#[0-9a-f]{6}$/i.test(fill)||!/^#[0-9a-f]{6}$/i.test(stroke)||
    !Number.isInteger(radius)||radius<1||radius>54||!Number.isInteger(weight)||weight<1||!shape||!/^[MLHVC0-9 ,.-]+$/.test(shape))
    throw new Error('The Kritado mark must use the approved inset vector format.');

  const namespace='xmlns:android="http://schemas.android.com/apk/res/android"';
  const vector=(paths, size=108, viewport=108)=>'<vector '+namespace+' android:width="'+size+'dp" android:height="'+size+'dp"'+
    ' android:viewportWidth="'+viewport+'" android:viewportHeight="'+viewport+'">\n'+paths+'\n</vector>\n';
  const outline=color=>'  <path android:pathData="'+shape+'" android:strokeColor="'+color+'" android:strokeWidth="'+weight+
    '" android:strokeLineCap="round" android:strokeLineJoin="round"/>';
  const r=radius, edge=108-r;
  const corner='A'+r+','+r+' 0 0 1 ';
  const rounded='M'+r+',0 H'+edge+' '+corner+'108,'+r+' V'+edge+' '+corner+edge+',108 H'+r+
    ' '+corner+'0,'+edge+' V'+r+' '+corner+r+',0 Z';

  const drawable=join(resources,'drawable'), adaptive=join(resources,'drawable-v26'), values=join(resources,'values');
  for(const directory of [drawable,adaptive,values])mkdirSync(directory,{recursive:true});
  writeFileSync(join(values,'kritado_brand.xml'),'<resources><color name="kritado_icon_background">'+fill+'</color></resources>\n');
  writeFileSync(join(drawable,'app_icon.xml'),vector('  <path android:fillColor="'+fill+'" android:pathData="'+rounded+'"/>\n'+outline(stroke)));
  writeFileSync(join(drawable,'app_icon_foreground.xml'),vector(
    '  <group android:pivotX="54" android:pivotY="54" android:scaleX="0.667" android:scaleY="0.667">\n'+outline(stroke)+'\n  </group>'));
  writeFileSync(join(drawable,'app_icon_glyph.xml'),vector(
    '  <group android:translateX="-18" android:translateY="-18">\n'+outline('#FFFFFF')+'\n  </group>',24,72));
  writeFileSync(join(adaptive,'app_icon.xml'),'<adaptive-icon '+namespace+'>\n  <background android:drawable="@color/kritado_icon_background"/>\n'+
    '  <foreground android:drawable="@drawable/app_icon_foreground"/>\n  <monochrome android:drawable="@drawable/app_icon_foreground"/>\n</adaptive-icon>\n');
}
