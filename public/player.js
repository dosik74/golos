function setupPlayer(s,url){
 const audio=$('audio'),seek=$('seek'),play=$('play'),meter=$('meter'),position=$('position'),level=$('level')
 const controller=new AbortController()
 $('modal').addEventListener('close',()=>{
  controller.abort();audio.pause();audio.removeAttribute('src');audio.load()
 },{once:true})
 const length=()=>Number.isFinite(audio.duration)?audio.duration:s.seconds
 const time=t=>clock(t).slice(length()>=3600?0:3)
 function sync(){
  const total=length(),cur=audio.currentTime
  position.textContent=time(cur)+' / '+time(total)
  seek.max=total||1;seek.value=cur
  seek.setAttribute('aria-valuetext',position.textContent)
  meter.style.setProperty('--progress',(100*cur/(total||1))+'%')
 }
 audio.ontimeupdate=audio.onloadedmetadata=sync
 sync()
 function label(button,name,symbol){
  button.title=name;button.setAttribute('aria-label',name);button.innerHTML=icon(symbol);lucide.createIcons()
 }
 audio.onplay=()=>label(play,'Пауза','pause')
 audio.onpause=()=>label(play,'Воспроизвести','play')
 play.onclick=async()=>{
  if(!audio.paused)return audio.pause()
  try{await audio.play()}catch{notify('Не удалось воспроизвести запись')}
 }
 $('back').onclick=()=>audio.currentTime=Math.max(0,audio.currentTime-10)
 $('forward').onclick=()=>audio.currentTime=Math.min(length(),audio.currentTime+10)
 seek.oninput=()=>{audio.currentTime=+seek.value;sync()}
 $('speed').onchange=e=>audio.playbackRate=+e.target.value
 level.oninput=()=>{audio.muted=false;audio.volume=+level.value}
 $('mute').onclick=()=>{if(!audio.volume){audio.volume=1;audio.muted=false}else audio.muted=!audio.muted}
 audio.onvolumechange=()=>{
 const muted=audio.muted||!audio.volume
 level.value=muted?0:audio.volume
 label($('mute'),muted?'Включить звук':'Выключить звук',muted?'volume-x':'volume-2')
 }
 // The server writes mono signed PCM16 WAV. Keep the seek bar for large files.
 if(s.seconds<150)fetch(url,{signal:controller.signal}).then(async res=>{
 if(!res.ok||+res.headers.get('Content-Length')>24000000)return
 const buf=await res.arrayBuffer()
 if(controller.signal.aborted||buf.byteLength<46)return
 const samples=new Int16Array(buf,44),peaks=[]
 for(let i=0;i<170;i++){
 let peak=0
 for(let j=Math.floor(i*samples.length/170);j<(i+1)*samples.length/170;j+=3)peak=Math.max(peak,Math.abs(samples[j]))
 peaks.push(peak)
 }
 const max=Math.max(1,...peaks)
 meter.querySelector('.bars').innerHTML=peaks.map(n=>'<i style="height:'+Math.max(6,96*Math.sqrt(n/max))+'%"></i>').join('')
 }).catch(()=>{})
}
function sessionPanel(s,url,apiUrl=url){
 const stamp=date(s.stamp.slice(0,10))+' в '+s.stamp.slice(11,16)
 const btn=(id,symbol,label,text='')=>'<button id="'+id+'" title="'+label+'">'+icon(symbol)+text+'</button>'
 modal(stamp,`
 <div class="sessionTitle"><input aria-label="Название сессии" maxlength="120" id="rename"><button id="editName" title="Изменить название">${icon('pencil')}</button></div>
 <div class="player">
 <audio id="audio" preload="metadata" src="${url}"></audio>
 <div id="meter"><div class="bars"></div><input type="range" aria-label="Позиция воспроизведения" id="seek" value="0" min="0" step="0.01"></div>
 <div class="transport">
 ${btn('back','rotate-ccw','Назад на 10 секунд','10')}
 ${btn('play','play','Воспроизвести')}
 ${btn('forward','rotate-cw','Вперёд на 10 секунд','10')}
 <span id="position"></span>
 <select id="speed" title="Скорость воспроизведения" aria-label="Скорость воспроизведения">${[.5,.75,1,1.25,1.5,1.75,2].map(v=>'<option '+(v===1?'selected':'')+' value="'+v+'">'+String(v).replace('.',',')+'×</option>').join('')}</select>
 ${btn('mute','volume-2','Выключить звук')}
 <input id="level" aria-label="Громкость" type="range" min="0" max="1" step=".01" value="1">
 </div></div>
 <div class="row transcriptHead"><h2>Расшифровка</h2><button id="divide" title="Распознать ещё раз через Whisper">${icon('audio-lines')}<span>Уточнить</span></button>${btn('cp','copy','Скопировать текст','Копировать')}</div>
 <div id="reviewBox"><div class="row"><span id="reviewStatus" role="status"></span><button id="compare" hidden></button></div><div id="checks" hidden></div></div>
 <textarea id="body" spellcheck="false" aria-label="Расшифровка" placeholder="Речь не распознана"></textarea>
 <div class="actions"><div class="formats">
 <a title="Скачать звук" id="sound" href="${url}">${icon('file-audio')}WAV</a>
 ${btn('txt','file-text','Скачать текст','TXT')}
 ${btn('pdf','file-down','Скачать PDF','PDF')}
 ${btn('docx','file-pen-line','Скачать редактируемый DOCX','Word')}
 </div><div class="saveGroup">${btn('del','trash-2','Удалить сессию')}<button id="apply" class="black">Сохранить</button></div></div>`)
 $('editName').onclick=()=>{$('rename').focus();$('rename').select()}
 $('rename').oninput=()=>$('sound').download=($('rename').value.trim()||s.title)+'.wav'
 for(const format of ['docx','pdf']){
 const button=$(format)
 button.onclick=async()=>{
  const title=$('rename').value.trim()||s.title,body=$('body').value
  button.disabled=true
  try{
   const {saveDocument}=await import('/assets/export.bundle.js')
   await saveDocument(format,title,stamp+'    ·    Длительность '+clock(s.seconds),body)
  }catch(e){console.error(e);notify('Не удалось скачать документ')}
  finally{button.disabled=false}
 }
 }
 setupReview(s,apiUrl)
 setupPlayer(s,url)
}

function setupReview(s,url){
 const divide=$('divide'),editor=$('body'),status=$('reviewStatus'),checks=$('checks'),compare=$('compare'),save=$('apply')
 const audio=$('audio')
 const alive=()=>editor.isConnected
 let edited=false
 editor.oninput=()=>{edited=true}
 function busy(value){
  divide.disabled=value
  compare.disabled=value
  save.disabled=value
  editor.readOnly=value
 }
 function renderChecks(items){
  checks.replaceChildren()
  checks.hidden=!items.length
  if(!items.length)return
  const label=document.createElement('strong')
  label.textContent='Прослушать'
  checks.append(label)
  for(const item of items){
   const button=document.createElement('button')
   button.textContent=clock(item.time)+'  '+item.label
   button.title='Прослушать в контексте'
   button.onclick=async()=>{
    audio.currentTime=Math.max(0,item.time-1.5)
    try{await audio.play()}catch{notify('Нажмите кнопку воспроизведения')}
   }
   checks.append(button)
  }
 }
 function present(result,manual){
  const before=editor.value
  const use=manual||(!edited&&[result.draft,result.refined].includes(before))
  let current=use?'whisper':'saved'
  const versions={whisper:result.refined,saved:manual||!use?before:result.draft}
  const oldName=manual||!use?'Исходный текст':'Черновик'
  function display(){
   editor.value=versions[current]
   status.textContent=current==='whisper'?'Whisper · Сверьте имена, суммы, сроки и отрицания со звуком.':oldName
   compare.textContent=current==='whisper'?oldName:'Текст Whisper'
  }
  compare.hidden=versions.saved===versions.whisper
  compare.onclick=()=>{
   versions[current]=editor.value
   current=current==='whisper'?'saved':'whisper'
   display()
  }
  display()
  renderChecks(result.checks)
 }
 async function refresh(){
  if(!alive())return
  try{
   const result=await api(url+'/review')
   if(!alive())return
   if(result.state==='pending'){
    busy(true)
    status.textContent=browserStudio?'Звук сохранён на устройстве. Whisper обрабатывает запись…':'Звук сохранён. Whisper уточняет черновик…'
    setTimeout(refresh,1500)
    return
   }
   busy(false)
   if(result.state==='browser'){
    editor.value=result.text
    status.textContent=result.failed?'Звук сохранён. Распознавание прервалось. Нажмите «Уточнить».':result.text?'Whisper на устройстве · Сверьте условия со звуком.':'Звук сохранён. Нажмите «Уточнить» для распознавания.'
    return
   }
   if(result.state==='ready')present(result,false)
   else status.textContent=result.state==='failed'?'Уточнение не удалось. Сохранён черновик.':'Исходная расшифровка · Можно уточнить через Whisper.'
  }catch{
   busy(false)
   status.textContent='Не удалось проверить статус расшифровки.'
  }
 }
 divide.onclick=async()=>{
  busy(true)
  status.textContent='Whisper распознаёт запись…'
  try{
   const result=await api(url+'/refine?speakers='+(localStorage.speakers==='off'?'off':'on'),'POST')
   if(alive())present(result,true)
  }catch{status.textContent='Не удалось уточнить текст. Предыдущая версия сохранена.'}
  finally{busy(false)}
 }
 busy(true)
 status.textContent='Проверка расшифровки…'
 refresh()
}
