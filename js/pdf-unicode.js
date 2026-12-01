/* ---------- non-Latin text in PDFs (#20) ---------- */
// jsPDF's built-in fonts cover Latin-1 only, and it can't shape Indic scripts (Punjabi, Tamil...). So any text that is
// still outside Latin-1 after mapping punctuation is drawn by the browser, which shapes every script with the device's
// own fonts, and placed in the PDF as an image. Nothing extra is downloaded. That text isn't selectable in the PDF.
const PDF_PUNCT=[[/[—–]/g,'-'],[/[“”]/g,'"'],[/[‘’]/g,"'"],[/≥/g,'>='],[/·/g,'|']];
function pdfPunct(s){ let t=String(s==null?'':s); for(const [r,v] of PDF_PUNCT) t=t.replace(r,v); return t.replace(/[\x00-\x09\x0B-\x1F\x7F]/g,''); }
function needsUnicode(s){ return /[^\x00-\xFF]/.test(s); }
function canvasTextRender(){
  const scale=3, font=(size,bold)=>`${bold?'600 ':''}${size*scale}px system-ui, "Noto Sans", "Segoe UI", sans-serif`;
  const ctx=document.createElement('canvas').getContext('2d');
  const measure=(t,size,bold)=>{ ctx.font=font(size,bold); return ctx.measureText(t).width/scale; };
  const render=(t,size,bold,color)=>{
    const w=Math.max(1,measure(t,size,bold)), ascent=size, h=size*1.35;
    const c=document.createElement('canvas'); c.width=Math.ceil(w*scale)+2; c.height=Math.ceil(h*scale);
    const g=c.getContext('2d'); g.font=font(size,bold); g.fillStyle=color||'#000'; g.textBaseline='alphabetic';
    g.fillText(t,0,ascent*scale);
    return {data:c.toDataURL('image/png'), w:c.width/scale, h:c.height/scale, ascent};
  };
  render.measure=measure; return render;
}
function pdfWrap(t,maxWidth,size,bold,measure){
  if(!maxWidth||measure(t,size,bold)<=maxWidth) return [t];
  const out=[]; let line='';
  for(const word of t.split(/(\s+)/)){
    if(line&&measure((line+word).trimEnd(),size,bold)>maxWidth){ out.push(line.trimEnd()); line=word.trimStart(); }
    else line+=word;
    while(line&&measure(line,size,bold)>maxWidth&&line.length>1){       // one long run (e.g. CJK with no spaces)
      let i=line.length-1; while(i>1&&measure(line.slice(0,i),size,bold)>maxWidth) i--;
      out.push(line.slice(0,i)); line=line.slice(i);
    }
  }
  if(line.trim()) out.push(line.trimEnd());
  return out;
}
function pdfUnicode(doc,render){
  const orig=doc.text.bind(doc); let r=render; const cache=new Map();
  doc.text=function(text,x,y,opts){
    const arr=(Array.isArray(text)?text:[text]).map(pdfPunct);
    if(!arr.some(needsUnicode)) return orig(Array.isArray(text)?arr:arr[0],x,y,opts);
    r=r||canvasTextRender();
    const size=doc.getFontSize(), lh=size*(doc.getLineHeightFactor?doc.getLineHeightFactor():1.15);
    const bold=/bold/i.test(((doc.getFont&&doc.getFont())||{}).fontStyle||''), color=doc.getTextColor&&doc.getTextColor();
    const lines=arr.flatMap(t=>pdfWrap(t,opts&&opts.maxWidth,size,bold,r.measure));
    lines.forEach((ln,i)=>{
      const key=[ln,size,bold,color].join('|');
      if(!cache.has(key)) cache.set(key,Object.assign(r(ln,size,bold,color),{alias:'u'+cache.size}));
      const im=cache.get(key), a=opts&&opts.align;   // one image per distinct text, reused by alias
      const lx=a==='center'?x-im.w/2:a==='right'?x-im.w:x;
      doc.addImage(im.data,'PNG',lx,y+i*lh-im.ascent,im.w,im.h,im.alias,'FAST');
    });
    return doc;
  };
  return doc;
}
// Download file name from a person's name; falls back when nothing Latin is left (e.g. 李明 → "applicant").
function fileSlug(name,fallback){ return String(name||'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')||fallback; }
// Wrap the jsPDF constructor once so every PDF the app makes gets this.
function installPdfUnicode(lib){
  if(!lib||!lib.jsPDF||lib.jsPDF.__unicode) return;
  const Orig=lib.jsPDF;
  function UnicodePDF(...a){ return pdfUnicode(new Orig(...a)); }
  Object.assign(UnicodePDF,Orig); UnicodePDF.prototype=Orig.prototype; UnicodePDF.__unicode=true;
  lib.jsPDF=UnicodePDF;
}
if(typeof window!=='undefined') installPdfUnicode(window.jspdf);
/* ---------- end non-Latin text in PDFs ---------- */
