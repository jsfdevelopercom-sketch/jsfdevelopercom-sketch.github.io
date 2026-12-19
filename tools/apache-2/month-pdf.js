/* Local rendering only. Keep PDF libraries off the calculator's load path. */
let pdfLoading, reportFonts;
async function loadReportFont(weight) {
  const response=await fetch('/tools/apache-2/vendor/report-'+weight+'.ttf',{credentials:'omit'});
  if(!response.ok)throw Error('font');
  return btoa(String.fromCharCode(...new Uint8Array(await response.arrayBuffer())));
}
function loadPdfTools() {
  function script(file) {
    return new Promise((resolve,reject)=>{
      const tag=document.createElement('script');
      tag.src='/tools/apache-2/vendor/'+file;
      tag.onload=resolve;
      tag.onerror=()=>{tag.remove();reject(Error('PDF library'));};
      document.head.append(tag);
    });
  }
  return pdfLoading ||= (async()=>{
    reportFonts=await Promise.all([500,750].map(loadReportFont));
    if(!window.jspdf?.jsPDF)await script('jspdf-4.2.1.min.js');
    if(!window.jspdf.jsPDF.API.autoTable)await script('autotable-5.0.9.min.js');
  })().catch(err=>{pdfLoading=null;throw err;});
}

function monthlyReport(period, records) {
  const pdf=new window.jspdf.jsPDF({orientation:'landscape',format:'a4',unit:'pt',compress:true,putOnlyUsedFonts:true});
  ['normal','bold'].forEach((style,i)=>{
    const file='Report-'+style+'.ttf';
    pdf.addFileToVFS(file,reportFonts[i]);
    pdf.addFont(file,'Report',style);
  });
  pdf.setFont('Report','normal');
  const {width,height}=pdf.internal.pageSize;
  const margin=30;
  const ink='#122b40', teal='#08776e', muted='#536c7b';
  const text=v=>String(v??'').trim()||'—';
  const month=new Intl.DateTimeFormat('en',{month:'long',year:'numeric',timeZone:'UTC'})
    .format(new Date(period+'-01T00:00:00Z'));
  const date=new Intl.DateTimeFormat('en-GB',{day:'2-digit',month:'short',year:'numeric',timeZone:'Asia/Kolkata'}).format(new Date());
  const widths=[32,86,125,72,34,50,203,46,72,61];
  const rows=records.map(({row,n})=>{
    const pct=text(row.predictedMortality);
    const admission=text(row.admitDate).replace(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/,
      (_,d,m,y)=>y+'-'+m.padStart(2,'0')+'-'+d.padStart(2,'0'));
    return [n,row.uhid,row.name,admission,row.age,row.sex,row.diagnosis,row.apache,
      pct==='—'||pct.endsWith('%')?pct:pct+'%',row.mortalityYN].map(text);
  });
  pdf.setProperties({title:'APACHE II | '+month,author:'SiliconDoctor'});
  // The embedded Manrope font handles Latin text. Use browser shaping and local
  // fonts for other scripts so characters are never dropped by WinAnsi.
  const images=new Map();
  const scale=3, size=8.5, leading=12;
  const canvas=document.createElement('canvas');
  const ctx=canvas.getContext('2d');
  const font=(size*scale)+'px system-ui, sans-serif';
  const segments=typeof Intl.Segmenter==='function'?new Intl.Segmenter(undefined,{granularity:'grapheme'}):null;
  function prepareCell(data) {
    if(data.section!=='body')return;
    const value=data.cell.raw;
    if(!/[^\x20-\x7e\xa0-\xff\n\r\u2013\u2014\u2018\u2019\u201c\u201d]/.test(value))return;
    const w=widths[data.column.index]-12;
    ctx.font=font;
    const lines=[''];
    for(const part of segments?segments.segment(value):Array.from(value)){
      const ch=part.segment??part, i=lines.length-1;
      if(ch.includes('\n')) lines.push('');
      else if(lines[i]&&ctx.measureText(lines[i]+ch).width>w*scale)lines.push(ch);
      else lines[i]+=ch;
    }
    // Reserve actual lines for AutoTable's page splitting, including a
    // multiline diagnosis taller than one page.
    data.cell.text=lines.map(()=> ' ');
    data.cell.styles.fontSize=leading/pdf.getLineHeightFactor();
    images.set(data.cell,{lines,w});
  }
  function drawCell({cell}) {
    const info=images.get(cell);
    if(!info)return;
    const {lines,w}=info;
    canvas.width=Math.ceil(w*scale);
    canvas.height=leading*scale*lines.length;
    ctx.font=font;ctx.fillStyle=ink;ctx.textBaseline='middle';
    lines.forEach((line,i)=>ctx.fillText(line,0,(i+.5)*leading*scale,canvas.width));
    pdf.addImage(canvas,'PNG',cell.x+6,cell.y+(cell.height-lines.length*leading)/2,w,lines.length*leading);
    images.delete(cell);
  }
  pdf.autoTable({
    head:[['Row','UHID','Patient','Admitted','Age','Sex','Diagnosis','Score','Est. mortality','Died (Y/N)']],
    body:rows,theme:'plain',startY:84,margin:{top:84,right:margin,bottom:42,left:margin},
    tableWidth:widths.reduce((a,b)=>a+b,0),rowPageBreak:'avoid',showHead:'everyPage',
    styles:{font:'Report',fontSize:size,cellPadding:6,textColor:ink,overflow:'linebreak',valign:'middle'},
    headStyles:{fillColor:ink,textColor:'#ffffff',fontSize:8,fontStyle:'bold',minCellHeight:25},
    alternateRowStyles:{fillColor:'#edf5f5'},
    columnStyles:Object.fromEntries(widths.map((cellWidth,i)=>[i,{cellWidth,...(i===7?{fontStyle:'bold',textColor:teal}:{})}])),
    didParseCell:prepareCell,didDrawCell:drawCell
  });
  const pages=pdf.getNumberOfPages();
  for(let i=1;i<=pages;i++){
    pdf.setPage(i);
    pdf.setFont('Report','bold').setTextColor(teal).setFontSize(10);
    pdf.text('SiliconDoctor   /   ADULT ICU',margin,31);
    pdf.setTextColor(ink).setFontSize(20).text('APACHE II   |   '+month,margin,60);
    pdf.setFontSize(12).text(records.length+(records.length===1?' record':' records'),width-margin,41,{align:'right'});
    pdf.setFont('Report','normal').setFontSize(9).setTextColor(muted);
    pdf.text('Full month   /   Exported '+date+' IST',width-margin,59,{align:'right'});
    pdf.setDrawColor('#c8dadd').line(margin,height-34,width-margin,height-34);
    pdf.text('SiliconDoctor   /   APACHE II   /   Monthly records',margin,height-18);
    pdf.text('Page '+i+' of '+pages,width-margin,height-18,{align:'right'});
  }
  return pdf;
}
