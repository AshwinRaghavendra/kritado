import assert from 'node:assert/strict';

export default async function run(page){
  const requested=[];
  page.on('request',request=>{
    if(/\/(Shobhika|NotoSerifKannada|NotoSerifTelugu)\./.test(request.url()))requested.push(request.url());
  });
  await page.setViewportSize({width:390,height:844});
  await page.addInitScript(()=>Object.defineProperty(navigator,'platform',{value:'MacIntel'}));
  await page.goto(new URL('./sample.html',page.url()).href);
  await page.getByRole('heading',{name:'Today',exact:true}).waitFor();
  await page.getByRole('button',{name:'Journal',exact:true}).first().click();
  await page.locator('.nav-add[data-action=start-writing]:visible').click();
  const editor=page.locator('.journal-writing-field .rich-input');
  await editor.fill('Morning notes');
  assert.ok(await editor.evaluate(el=>el.dispatchEvent(new KeyboardEvent('keydown',
    {key:'k',ctrlKey:true,bubbles:true,cancelable:true}))),
    'Apple Control+K stays available for native text editing');
  await page.evaluate(()=>document.fonts.ready);
  assert.deepEqual(requested,[],'An English entry should not load script fonts');

  // Inspect actual glyphs. A computed font stack can pass even when every
  // requested face is missing and the OS silently substitutes another font.
  const client=await page.context().newCDPSession(page);
  await client.send('DOM.enable');
  await client.send('CSS.enable');
  const {root}=await client.send('DOM.getDocument');
  const sample='Notes नमस्ते प्रार्थना ऋ॒षि ಕನ್ನಡ ಶ್ರೀ ಕ॑ తెలుగు శ్రీ క॒';
  await editor.fill(sample);
  await editor.evaluate(async el=>{el.getBoundingClientRect();await document.fonts.ready;});
  assert.equal(new Set(requested).size,3);
  await page.locator('[data-action=journal-save]:visible').click();
  const body=page.locator('.journal-reading:visible');
  await body.waitFor();
  const fonts=async selector=>{
    await page.locator(selector).evaluate(async el=>{el.getBoundingClientRect();await document.fonts.ready;});
    const {nodeId}=await client.send('DOM.querySelector',{nodeId:root.nodeId,selector});
    const result=await client.send('CSS.getPlatformFontsForNode',{nodeId});
    return result.fonts.filter(f=>f.isCustomFont).map(f=>f.postScriptName);
  };
  // Latin PostScript name, then the Devanagari, Kannada and Telugu percentages.
  const choices={
    ubuntu:['UbuntuSans',99,105,115],atkinson:['AtkinsonHyperlegible',95,101,111],
    noto:['NotoSerif',102,108,119],tiro:['TiroDevaSanskrit',96,102,112]
  };
  for(const [choice,[latin,...sizes]] of Object.entries(choices)){
    await page.evaluate(font=>{
      document.documentElement.dataset.text='normal';
      document.documentElement.dataset.font=font;
      if(font==='tiro')document.documentElement.dataset.palette='nakshatra';
    },choice);
    const rendered=await fonts('.journal-reading p');
    assert.equal(rendered.length,4,'One Latin face and three script faces');
    for(const name of [latin,'Shobhika','NotoSerifKannada','NotoSerifTelugu']){
      assert.ok(rendered.some(face=>face.startsWith(name)),choice+' should render '+name+' in '+rendered);
    }
    const {heights,scales,normal,large}=await body.evaluate(async el=>{
      const family=getComputedStyle(el).fontFamily;
      const ctx=document.createElement('canvas').getContext('2d');
      const faces=await document.fonts.load('500 100px '+family,'कಕక');
      const scales=['Shobhika','Noto Serif Kannada','Noto Serif Telugu'].map(name=>
        parseFloat(faces.find(f=>f.family.includes(name))?.sizeAdjust));
      // Compare actual letter bodies. A high accent can hide undersized text.
      ctx.font='500 100px '+family;
      const heights=['H','कमलनसत','x','ಲ','ల'].map(word=>ctx.measureText(word).actualBoundingBoxAscent);
      const measure=text=>{
        document.documentElement.dataset.text=text;
        const style=getComputedStyle(el);
        // Measure the scale independently of platform-specific glyph hinting.
        // Sample at high resolution and convert advances back to CSS pixels.
        const size=parseFloat(style.fontSize),resolution=32;
        ctx.textRendering='geometricPrecision';
        ctx.font=style.fontWeight+' '+(size*resolution)+'px '+style.fontFamily;
        const widths=['Notes','प्रार्थना','ಕನ್ನಡ','తెలుగు'].map(word=>ctx.measureText(word).width/resolution);
        return {size,widths,rootSize:parseFloat(getComputedStyle(document.documentElement).fontSize)};
      };
      return {heights,scales,normal:measure('normal'),large:measure('large')};
    });
    assert.deepEqual(scales,sizes,choice+' script sizes');
    // The root scales by 12.5%. The journal also uses a viewport component.
    assert.ok(Math.abs(large.rootSize/normal.rootSize-1.125)<0.001,choice+' larger text multiplier');
    assert.ok(large.size>normal.size,choice+' journal text grows');
    assert.deepEqual((await fonts('.journal-reading p')).sort(),rendered.sort(),choice+' faces at larger size');
    normal.widths.forEach((width,i)=>{
      const expected=width*large.size/normal.size;
      assert.ok(Math.abs(large.widths[i]-expected)<0.5,
        choice+' text scaling for run '+i+': expected '+expected+', got '+large.widths[i]);
    });
    const [capital,headline,x,kannada,telugu]=heights;
    assert.ok(Math.abs(capital-headline)<=7,choice+' headline height: '+heights);
    assert.ok(Math.abs(kannada-telugu)<=3,choice+' round letter heights: '+heights);
    for(const height of [kannada,telugu]){
      assert.ok(height>=x-1&&height<capital,choice+' lowercase comparison: '+heights);
    }
    assert.equal(await body.innerText(),sample);
  }
  assert.equal(new Set(requested).size,3,'Changing Latin fonts reuses the same three font files');
  await client.detach();
}
