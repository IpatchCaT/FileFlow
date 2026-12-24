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
function prepareCanvas(image) {
  const canvas = document.createElement('canvas');
  const maxDimension = 2600;
  const scale = Math.min(1, maxDimension / Math.max(image.naturalWidth, image.naturalHeight));
  canvas.width = Math.round(image.naturalWidth * scale);
  canvas.height = Math.round(image.naturalHeight * scale);
  const ctx = canvas.getContext('2d', {willReadFrequently:true});
  ctx.fillStyle = '#fff';
  ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.drawImage(image,0,0,canvas.width,canvas.height);
  if (document.getElementById('autoCrop').checked) {
    // Light whitespace trim: detect non-near-white pixels, with a safety margin.
    const pixels = ctx.getImageData(0,0,canvas.width,canvas.height);
    let minX=canvas.width,minY=canvas.height,maxX=0,maxY=0;
    for(let y=0;y<canvas.height;y+=2) for(let x=0;x<canvas.width;x+=2) {
      const i=(y*canvas.width+x)*4, r=pixels.data[i],g=pixels.data[i+1],b=pixels.data[i+2];
      if(r<242||g<242||b<242){minX=Math.min(minX,x);minY=Math.min(minY,y);maxX=Math.max(maxX,x);maxY=Math.max(maxY,y);}
    }
    if(maxX>minX && maxY>minY) {
      const pad=12, sx=Math.max(0,minX-pad), sy=Math.max(0,minY-pad);
      const sw=Math.min(canvas.width-sx,maxX-minX+pad*2), sh=Math.min(canvas.height-sy,maxY-minY+pad*2);
      const cropped=document.createElement('canvas'); cropped.width=sw; cropped.height=sh;
      cropped.getContext('2d').drawImage(canvas,sx,sy,sw,sh,0,0,sw,sh);
      return cropped;
    }
  }
  return canvas;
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
  setStatus('Preparing image for OCR…');
  try {
    const img=new Image();
    img.src=imagePreview.src;
    await img.decode();
    const canvas=prepareCanvas(img);
    const worker=await Tesseract.createWorker(document.getElementById('language').value, 1, {
      logger: m => {
        if(m.status) progressLabel.textContent=m.status;
        if(typeof m.progress==='number') {
          const p=Math.round(m.progress*100);
          progressBar.style.width=p+'%'; progressPercent.textContent=p+'%';
        }
      }
    });
    const result=await worker.recognize(canvas);
    await worker.terminate();
    ocrWords=(result.data.words||[]).filter(w=>w.text.trim());
    const visualRows=groupWordsIntoRows(ocrWords);
    let rawRows=rowsToCells(visualRows);
    if(!rawRows.length) throw new Error('No readable text was detected. Try a sharper, brighter image.');
    const requested=document.getElementById('wantedColumns').value.split(',').map(s=>s.trim()).filter(Boolean);
    const detectedCount=Math.max(...rawRows.map(r=>r.length));
    const count=requested.length || detectedCount;
    rawRows=normalizeToColumnCount(rawRows,count);
    const hasHeaders=document.getElementById('useHeaders').checked;
    let headers;
    if(hasHeaders && rawRows.length) {
      headers=rawRows.shift().map((v,i)=>v||requested[i]||`Column ${i+1}`);
      if(requested.length===count) headers=requested;
    } else {
      headers=requested.length===count?requested:Array.from({length:count},(_,i)=>requested[i]||`Column ${i+1}`);
    }
    if(!rawRows.length) throw new Error('Only a header row was detected. Disable the header option or use an image with data rows.');
    extractedRows=rawRows;
    columnNames=headers;
    renderTable();
    runQualityChecks(result.data);
    document.getElementById('resultBadge').textContent='Extraction complete';
    document.getElementById('resultBadge').classList.add('done');
    document.getElementById('downloadButton').disabled=false;
    document.getElementById('copyButton').disabled=false;
    setStatus(`Detected ${extractedRows.length} data rows and ${columnNames.length} columns. Review the table before exporting.`, 'success');
  } catch(err) {
    console.error(err);
    setStatus(err.message || 'Extraction failed. Try another image.','error');
  } finally {
    scanButton.disabled=false;
    progressWrap.classList.add('hidden');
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
    `Average OCR word confidence: ${avg.toFixed(1)}% (not the same as guaranteed data accuracy).`,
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
