const fileInput = document.getElementById('fileInput');
const dropZone = document.getElementById('dropZone');
const imagePreview = document.getElementById('imagePreview');
const scanButton = document.getElementById('scanButton');
const statusBox = document.getElementById('status');
const progressWrap = document.getElementById('progressWrap');
const progressBar = document.getElementById('progressBar');
const progressLabel = document.getElementById('progressLabel');
const progressPercent = document.getElementById('progressPercent');
const resultTable = document.getElementById('resultTable');
let selectedFile = null;
let extractedRows = [];
let columnNames = [];
let ocrWords = [];

fileInput.addEventListener('change', e => loadImage(e.target.files[0]));
['dragenter','dragover'].forEach(evt => dropZone.addEventListener(evt, e => {e.preventDefault();dropZone.classList.add('dragging');}));
['dragleave','drop'].forEach(evt => dropZone.addEventListener(evt, e => {e.preventDefault();dropZone.classList.remove('dragging');}));
dropZone.addEventListener('drop', e => loadImage(e.dataTransfer.files[0]));
document.getElementById('rowTolerance').addEventListener('input', e => {
  document.getElementById('toleranceValue').textContent = e.target.value + '%';
});
scanButton.addEventListener('click', runExtraction);
document.getElementById('downloadButton').addEventListener('click', downloadExcel);
document.getElementById('copyButton').addEventListener('click', copyData);
document.getElementById('resetButton').addEventListener('click', resetAll);

function setStatus(message, type='') {
  statusBox.textContent = message;
  statusBox.className = 'status ' + type;
}
function loadImage(file) {
  if (!file) return;
  if (!file.type.startsWith('image/')) { setStatus('Please choose an image file (JPG, PNG, WEBP or BMP).','error'); return; }
  if (file.size > 15 * 1024 * 1024) { setStatus('Image is larger than 15 MB. Please resize it and try again.','error'); return; }
  selectedFile = file;
  imagePreview.src = URL.createObjectURL(file);
  imagePreview.classList.remove('hidden');
  document.querySelector('.empty-preview').classList.add('hidden');
  document.getElementById('fileLine').textContent = `${file.name} · ${(file.size/1024/1024).toFixed(2)} MB`;
  scanButton.disabled = false;
  setStatus('Image ready. Set your requested columns, then start extraction.');
  document.getElementById('resultBadge').textContent = 'Ready to scan';
}
function analyseImageQuality(canvas) {
  const ctx = canvas.getContext('2d', {willReadFrequently:true});
  const {data,width,height}=ctx.getImageData(0,0,canvas.width,canvas.height);
  let sum=0,sumSq=0,edge=0,count=0;
  // Sample luminance for a quick browser-side quality estimate.
  let previous=null;
  for(let y=1;y<height;y+=3) for(let x=1;x<width;x+=3) {
    const i=(y*width+x)*4;
    const lum=.299*data[i]+.587*data[i+1]+.114*data[i+2];
    sum+=lum;sumSq+=lum*lum;count++;
    if(previous!==null) edge+=Math.abs(lum-previous);
    previous=lum;
  }
  const mean=sum/Math.max(1,count);
  const contrast=Math.sqrt(Math.max(0,sumSq/Math.max(1,count)-mean*mean));
  const edgeStrength=edge/Math.max(1,count);
  return {width,height,mean,contrast,edgeStrength};
}
function trimCanvas(canvas) {
  const ctx=canvas.getContext('2d',{willReadFrequently:true});
  const pixels=ctx.getImageData(0,0,canvas.width,canvas.height);
  let minX=canvas.width,minY=canvas.height,maxX=0,maxY=0;
  for(let y=0;y<canvas.height;y+=2) for(let x=0;x<canvas.width;x+=2) {
    const i=(y*canvas.width+x)*4,r=pixels.data[i],g=pixels.data[i+1],b=pixels.data[i+2];
    if(r<242||g<242||b<242){minX=Math.min(minX,x);minY=Math.min(minY,y);maxX=Math.max(maxX,x);maxY=Math.max(maxY,y);}
  }
  if(maxX<=minX||maxY<=minY) return canvas;
  const pad=14,sx=Math.max(0,minX-pad),sy=Math.max(0,minY-pad);
  const sw=Math.min(canvas.width-sx,maxX-minX+pad*2),sh=Math.min(canvas.height-sy,maxY-minY+pad*2);
  const out=document.createElement('canvas');out.width=sw;out.height=sh;
  out.getContext('2d').drawImage(canvas,sx,sy,sw,sh,0,0,sw,sh);
  return out;
}
function makeBaseCanvas(image) {
  const canvas=document.createElement('canvas');
  const maxDimension=3000;
  const scale=Math.min(2.2,Math.max(1, maxDimension/Math.max(image.naturalWidth,image.naturalHeight)));
  canvas.width=Math.round(image.naturalWidth*scale);
  canvas.height=Math.round(image.naturalHeight*scale);
  const ctx=canvas.getContext('2d',{willReadFrequently:true});
  ctx.imageSmoothingEnabled=true;
  ctx.imageSmoothingQuality='high';
  ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.drawImage(image,0,0,canvas.width,canvas.height);
  return document.getElementById('autoCrop').checked?trimCanvas(canvas):canvas;
}
function makeEnhancedCanvas(source, mode) {
  const out=document.createElement('canvas');
  out.width=source.width;out.height=source.height;
  const ctx=out.getContext('2d',{willReadFrequently:true});
  ctx.drawImage(source,0,0);
  const frame=ctx.getImageData(0,0,out.width,out.height),d=frame.data;
  // Convert to luminance and stretch contrast. This improves faint print and uneven scans.
  const gray=new Uint8ClampedArray(d.length);
  let min=255,max=0;
  for(let i=0;i<d.length;i+=4){
    const v=.299*d[i]+.587*d[i+1]+.114*d[i+2];
    gray[i]=gray[i+1]=gray[i+2]=v;gray[i+3]=255;
    min=Math.min(min,v);max=Math.max(max,v);
  }
  const range=Math.max(1,max-min);
  for(let i=0;i<d.length;i+=4){
    let v=(gray[i]-min)*255/range;
    // Mild gamma/contrast adjustment, avoiding overly aggressive clipping.
    v=Math.max(0,Math.min(255,(v-128)*1.22+128));
    d[i]=d[i+1]=d[i+2]=v;d[i+3]=255;
  }
  ctx.putImageData(frame,0,0);
  if(mode==='sharp' || mode==='binary'){
    const src=ctx.getImageData(0,0,out.width,out.height);
    const original=src.data, result=new Uint8ClampedArray(original.length);
    const w=out.width,h=out.height;
    for(let y=1;y<h-1;y++) for(let x=1;x<w-1;x++){
      const i=(y*w+x)*4;
      for(let c=0;c<3;c++){
        const center=original[i+c]*5;
        const neighbours=original[i-4+c]+original[i+4+c]+original[i-w*4+c]+original[i+w*4+c];
        result[i+c]=Math.max(0,Math.min(255,center-neighbours));
      }
      result[i+3]=255;
    }
    // Preserve borders from the source.
    for(let y=0;y<h;y++) for(let x=0;x<w;x++) if(x===0||y===0||x===w-1||y===h-1){
      const i=(y*w+x)*4;result[i]=original[i];result[i+1]=original[i+1];result[i+2]=original[i+2];result[i+3]=255;
    }
    for(let i=0;i<result.length;i+=4){
      const v=(result[i]+result[i+1]+result[i+2])/3;
      const finalV=mode==='binary'?(v>165?255:0):v;
      original[i]=original[i+1]=original[i+2]=finalV;original[i+3]=255;
    }
    ctx.putImageData(src,0,0);
  }
  return out;
}
function getOcrVariants(base) {
  const variants=[{name:'Upscaled original',canvas:base}];
  if(!document.getElementById('enhanceImage').checked) return variants;
  variants.push({name:'Contrast enhanced',canvas:makeEnhancedCanvas(base,'contrast')});
  variants.push({name:'Sharpened + contrast',canvas:makeEnhancedCanvas(base,'sharp')});
  variants.push({name:'High-contrast threshold',canvas:makeEnhancedCanvas(base,'binary')});
  return variants;
}
function scoreOcrResult(data) {
  const words=(data.words||[]).filter(w=>(w.text||'').trim());
  if(!words.length) return 0;
  const confidence=words.reduce((s,w)=>s+w.confidence,0)/words.length;
  const usefulText=words.reduce((s,w)=>s+w.text.length,0);
  // Confidence is primary; a small text-coverage bonus discourages empty false wins.
  return confidence + Math.min(8,usefulText/30);
}
function groupWordsIntoRows(words) {
  const usable = words.filter(w => (w.text||'').trim() && w.confidence >= 0);
  usable.sort((a,b) => (a.bbox.y0+a.bbox.y1)/2 - (b.bbox.y0+b.bbox.y1)/2);
  const tolerance = Number(document.getElementById('rowTolerance').value);
  const rows=[];
  for(const word of usable) {
    const cy=(word.bbox.y0+word.bbox.y1)/2;
    const h=Math.max(1,word.bbox.y1-word.bbox.y0);
    let best=null, bestDiff=Infinity;
    for(const row of rows) {
      const diff=Math.abs(cy-row.center);
      const allowed=Math.max(5, Math.min(h,row.avgHeight) * (tolerance/100));
      if(diff<=allowed && diff<bestDiff){best=row;bestDiff=diff;}
    }
    if(!best) rows.push({words:[word],center:cy,avgHeight:h});
    else {
      best.words.push(word);
      const n=best.words.length;
      best.center=(best.center*(n-1)+cy)/n;
      best.avgHeight=(best.avgHeight*(n-1)+h)/n;
    }
  }
  rows.sort((a,b)=>a.center-b.center);
  return rows.map(r=>r.words.sort((a,b)=>a.bbox.x0-b.bbox.x0));
}
function rowsToCells(rows) {
  // OCR text is grouped by visual line. Spaces between words are retained.
  return rows.map(words => {
    const cells=[];
    let current='', lastRight=null, lastWidth=0;
    for(const word of words) {
      const left=word.bbox.x0, width=Math.max(1,word.bbox.x1-word.bbox.x0);
      const gap=lastRight===null?0:left-lastRight;
      const split = lastRight!==null && gap > Math.max(22,lastWidth*0.9);
      if(split) { cells.push(current.trim()); current=word.text; }
      else current += (current ? ' ' : '') + word.text;
      lastRight=word.bbox.x1; lastWidth=width;
    }
    if(current.trim()) cells.push(current.trim());
    return cells;
  }).filter(r=>r.length);
}
function normalizeToColumnCount(rows, count) {
  return rows.map(row => {
    if(row.length===count) return row;
    if(row.length>count) {
      // Preserve all text by joining overflow into the final cell.
      return [...row.slice(0,count-1),row.slice(count-1).join(' ')];
    }
    return [...row,...Array(count-row.length).fill('')];
  });
}
async function runExtraction() {
  if(!selectedFile) return;
  if(!window.Tesseract){setStatus('OCR library did not load. Check your internet connection and refresh.','error');return;}
  scanButton.disabled=true;
  progressWrap.classList.remove('hidden');
  progressBar.style.width='0%';
  setStatus('Preparing image and checking quality…');
  try {
    const img=new Image();img.src=imagePreview.src;await img.decode();
    const base=makeBaseCanvas(img);
    const q=analyseImageQuality(base);
    const quality=document.getElementById('qualityStrip');
    const blurLikely=q.edgeStrength<9;
    const lowContrast=q.contrast<42;
    quality.className='quality-strip '+((blurLikely||lowContrast)?'warning':'good');
    quality.textContent=`Image: ${q.width} × ${q.height}px · contrast estimate ${q.contrast.toFixed(0)} · edge detail ${q.edgeStrength.toFixed(1)}. `+
      (blurLikely?'Possible blur / soft focus detected. ':'')+
      (lowContrast?'Low contrast detected. ':'')+
      ((blurLikely||lowContrast)?'Enhanced OCR passes will be attempted.':'Image detail looks reasonably clear.');
    const variants=getOcrVariants(base);
    const useMulti=document.getElementById('multiPass').checked;
    const selectedVariants=useMulti?variants:[variants[0]];
    const worker=await Tesseract.createWorker(document.getElementById('language').value,1,{
      logger:m=>{
        if(m.status) progressLabel.textContent=m.status;
        if(typeof m.progress==='number'){
          const p=Math.round(m.progress*100);
          progressBar.style.width=p+'%';progressPercent.textContent=p+'%';
        }
      }
    });
    let best=null;
    for(let i=0;i<selectedVariants.length;i++){
      const variant=selectedVariants[i];
      progressLabel.textContent=`OCR pass ${i+1}/${selectedVariants.length}: ${variant.name}`;
      const result=await worker.recognize(variant.canvas);
      const score=scoreOcrResult(result.data);
      if(!best||score>best.score) best={result,score,name:variant.name};
    }
    await worker.terminate();
    const data=best.result.data;
    ocrWords=(data.words||[]).filter(w=>w.text.trim());
    const visualRows=groupWordsIntoRows(ocrWords);
    let rawRows=rowsToCells(visualRows);
    if(!rawRows.length) throw new Error('No readable text was detected. Try a sharper, brighter or higher-resolution image.');
    const requested=document.getElementById('wantedColumns').value.split(',').map(s=>s.trim()).filter(Boolean);
    const detectedCount=Math.max(...rawRows.map(r=>r.length));
    const count=requested.length||detectedCount;
    rawRows=normalizeToColumnCount(rawRows,count);
    const hasHeaders=document.getElementById('useHeaders').checked;
    let headers;
    if(hasHeaders&&rawRows.length){
      headers=rawRows.shift().map((v,i)=>v||requested[i]||`Column ${i+1}`);
      if(requested.length===count) headers=requested;
    }else{
      headers=requested.length===count?requested:Array.from({length:count},(_,i)=>requested[i]||`Column ${i+1}`);
    }
    if(!rawRows.length) throw new Error('Only a header row was detected. Disable the header option or use an image with data rows.');
    extractedRows=rawRows;columnNames=headers;renderTable();runQualityChecks(data);
    document.getElementById('resultBadge').textContent='Extraction complete';
    document.getElementById('resultBadge').classList.add('done');
    document.getElementById('downloadButton').disabled=false;
    document.getElementById('copyButton').disabled=false;
    setStatus(`Best OCR pass: ${best.name}. Detected ${extractedRows.length} rows and ${columnNames.length} columns. Review before exporting.`, 'success');
  }catch(err){
    console.error(err);setStatus(err.message||'Extraction failed. Try another image.','error');
  }finally{
    scanButton.disabled=false;progressWrap.classList.add('hidden');
  }
}
function renderTable() {
  resultTable.innerHTML='';
  const thead=document.createElement('thead'), hr=document.createElement('tr');
  columnNames.forEach(name=>{const th=document.createElement('th');th.textContent=name;hr.appendChild(th);});
  thead.appendChild(hr); resultTable.appendChild(thead);
  const tbody=document.createElement('tbody');
  extractedRows.forEach((row,ri)=>{
    const tr=document.createElement('tr');
    row.forEach((value,ci)=>{
      const td=document.createElement('td');
      td.contentEditable='true';td.spellcheck=false;td.textContent=value;
      td.setAttribute('aria-label',`Row ${ri+1}, ${columnNames[ci]||'Column '+(ci+1)}`);
      td.addEventListener('input',()=>{extractedRows[ri][ci]=td.textContent;});
      tr.appendChild(td);
    });
    tbody.appendChild(tr);
  });
  resultTable.appendChild(tbody);
  document.getElementById('tableSummary').textContent=`${extractedRows.length} rows · ${columnNames.length} columns · cells are editable`;
}
function runQualityChecks(data) {
  const list=document.getElementById('reviewList');list.innerHTML='';
  const avg=ocrWords.length?ocrWords.reduce((s,w)=>s+w.confidence,0)/ocrWords.length:0;
  const low=ocrWords.filter(w=>w.confidence<75).length;
  const blank=extractedRows.reduce((s,r)=>s+r.filter(v=>!String(v).trim()).length,0);
  const checks=[
    `Average OCR word confidence: ${avg.toFixed(1)}% (not a guarantee of cell accuracy).`,
    `${low} words have OCR confidence below 75%.`,
    `${blank} blank cells detected in the extracted table.`,
    'Check row alignment and column boundaries against the source image.'
  ];
  checks.forEach(t=>{const li=document.createElement('li');li.textContent=t;list.appendChild(li);});
  document.getElementById('qualitySummary').textContent=`OCR confidence avg. ${avg.toFixed(0)}% · ${low} low-confidence words`;
}
function downloadExcel() {
  if(!window.XLSX){setStatus('Excel library did not load. Check your internet connection.','error');return;}
  const aoa=[columnNames,...extractedRows];
  const ws=XLSX.utils.aoa_to_sheet(aoa);
  const wb=XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb,ws,'Extracted Data');
  ws['!cols']=columnNames.map((_,i)=>({wch:Math.min(32,Math.max(12,...aoa.map(r=>String(r[i]||'').length+2)))}));
  XLSX.writeFile(wb,'scan-and-extract.xlsx');
}
async function copyData() {
  const text=[columnNames,...extractedRows].map(r=>r.join('\t')).join('\n');
  try {await navigator.clipboard.writeText(text);setStatus('Table copied. You can paste it into Excel.','success');}
  catch {setStatus('Clipboard access was blocked by the browser. Use Download Excel instead.','error');}
}
function resetAll() {
  selectedFile=null;extractedRows=[];columnNames=[];ocrWords=[];
  fileInput.value='';imagePreview.src='';imagePreview.classList.add('hidden');
  document.querySelector('.empty-preview').classList.remove('hidden');
  document.getElementById('fileLine').textContent='No image selected';
  resultTable.innerHTML='<thead><tr><th>Extracted data will appear here</th></tr></thead><tbody><tr><td class="placeholder-cell">Upload an image and start extraction.</td></tr></tbody>';
  document.getElementById('tableSummary').textContent='0 rows · 0 columns';
  document.getElementById('qualitySummary').textContent='Accuracy checks not run';
  document.getElementById('reviewList').innerHTML='<li>No scan results yet.</li>';
  document.getElementById('resultBadge').textContent='Waiting for scan';
  document.getElementById('resultBadge').classList.remove('done');
  document.getElementById('downloadButton').disabled=true;
  document.getElementById('copyButton').disabled=true;
  scanButton.disabled=true;setStatus('Ready for a new image.');
}
