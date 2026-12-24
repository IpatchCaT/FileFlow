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
document.getElementById('csvButton').addEventListener('click', downloadCSV);
document.getElementById('jsonButton').addEventListener('click', downloadJSON);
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
  const confidence=words.reduce((sum,w)=>sum+(Number(w.confidence)||0),0)/words.length;
  const text=words.map(w=>w.text).join(' ');
  const numericTokens=words.filter(w=>/^[+-]?\d+(?:\.\d+)?$/.test(w.text.trim())).length;
  const numericRatio=numericTokens/words.length;
  const rowCount=new Set(words.map(w=>Math.round(((w.bbox.y0+w.bbox.y1)/2)/8))).size;
  // Prefer coherent numeric-table OCR, not merely a pass that returns more text.
  return confidence*0.45 + numericRatio*35 + Math.min(rowCount,40)*0.35 + Math.min(text.length,300)/100;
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

function rotateCanvas(source, degrees) {
  if (!degrees) return source;
  const out=document.createElement('canvas');
  const swap=degrees===90||degrees===270;
  out.width=swap?source.height:source.width; out.height=swap?source.width:source.height;
  const ctx=out.getContext('2d');
  ctx.translate(out.width/2,out.height/2); ctx.rotate(degrees*Math.PI/180);
  ctx.drawImage(source,-source.width/2,-source.height/2);
  return out;
}
function getRecognizedLines(data) {
  if (data.lines && data.lines.length) return data.lines.map(line=>({
    text:(line.text||'').trim(), confidence:line.confidence??0, bbox:line.bbox,
    words:line.words||[]
  })).filter(x=>x.text);
  return groupWordsIntoRows(data.words||[]).map(words=>({
    text:words.map(w=>w.text).join(' '),
    confidence:words.reduce((s,w)=>s+w.confidence,0)/Math.max(1,words.length),
    bbox:{x0:Math.min(...words.map(w=>w.bbox.x0)),x1:Math.max(...words.map(w=>w.bbox.x1)),
      y0:Math.min(...words.map(w=>w.bbox.y0)),y1:Math.max(...words.map(w=>w.bbox.y1))}, words
  }));
}
function classifyDocument(lines, requestedMode) {
  if(requestedMode!=='auto') return requestedMode;
  const text=lines.map(l=>l.text).join('\n').toLowerCase();
  const receiptWords=/receipt|tax invoice|invoice no|subtotal|grand total|total due|amount paid|cashier|change|balance|sst|vat|gst/.test(text);
  const moneyLines=lines.filter(l=>/(?:rm|myr|\$)\s?\d+[.,]?\d*|\d+[.,]\d{2}/i.test(l.text)).length;
  if(receiptWords || (moneyLines>=3 && /(?:rm|myr|\$)/i.test(text))) return 'receipt';
  const keyValue=lines.filter(l=>/^.{2,45}\s*[:：]\s*\S+/.test(l.text)).length;
  const formWords=/name|address|phone|email|date of birth|identity|passport|application|signature|reference no/.test(text);
  if(keyValue>=2 || (formWords && lines.length>2)) return 'form';
  const tabular=lines.filter(l=>/\s{2,}|\t|\|/.test(l.text)).length;
  const numericRows=lines.filter(l=>(l.text.match(/\d+(?:[.,]\d+)?/g)||[]).length>=2).length;
  if(tabular>=2 || numericRows>=2) return 'table';
  return 'text';
}
function extractReceipt(lines) {
  const rows=[['Record type','Description','Value']];
  const totalPattern=/(grand total|total due|total|subtotal|tax|sst|vat|gst|cash|change|balance|amount paid)/i;
  const datePattern=/\b(?:\d{1,2}[\/.-]\d{1,2}[\/.-]\d{2,4}|\d{4}[\/.-]\d{1,2}[\/.-]\d{1,2})\b/;
  lines.forEach(l=>{
    const t=l.text.replace(/\s+/g,' ').trim();
    const date=t.match(datePattern);
    if(date) rows.push(['Header','Date',date[0]]);
    const m=t.match(/(grand total|total due|subtotal|total|tax|sst|vat|gst|cash|change|balance|amount paid)\s*[:\-]?\s*((?:RM|MYR|\$)?\s*[\d,]+(?:\.\d{2})?)/i);
    if(m) rows.push(['Summary',m[1],m[2].trim()]);
    else if(!date && /(?:RM|MYR|\$)\s*[\d,]+(?:\.\d{2})?/i.test(t) && !totalPattern.test(t))
      rows.push(['Item',t,'']);
    else if(!date && !m && /(?:receipt|invoice|store|tel|address|cashier|invoice no)/i.test(t))
      rows.push(['Header',t,'']);
  });
  if(rows.length===1) lines.forEach(l=>rows.push(['Text',l.text,'']));
  return rows;
}
function extractForm(lines) {
  const rows=[['Field','Extracted value']];
  lines.forEach(l=>{
    const t=l.text.trim();
    const match=t.match(/^(.{2,55}?)\s*[:：]\s*(.+)$/);
    if(match) rows.push([match[1].trim(),match[2].trim()]);
    else if(t) rows.push(['Unlabelled text',t]);
  });
  return rows;
}
function clusterColumnCenters(words, count) {
  const centers=words.map(w=>(w.bbox.x0+w.bbox.x1)/2).sort((a,b)=>a-b);
  if(!centers.length) return [];
  let means=Array.from({length:count},(_,i)=>centers[Math.min(centers.length-1,Math.floor((i+0.5)*centers.length/count))]);
  for(let iteration=0;iteration<30;iteration++) {
    const groups=means.map(()=>[]);
    centers.forEach(x=>{let k=0;for(let j=1;j<means.length;j++)if(Math.abs(x-means[j])<Math.abs(x-means[k]))k=j;groups[k].push(x);});
    const next=means.map((m,i)=>groups[i].length?groups[i].reduce((a,b)=>a+b,0)/groups[i].length:m);
    if(next.every((v,i)=>Math.abs(v-means[i])<0.5)) break;
    means=next;
  }
  return means.sort((a,b)=>a-b);
}
function extractTable(lines, words) {
  const usable=(words||[]).filter(w=>(w.text||'').trim() && w.bbox && Number.isFinite(w.bbox.x0));
  const requested=document.getElementById('wantedColumns').value.split(',').map(s=>s.trim()).filter(Boolean);
  const count=requested.length || 3;
  if(!usable.length) return {headers:requested.length?requested:['Column 1','Column 2','Column 3'],rows:lines.map(l=>[l.text,'',''])};

  // Preserve geometry: cluster word centres into columns, then group by vertical position.
  const xCenters=clusterColumnCenters(usable,count);
  const visualRows=groupWordsIntoRows(usable);
  let matrix=visualRows.map(row=>{
    const cells=Array.from({length:count},()=>[]);
    row.forEach(word=>{
      const x=(word.bbox.x0+word.bbox.x1)/2;
      let col=0;for(let i=1;i<xCenters.length;i++)if(Math.abs(x-xCenters[i])<Math.abs(x-xCenters[col]))col=i;
      cells[col].push(word);
    });
    return cells.map(cell=>cell.sort((a,b)=>a.bbox.x0-b.bbox.x0).map(w=>w.text.trim()).filter(Boolean).join(' ').trim());
  }).filter(row=>row.some(v=>v));

  // Remove a detected header row only when it actually resembles the requested headers.
  const norm=s=>String(s||'').toLowerCase().replace(/[^a-z0-9]/g,'');
  const first=matrix[0]||[];
  const headerMatch=requested.length===count && first.filter((v,i)=>norm(v)===norm(requested[i])).length>=Math.min(2,count);
  if(headerMatch) matrix.shift();
  const headers=requested.length===count?requested:Array.from({length:count},(_,i)=>`Column ${i+1}`);

  // Do not fabricate missing values or force non-numeric text into numeric cells.
  const numericRows=matrix.map(row=>row.map(value=>value.replace(/\s+/g,'').trim()));
  return {headers,rows:numericRows};
}

async function runExtraction() {
  if(!selectedFile) return;
  if(!window.Tesseract){setStatus('OCR library did not load. Check your internet connection and refresh.','error');return;}
  scanButton.disabled=true; progressWrap.classList.remove('hidden');
  progressBar.style.width='0%'; setStatus('Preparing image and checking quality…');
  let worker;
  try {
    const img=new Image(); img.src=imagePreview.src; await img.decode();
    const base=makeBaseCanvas(img), q=analyseImageQuality(base);
    const quality=document.getElementById('qualityStrip');
    const blurLikely=q.edgeStrength<9, lowContrast=q.contrast<42;
    quality.className='quality-strip '+((blurLikely||lowContrast)?'warning':'good');
    quality.textContent=`${q.width} × ${q.height}px · contrast ${q.contrast.toFixed(0)} · edge detail ${q.edgeStrength.toFixed(1)}. `+
      (blurLikely?'Possible blur. ':'')+(lowContrast?'Low contrast. ':'')+
      ((blurLikely||lowContrast)?'Multiple enhancement passes will be compared.':'Image detail appears usable.');
    const variants=getOcrVariants(base);
    // Test common camera orientations; the strongest recognition result is retained.
    const candidates=[];
    variants.forEach(v=>[0,90,180,270].forEach(angle=>candidates.push({
      name:`${v.name}${angle?` · rotated ${angle}°`:''}`,canvas:rotateCanvas(v.canvas,angle)
    })));
    const useMulti=document.getElementById('multiPass').checked;
    const selected=useMulti?candidates:candidates.filter((_,i)=>i%4===0);
    worker=await Tesseract.createWorker(document.getElementById('language').value,1,{
      logger:m=>{
        if(m.status) progressLabel.textContent=m.status;
        if(typeof m.progress==='number'){
          const p=Math.round(m.progress*100);progressBar.style.width=p+'%';progressPercent.textContent=p+'%';
        }
      }
    });
    let best=null;
    const tableMode=document.getElementById('documentMode').value==='table' ||
      (document.getElementById('documentMode').value==='auto' && document.getElementById('wantedColumns').value.trim()!=='');
    if(tableMode && worker.setParameters) {
      await worker.setParameters({tessedit_pageseg_mode:'6',tessedit_char_whitelist:'0123456789.-+XYZxyz'});
    }
    for(let i=0;i<selected.length;i++){
      progressLabel.textContent=`Analysing image condition ${i+1}/${selected.length}: ${selected[i].name}`;
      const result=await worker.recognize(selected[i].canvas);
      const score=scoreOcrResult(result.data);
      if(!best||score>best.score) best={result,score,name:selected[i].name};
    }
    if(tableMode && worker.setParameters) await worker.setParameters({tessedit_char_whitelist:''});
    await worker.terminate(); worker=null;
    const data=best.result.data;
    ocrWords=(data.words||[]).filter(w=>(w.text||'').trim());
    const lines=getRecognizedLines(data);
    if(!lines.length) throw new Error('No readable text was detected. Try a sharper, brighter or higher-resolution image.');
    const mode=classifyDocument(lines,document.getElementById('documentMode').value);
    let headers, rows;
    if(mode==='receipt') { const result=extractReceipt(lines);headers=result.shift();rows=result; }
    else if(mode==='form') { const result=extractForm(lines);headers=result.shift();rows=result; }
    else if(mode==='text') { headers=['Line','Extracted text','OCR confidence'];rows=lines.map((l,i)=>[i+1,l.text,`${Math.round(l.confidence)}%`]); }
    else { const result=extractTable(lines,ocrWords);headers=result.headers;rows=result.rows; }
    if(!rows.length) throw new Error('Text was detected, but no data rows could be structured. Try another detection mode.');
    columnNames=headers;extractedRows=rows;renderTable();runQualityChecks(data);
    const avg=lines.reduce((s,l)=>s+l.confidence,0)/lines.length;
    document.getElementById('resultBadge').textContent='Extraction complete';
    document.getElementById('resultBadge').classList.add('done');
    document.getElementById('downloadButton').disabled=false;
    document.getElementById('copyButton').disabled=false;
    document.getElementById('csvButton').disabled=false;
    document.getElementById('jsonButton').disabled=false;
    setStatus(`Detected type: ${mode.toUpperCase()}. Best image pass: ${best.name}. ${rows.length} records, ${headers.length} fields. Average line confidence: ${avg.toFixed(0)}%. Review before exporting.`, 'success');
  } catch(err) {
    console.error(err);setStatus(err.message||'Extraction failed. Try another image.','error');
  } finally {
    if(worker) try{await worker.terminate();}catch(e){}
    scanButton.disabled=!selectedFile;progressWrap.classList.add('hidden');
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
      if(columnNames.length===3 && columnNames.every((h,i)=>['x','y','z'].includes(String(h).toLowerCase())) && String(value).trim() && !/^[+-]?\d+(?:\.\d+)?$/.test(String(value).trim())) { td.classList.add('needs-review'); td.title='This cell is not recognised as a valid number. Verify against the source image.'; }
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
  const numericTable=columnNames.length===3 && columnNames.every(h=>['x','y','z'].includes(String(h).toLowerCase()));
  const invalidNumeric=numericTable?extractedRows.reduce((n,row)=>n+row.filter(v=>String(v).trim()&&!/^[+-]?\d+(?:\.\d+)?$/.test(String(v).trim())).length,0):0;
  const checks=[
    `Average OCR word confidence: ${avg.toFixed(1)}% (not a guarantee of cell accuracy).`,
    ...(numericTable?[`${invalidNumeric} non-numeric cells in the X/Y/Z dataset require manual verification.`]:[]),
    `${low} words have OCR confidence below 75%; verify names, dates, decimal points and totals carefully.`,
    `${blank} blank cells detected in the extracted result.`,
    'Automatic document classification is a best-effort estimate; switch detection mode if the structure is incorrect.',
    'Check row alignment, column boundaries and every important value against the source image.'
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

function downloadBlob(content, type, filename) {
  const blob=new Blob([content],{type});
  const url=URL.createObjectURL(blob);
  const a=document.createElement('a');a.href=url;a.download=filename;a.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function downloadCSV() {
  const rows=[columnNames,...extractedRows];
  const csv=rows.map(row=>row.map(value=>`"${String(value??'').replace(/"/g,'""')}"`).join(',')).join('\r\n');
  downloadBlob('\uFEFF'+csv,'text/csv;charset=utf-8','scan-and-extract.csv');
}
function downloadJSON() {
  const records=extractedRows.map(row=>Object.fromEntries(columnNames.map((name,i)=>[name,row[i]??''])));
  downloadBlob(JSON.stringify(records,null,2),'application/json','scan-and-extract.json');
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
  document.getElementById('csvButton').disabled=true;
  document.getElementById('jsonButton').disabled=true;
  scanButton.disabled=true;setStatus('Ready for a new image.');
}
