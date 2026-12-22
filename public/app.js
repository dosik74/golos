const $=id=>document.getElementById(id), icons=()=>{
 document.querySelectorAll('button[title],a[title]').forEach(b=>{if(!b.textContent.trim())b.setAttribute('aria-label',b.title)})
 lucide.createIcons()
}, icon=n=>'<i data-lucide="'+n+'"></i>'
const pad=n=>String(n).padStart(2,'0'),clock=t=>[Math.floor(t/3600),Math.floor(t/60)%60,Math.floor(t)%60].map(pad).join(':')
const key=d=>[String(d.getFullYear()).padStart(4,'0'),pad(d.getMonth()+1),pad(d.getDate())].join('-')
const date=d=>new Date(d+'T12:00').toLocaleDateString('ru',{year:'numeric',month:'long',day:'numeric'}).replace(' г.','')
const esc=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
let records=[],selected=key(new Date()),page='studio',draft='',session=null,volume=0,toastTimer
const browserStudio=window.offlineStudio
const local=!browserStudio&&location.hostname==='127.0.0.1'
$('mobile').hidden=!local
function notify(msg){
 const el=$('notice');($('modal').open?$('modal'):document.body).append(el)
 el.textContent=msg;el.hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>el.hidden=true,2800)
}
window.onunhandledrejection=e=>{console.error(e.reason);notify(browserStudio?'Проверьте доступ к хранилищу браузера.':'Ошибка. Проверьте соединение с компьютером.')}
async function api(url,method='GET',data){
 if(browserStudio)return browserStudio.api(url,method,data)
 const res=await fetch(url,{method,body:JSON.stringify(data)})
 if(!res.ok)throw Error(res.status)
 if(res.headers.get('Content-Type')?.includes('json'))return res.json()
}
function modal(title,html){
 $('caption').textContent=title;$('content').innerHTML=html
 for(const [id,symbol] of Object.entries({apply:'check',enable:'qr-code',disable:'wifi-off',link:'link'})){
 if($(id))$(id).insertAdjacentHTML('afterbegin',icon(symbol))
 }
 icons();$('modal').showModal()
}
$('close').onclick=()=>$('modal').close()
$('modal').onclose=()=>{$('content').innerHTML=''}
$('name').onclick=()=>{
 modal('Название сессии','<input id="rename" maxlength="120" placeholder="Новая сессия"><button class="black" id="apply">Сохранить</button>')
 $('rename').value=draft;$('rename').focus()
 $('apply').onclick=()=>{draft=$('rename').value.trim();$('titleText').textContent=draft||'Новая сессия';$('modal').close()}
 $('rename').onkeydown=e=>{if(e.key==='Enter')$('apply').click()}
}
async function phoneState(){
 if(!local)return
 const enabled=await api('/pair')
 $('mobile').classList.toggle('on',enabled)
 $('mobile').title=enabled?'Управление доступом по Wi-Fi':'Подключить телефон'
 return enabled
}
phoneState()
$('mobile').onclick=async()=>{
 const enabled=await phoneState()
 modal('Подключить телефон','Подключите телефон к тому же Wi-Fi. Любой, у кого есть ссылка, сможет читать, изменять и удалять записи. Включайте доступ только в доверенной сети.<button class="black" id="enable">Включить доступ</button>')
 if(enabled){
 $('caption').textContent='Доступ по Wi-Fi включён'
 $('enable').innerHTML=icon('qr-code')+'Показать QR-код'
 const off=document.createElement('button')
 off.innerHTML=icon('wifi-off')+'Отключить доступ'
 off.onclick=disablePhone
 $('content').append(off);icons()
 }
 async function disablePhone(){
 await api('/pair','DELETE');$('modal').close();notify('Доступ отключён');phoneState()
 }
 $('enable').onclick=async()=>{
 $('enable').disabled=true
 try{
 const url=await api('/pair','POST');phoneState()
 modal('Доступ по Wi-Fi включён','<img src="/pair/qr" alt="QR-код"><div>Отсканируйте код камерой телефона. Сертификат локальный, поэтому браузер может ограничить доступ к микрофону. Адрес компьютера — '+new URL(url).host+'.</div><button id="link">Копировать ссылку</button><button class="black" id="disable">Отключить доступ</button>')
 $('link').onclick=()=>copyText(url)
 $('disable').onclick=disablePhone
 }catch{notify('Не удалось открыть доступ по Wi-Fi');$('enable').disabled=false}
 }
}
$('settings').onclick=async()=>{
 modal('Настройки записи','<label>Микрофон<select id="device"><option value="">Системный микрофон</option></select></label><label><input type="checkbox" style="width:auto" id="noise"> Подавление шума</label><label><input type="checkbox" style="width:auto" id="speakers"> Различать двух собеседников</label><label><input type="checkbox" style="width:auto" id="refine"> Уточнять текст через Whisper после записи</label><div>Распознавание русской речи выполняется на компьютере. Звук сохраняется в WAV. Перед записью получите согласие собеседника.</div><button class="black" id="apply">Сохранить</button>')
 $('noise').checked=localStorage.noise==='on'
 $('speakers').checked=localStorage.speakers!=='off'
 $('refine').checked=localStorage.refine!=='off'
 $('apply').onclick=()=>{localStorage.refine=$('refine').checked?'on':'off';localStorage.speakers=$('speakers').checked?'on':'off';localStorage.device=$('device').value;localStorage.noise=$('noise').checked?'on':'off';$('modal').close()}
 if(browserStudio)browserStudio.settings()
 const devices=await navigator.mediaDevices?.enumerateDevices()
 for(const d of devices||[])if(d.kind==='audioinput'&&d.deviceId&&$('device'))$('device').add(new Option(d.label||'Микрофон '+$('device').length,d.deviceId,false,d.deviceId===localStorage.device))
}
async function copyText(str){await navigator.clipboard.writeText(str);notify('Скопировано')}
function download(str,title){
 const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([str],{type:'text/plain;charset=utf-8'}));a.download=title+'.txt';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)
}
let liveText=''
$('copy').onclick=()=>copyText(liveText)
$('download').onclick=()=>download(liveText,draft||'Расшифровка')
function transcript(text='',partial=''){
 liveText=[text,partial].filter(Boolean).join(' ')
 const n=paintLyrics(text,partial)
 $('count').textContent=n+' '+(n%100>=11&&n%100<=14?'слов':n%10===1?'слово':[2,3,4].includes(n%10)?'слова':'слов')
 $('copy').disabled=$('download').disabled=!n
}
async function show(name){
 page=name
 for(const b of document.querySelectorAll('[data-page]')){
 const on=b.dataset.page===name;b.classList.toggle('on',on);$(b.dataset.page).hidden=!on
 }
 if(name==='studio'){draw();$('live').scrollTop=$('live').scrollHeight;return}
 records=await api('/sessions');render()
}
document.querySelectorAll('[data-page],.new').forEach(b=>b.onclick=()=>show(b.dataset.page||'studio'))
function rows(items,target,day){
 let html='',prev=''
 if(day)html='<div class="dayLabel">'+icon('headphones')+'Записи</div><h3>'+date(selected)+'<span>'+items.length+'</span></h3>'
 for(const s of items){
 const d=s.stamp.slice(0,10)
 if(d!==prev&&!day&&groupByDate())html+='<h3>'+date(d)+'</h3>'
 prev=d
 if(day){
 html+='<button class="entry" data-id="'+s.id+'"><b>'+icon('audio-lines')+'</b><span>'+esc(s.title)+'<small>'+s.stamp.slice(11,16)+' · '+clock(s.seconds)+'</small></span>'+icon('chevron-right')+'</button>'
 continue
 }
 html+='<button class="entry" data-id="'+s.id+'">'+icon('audio-lines')+'<span>'+resultTitle(s)+'<small>'+(groupByDate()?'':date(d)+' · ')+s.stamp.slice(11,16)+' · '+resultPreview(s)+'</small></span>'+clock(s.seconds)+icon('chevron-right')+'</button>'
 }
 const empty=day?icon('audio-lines')+'Нет записей':records.length?'Ничего не найдено':'Пока нет сессий'
 $(target).innerHTML=html+(items.length?'':'<div class="empty">'+empty+'</div>')
 $(target).querySelectorAll('button').forEach(b=>b.onclick=()=>detail(items.find(x=>x.id===b.dataset.id)))
 icons()
}
async function detail(s){
 const url='/sessions/'+s.id
 const audioUrl=browserStudio?await browserStudio.media(s):url
 sessionPanel(s,audioUrl,url)
 if(browserStudio)$('modal').addEventListener('close',()=>URL.revokeObjectURL(audioUrl),{once:true})
 $('rename').value=s.title;$('body').value=s.body;$('sound').download=s.title+'.wav'
 $('cp').onclick=()=>copyText($('body').value);$('txt').onclick=()=>download($('body').value,$('rename').value)
 $('apply').onclick=async()=>{
 const title=$('rename').value.trim()
 if(!title)return notify('Введите название')
 await api(url,'PATCH',{title,body:$('body').value});$('modal').close();show(page)
 }
 $('del').onclick=async()=>{
 if(!confirm('Удалить сессию вместе со звуком и текстом?'))return
 $('modal').close();await api(url,'DELETE');show(page)
 }
}
for(let i=0;i<12;i++)$('month').add(new Option(new Date(2020,i).toLocaleString('ru',{month:'long'}),i))
function render(){
 if(page==='library')return searchSessions()
 if(page!=='dates')return
 let d=new Date(selected+'T12:00');d.setDate(1)
 $('year').value=d.getFullYear();$('month').value=d.getMonth()
 const month=selected.slice(0,7),current=key(new Date()),counts=new Map()
 for(const s of records){
 const k=s.stamp.slice(0,10)
 counts.set(k,(counts.get(k)||0)+1)
 }
 const grid=$('grid'),previous=grid.dataset.month
 grid.dataset.month=month
 grid.innerHTML='Пн Вт Ср Чт Пт Сб Вс'.split(' ').map(t=>'<small>'+t+'</small>').join('')
 const offset=(d.getDay()+6)%7
 d.setMonth(d.getMonth()+1,0)
 const cells=Math.ceil((offset+d.getDate())/7)*7
 d.setDate(1-offset)
 for(let i=0;i<cells;i++,d.setDate(d.getDate()+1)){
 if(d.getFullYear()<1||d.getFullYear()>9999){grid.append(document.createElement('span'));continue}
 const k=key(d),b=document.createElement('button'),n=counts.get(k)||0
 b.classList.toggle('outside',!k.startsWith(month))
 b.classList.toggle('on',k===selected)
 b.setAttribute('aria-pressed',k===selected)
 if(k===current)b.setAttribute('aria-current','date')
 b.title=date(k)+(k===current?' · Сегодня':'')+(n?' · Записей '+n:'')
 b.setAttribute('aria-label',b.title)
 b.innerHTML='<span>'+d.getDate()+'</span>'+(n?'<b>'+icon('audio-lines')+n+'</b>':'')
 b.onclick=()=>{
 selected=k;render()
 $('grid').querySelector('.on').focus({preventScroll:true})
 }
 grid.append(b)
 }
 $('prev').disabled=month==='0001-01'
 $('next').disabled=month==='9999-12'
 rows(records.filter(s=>s.stamp.startsWith(selected)),'day',true)
 if(!matchMedia('(prefers-reduced-motion: reduce)').matches){
 const opts={duration:240,easing:'ease-out'}
 if(previous&&previous!==month)grid.animate([{transform:'translateX('+(month>previous?24:-24)+'px)',opacity:.4},{transform:'none',opacity:1}],opts)
 else grid.querySelector('.on').animate([{transform:'scale(.91)'},{transform:'scale(1)'}],opts)
 $('day').animate([{opacity:.5,transform:'translateY(6px)'},{opacity:1,transform:'none'}],opts)
 }
}
$('year').onkeydown=e=>{if(e.key==='Enter')e.target.blur()}
setupSearch()
function move(n){
 const y=+$('year').value
 if(!/^[0-9]{1,4}$/.test($('year').value)||!Number.isInteger(y)||y<1||y>9999)return render()
 const d=new Date();d.setFullYear(y,+$('month').value+n,1)
 if(d.getFullYear()>0&&d.getFullYear()<10000)selected=String(d.getFullYear()).padStart(4,'0')+'-'+pad(d.getMonth()+1)+'-01'
 render()
}
$('month').onchange=$('year').onchange=()=>move(0)
$('prev').onclick=()=>move(-1);$('next').onclick=()=>move(1);$('now').onclick=()=>{selected=key(new Date());render()}
function ui(state){
 const run=state==='run',paused=state==='pause'
 $('start').disabled=state==='wait'||state==='finish'
 $('start').innerHTML=run||paused?icon('square')+'Завершить':icon('mic')+'Начать запись'
 $('pause').hidden=!run&&!paused
 $('pause').innerHTML=paused?icon('play')+'Продолжить':icon('pause')+'Пауза'
 $('status').textContent={run:'Идёт запись · черновик',pause:'На паузе',wait:'Подключение микрофона…',finish:'Сохранение…',idle:'Готово к записи'}[state]
 $('status').parentElement.classList.toggle('recording',run)
 $('name').disabled=$('settings').disabled=!!session
 document.querySelector('[data-page=studio]').innerHTML=icon('mic')+(run||paused?$('time').textContent:'Запись')
 icons()
}
function release(s){
 s.stream?.getTracks().forEach(t=>t.stop())
 if(s.ctx.state!=='closed')s.ctx.close()
 s.lock?.release()
}
function end(s,error){
 if(session!==s)return
 session=null;release(s);s.ws?.close();volume=0;ui('idle');draw()
 $('error').textContent=error||''
 if(!error){draft='';$('titleText').textContent='Новая сессия';$('time').textContent='00:00:00';transcript()}
 if(page!=='studio')show(page)
}
function finish(){
 const s=session
 if(!s||s.stopping)return
 s.stopping=true;ui('finish')
 if(s.node)s.node.port.postMessage('stop')
 else end(s,'Микрофон отключён.')
}
$('pause').onclick=()=>{
 const s=session;s.paused=!s.paused;s.node.port.postMessage(s.paused?'pause':'resume')
 ui(s.paused?'pause':'run');draw()
}
$('start').onclick=async()=>{
 if(session)return finish()
 if(!navigator.mediaDevices?.getUserMedia||!window.AudioWorkletNode){$('error').textContent='Микрофон недоступен. Откройте сайт в современном браузере через HTTPS или на этом компьютере.';return}
 const s=session={ctx:new AudioContext(),samples:0,text:[]}
 ui('wait');$('error').textContent=''
 try{
 await s.ctx.resume()
 s.stream=await navigator.mediaDevices.getUserMedia({audio:{deviceId:localStorage.device||undefined,channelCount:1,echoCancellation:true,noiseSuppression:localStorage.noise==='on',autoGainControl:true}})
 s.stream.getAudioTracks()[0].onended=()=>{if(session===s)finish()}
 await s.ctx.audioWorklet.addModule('/assets/pcm.js')
 const ws=s.ws=browserStudio?browserStudio.recorder():new WebSocket((local?'ws://':'wss://')+location.host+'/record')
 ws.onopen=()=>ws.send(JSON.stringify({rate:s.ctx.sampleRate,title:draft,refine:localStorage.refine!=='off',speakers:localStorage.speakers!=='off'}))
 ws.onclose=()=>end(s,browserStudio?'Запись прервана. Проверьте свободное место и архив.':'Соединение прервано. Проверьте сохранённую часть в сессиях.')
 ws.onmessage=async e=>{
 if(session!==s)return
 const m=JSON.parse(e.data)
 if(m.ready){
 transcript();$('time').textContent='00:00:00'
 const node=s.node=new AudioWorkletNode(s.ctx,'pcm')
 node.port.onmessage=({data})=>{
 if(ws.readyState!==1)return
 if(!data){ws.send('stop');release(s);return}
 if(ws.bufferedAmount>8000000)return end(s,'Соединение слишком медленное. Проверьте сохранённую часть в сессиях.')
 ws.send(data);s.samples+=data.length
 let v=0;for(let x of data)v+=x*x
 volume=Math.min(1,Math.sqrt(v/data.length)/4200)
 const t=clock(s.samples/s.ctx.sampleRate)
 if(t!==$('time').textContent){$('time').textContent=t;document.querySelector('[data-page=studio]').lastChild.textContent=t}
 }
 s.ctx.createMediaStreamSource(s.stream).connect(node).connect(s.ctx.destination)
 ui('run');draw()
 try{s.lock=await navigator.wakeLock?.request('screen');if(session!==s)s.lock?.release()}catch{}
 }else if('done' in m){
 end(s,m.done?'':'Запись пуста. Проверьте микрофон.')
 if(m.done){
 records=await api('/sessions')
 const found=records.find(x=>x.id===m.done)
 if(found&&page==='studio'&&!session){detail(found);notify('Сессия сохранена')}
 else notify('Сессия сохранена')
 }
 }else{
 if('resolved' in m)s.text=[m.resolved]
 else if(m.final)s.text.push(m.final)
 transcript(s.text.join(' '),m.partial)
 }
 }
 }catch(e){end(s,e.name==='NotAllowedError'?'Разрешите доступ к микрофону в настройках браузера и повторите попытку.':'Не удалось включить микрофон. Проверьте устройство и настройки звука.')}
}
window.onbeforeunload=e=>{if(session){e.preventDefault();e.returnValue=true}}
let frame,amp=0
function draw(){
 cancelAnimationFrame(frame)
 const c=$('wave'),w=c.clientWidth,h=c.clientHeight
 if(!w)return
 const ctx=c.getContext('2d'),scale=Math.min(devicePixelRatio,2)
 if(c.width!==Math.round(w*scale)||c.height!==Math.round(h*scale)){c.width=Math.round(w*scale);c.height=Math.round(h*scale)}
 ctx.setTransform(scale,0,0,scale,0,0);ctx.clearRect(0,0,w,h)
 const running=session?.node&&!session.paused&&!session.stopping
 amp=running?amp*.88+volume*.12:0
 const phase=running?performance.now()/480:0
 const grad=ctx.createLinearGradient(0,0,w,0)
 for(let [x,v] of [[0,.04],[.18,.55],[.43,1],[.62,1],[.87,.45],[1,.04]])grad.addColorStop(x,'rgba(255,255,255,'+v+')')
 ctx.strokeStyle=grad
 for(let i=0;i<46;i++){
 const k=i/45
 ctx.beginPath();ctx.lineWidth=.8;ctx.globalAlpha=.18+.48*Math.pow(k,4)
 for(let x=0;x<=w;x+=2){
 const u=x/w,t=u*6.283185
 const env=Math.sin(Math.PI*u)**1.35
 const y=env*(Math.sin(t*3.12-1.1+k*3.7+phase)*(.6+.18*Math.cos(t*2+phase))+.32*Math.sin(t*5.1+.3-k*2+phase)+.16*Math.cos(t*1.7+k*5))
 ctx.lineTo(x,h*(.5+y*(running?.16+amp*.3:.376)))
 }
 ctx.stroke()
 }
 if(running)frame=requestAnimationFrame(draw)
}
window.onresize=draw
function today(){$('today').textContent=date(key(new Date()))}
today();setInterval(today,60000);icons();transcript();draw()
if(location.hash==='#calendar')show('dates')
if(location.hash==='#sessions')show('library')

// Import the mono PCM WAV produced by the phone without playing it through a microphone.
if(local){
 $('importAudio').hidden=false
 $('importAudio').onclick=()=>$('wavFile').click()
 $('wavFile').onchange=async e=>{
  const file=e.target.files[0]
  e.target.value=''
  if(!file)return
  const button=$('importAudio'),original=button.innerHTML
  button.disabled=true
  let ws
  try{
   const head=new DataView(await file.slice(0,44).arrayBuffer())
   const rate=head.getUint32(24,true)
   if(head.getUint32(0)!==0x52494646||head.getUint32(8)!==0x57415645||
      head.getUint32(36)!==0x64617461||head.getUint16(20,true)!==1||
      head.getUint16(22,true)!==1||head.getUint16(34,true)!==16||
      rate<8000||rate>96000||file.size<=44||file.size%2!==0)throw Error()
   ws=new WebSocket('ws://'+location.host+'/record')
   const id=await new Promise((resolve,reject)=>{
    ws.onopen=()=>ws.send(JSON.stringify({rate,title:file.name.slice(0,-4),refine:true,speakers:localStorage.speakers!=='off'}))
    ws.onclose=reject
    ws.onmessage=async event=>{
     const data=JSON.parse(event.data)
     if(data.done)return resolve(data.done)
     if(!data.ready)return
     try{
      for(let start=44;start<file.size;start+=32768){
       while(ws.readyState===1&&ws.bufferedAmount>524288)await new Promise(r=>setTimeout(r,50))
       if(ws.readyState!==1)throw Error()
       ws.send(await file.slice(start,start+32768).arrayBuffer())
       button.textContent=Math.floor(start/file.size*100)+'%'
      }
      button.textContent='Обработка…'
      ws.send('stop')
     }catch(err){reject(err)}
    }
   })
   records=await api('/sessions')
   const found=records.find(x=>x.id===id)
   if(page==='library')render()
   if(found&&!$('modal').open&&!session)detail(found)
   else notify('Запись в архиве')
  }catch{notify('Не удалось импортировать WAV. Выберите файл из «Голоса».')}
  finally{ws?.close();button.innerHTML=original;button.disabled=false}
 }
}
