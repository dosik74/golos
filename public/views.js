const filterFields=['fromDate','toDate','duration','kind']
const normalizeQuery=value=>value.toLowerCase().replaceAll('ё','е')
const groupByDate=()=>['new','old'].includes($('order').value)
function setupSearch(){
 $('filtersToggle').onclick=()=>{
  const panel=$('filters')
  panel.hidden=!panel.hidden
  $('filtersToggle').setAttribute('aria-expanded',String(!panel.hidden))
 }
 for(const id of ['search','scope','order',...filterFields])$(id).oninput=searchSessions
 $('clearFilters').onclick=()=>{
  for(const id of ['search',...filterFields])$(id).value=''
  $('scope').value='title';$('order').value='new'
  searchSessions();$('search').focus()
 }
}
function highlight(text,preview=false){
 const q=normalizeQuery($('search').value.trim())
 const at=q?normalizeQuery(text).indexOf(q):-1
 if(at<0)return esc(preview?text.slice(0,240):text)
 const start=preview?Math.max(0,at-26):0
 return (start?'…':'')+esc(text.slice(start,at))+'<mark>'+esc(text.slice(at,at+q.length))+'</mark>'+esc(text.slice(at+q.length,preview?at+q.length+180:undefined))
}
function resultTitle(s){return $('scope').value==='body'?esc(s.title):highlight(s.title)}
function resultPreview(s){
 const text=s.body||'Без текста'
 return $('scope').value==='title'?esc(text.slice(0,240)):highlight(text,true)
}
function searchSessions(){
 const scope=$('scope').value,order=$('order').value,q=normalizeQuery($('search').value.trim())
 $('search').placeholder={title:'Поиск по названию',body:'Поиск по расшифровке',all:'Поиск по названию и тексту'}[scope]
 const [from,to,duration,kind]=filterFields.map(id=>$(id).value)
 const count=[from,to,duration,kind].filter(Boolean).length
 $('filterCount').hidden=!count;$('filterCount').textContent=count
 $('clearFilters').hidden=!(count||q||scope!=='title'||order!=='new')
 const found=records.filter(s=>{
  const d=s.stamp.slice(0,10)
  if((from&&d<from)||(to&&d>to))return false
  if(duration&&(s.seconds<300?'short':s.seconds<1800?'medium':'long')!==duration)return false
  if(kind==='two'&&!/Участник 2:|Говорят одновременно:/.test(s.body))return false
  if(kind==='with'&&!s.body.trim()||kind==='without'&&s.body.trim())return false
  return !q||(scope!=='body'&&normalizeQuery(s.title).includes(q))||(scope!=='title'&&normalizeQuery(s.body).includes(q))
 })
 if(order==='old')found.reverse()
 if(order==='az')found.sort((a,b)=>a.title.localeCompare(b.title,'ru',{numeric:true}))
 if(order==='long'||order==='short')found.sort((a,b)=>(a.seconds-b.seconds)*(order==='long'?-1:1))
 $('results').textContent='Найдено '+found.length+' из '+records.length
 rows(found,'list')
 if(from&&to&&from>to)$('list').querySelector('.empty').textContent='Начальная дата позже конечной'
}

// Keep settled words in place when the recognizer revises its latest hypothesis.
let previousWords=[],followLive=true,scrollFrame=0
function paintLyrics(confirmed,partial){
 const box=$('live'),lines=[],words=[]
 if(!box.dataset.ready){
  box.dataset.ready='1'
  box.addEventListener('wheel',e=>{if(e.deltaY<0){followLive=false;cancelAnimationFrame(scrollFrame)}},{passive:true})
  box.addEventListener('touchstart',()=>{followLive=false;cancelAnimationFrame(scrollFrame)},{passive:true})
  box.addEventListener('scroll',()=>{box.classList.toggle('scrolled',box.scrollTop>10);if(box.scrollHeight-box.scrollTop-box.clientHeight<12)followLive=true})
 }
 for(const segment of [confirmed,partial]){
  for(const raw of (segment||'').split('\n')){
   const label=raw.match(/^(Участник [12]|Говорят одновременно):\s*/)?.[1]||''
   const tokens=raw.replace(/^(Участник [12]|Говорят одновременно):\s*/,'').match(/\S+/g)||[]
   let line
   for(const token of tokens){
    if(!line||line.tokens.length>=7||line.length+token.length>43){
     line={label:line?'':label,tokens:[],length:0}
     lines.push(line)
    }
    line.tokens.push(token);line.length+=token.length+1
    words.push(token)
   }
  }
 }
 let stable=0
 while(stable<words.length&&previousWords[stable]===words[stable])stable++
 const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches
 let index=0
 for(const [i,line] of lines.entries()){
  let node=box.children[i]
  if(!node){node=document.createElement('div');node.className='lyric';box.append(node)}
  const signature=line.label+'|'+line.tokens.join(' ')
  if(node.dataset.line!==signature){
   node.dataset.line=signature
   if(!node.firstChild)node.append(document.createElement('small'))
   node.firstChild.textContent=line.label
   while(node.children.length>line.tokens.length+1){
    node.lastChild.remove()
    node.lastChild.remove()
   }
   for(const [j,word] of line.tokens.entries()){
    let span=node.children[j+1]
    if(!span){
     span=document.createElement('span')
     node.append(span,' ')
    }
    if(span.textContent===word){index++;continue}
    span.getAnimations().forEach(a=>a.cancel())
    span.textContent=word
    if(!reduced&&index>=stable)span.animate([
     {opacity:.12,transform:'translateY(.27em)',filter:'blur(3px)'},
     {opacity:1,transform:'translateY(0)',filter:'blur(0)'}
    ],{duration:360,delay:Math.min(5,index-stable)*50,easing:'cubic-bezier(.2,.7,.2,1)',fill:'backwards'})
    index++
   }
  }else index+=line.tokens.length
  node.classList.toggle('current',i===lines.length-1)
 }
 while(box.children.length>lines.length)box.lastElementChild.remove()
 previousWords=words
 if(!words.length||box.scrollHeight<=box.clientHeight)followLive=true
 cancelAnimationFrame(scrollFrame)
 if(followLive){
  const start=box.scrollTop,target=box.scrollHeight-box.clientHeight,time=performance.now()
  if(reduced||target<=start)box.scrollTop=target
  else{
   function slide(now){
    const t=Math.min(1,(now-time)/400)
    box.scrollTop=start+(target-start)*(1-(1-t)**3)
    if(t<1)scrollFrame=requestAnimationFrame(slide)
   }
   scrollFrame=requestAnimationFrame(slide)
  }
 }
 return words.length
}
