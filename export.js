import {jsPDF} from 'jspdf'
import {Document,Paragraph,TextRun,Packer,HeadingLevel,Footer,PageNumber,AlignmentType} from 'docx'

async function pdf(title,meta,body){
 const doc=new jsPDF({unit:'pt',format:'a4',compress:true,putOnlyUsedFonts:true})
 const response=await fetch('/assets/DejaVuSans.ttf')
 if(!response.ok)throw Error('font')
 const bytes=new Uint8Array(await response.arrayBuffer())
 let font=''
 for(let i=0;i<bytes.length;i+=16384)font+=String.fromCharCode(...bytes.subarray(i,i+16384))
 doc.addFileToVFS('DejaVuSans.ttf',btoa(font))
 doc.addFont('DejaVuSans.ttf','DejaVu','normal')
 doc.setFont('DejaVu')
 doc.setProperties({title})
 let y=72
 function lines(str,size,step,color){
  doc.setFontSize(size).setTextColor(color)
  for(const line of doc.splitTextToSize(str,482)){
   if(y>765){doc.addPage();y=65}
   doc.text(line,56,y)
   y+=step
  }
 }
 lines(title,21,28,12)
 lines(meta,10,20,85)
 doc.setDrawColor(200).line(56,y,539,y)
 y+=31
 for(const paragraph of body.split('\n')){lines(paragraph||' ',11.5,18,25);y+=4}
 for(let n=1;n<=doc.getNumberOfPages();n++){
  doc.setPage(n)
  doc.setFontSize(9).setTextColor(100)
  doc.text('Голос   /   Расшифровка',56,804)
  doc.text(n+' / '+doc.getNumberOfPages(),539,804,{align:'right'})
 }
 return doc.output('blob')
}
function word(title,meta,body){
 const line=(text,size,bold=false)=>new TextRun({text,font:'Arial',size,color:'auto',bold})
 const doc=new Document({title,creator:'Голос',styles:{default:{document:{run:{font:'Arial',size:24,color:'auto'}},title:{run:{font:'Arial',color:'auto',bold:true,size:42}}}},sections:[{
  properties:{page:{margin:{top:1200,right:1200,bottom:1200,left:1200}}},
  footers:{default:new Footer({children:[new Paragraph({alignment:AlignmentType.RIGHT,children:[line('Голос   /   Расшифровка      ',18),new TextRun({color:'auto',children:[PageNumber.CURRENT]})]})]})},
  children:[
   new Paragraph({heading:HeadingLevel.TITLE,children:[line(title,42,true)],spacing:{after:160}}),
   new Paragraph({children:[line(meta,22)],spacing:{after:400}}),
   ...body.split('\n').map(text=>new Paragraph({children:[line(text,24)],spacing:{after:130,line:340}}))
  ]
 }]})
 return Packer.toBlob(doc)
}
export async function saveDocument(format,title,meta,body){
 const blob=await (format==='pdf'?pdf:word)(title,meta,body)
 const a=document.createElement('a')
 a.href=URL.createObjectURL(blob)
 a.download=title+'.'+format
 document.body.append(a);a.click();a.remove()
 setTimeout(()=>URL.revokeObjectURL(a.href),60000)
}
