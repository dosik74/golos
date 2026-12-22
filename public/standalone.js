// Loaded only by the static Vercel build. Audio never leaves this origin's IndexedDB.
window.offlineStudio=(()=>{
 const $=id=>document.getElementById(id)
 const db=new Promise((resolve,reject)=>{
  const req=indexedDB.open('golos-recordings',1)
  req.onupgradeneeded=()=>{
   req.result.createObjectStore('sessions',{keyPath:'id'})
   req.result.createObjectStore('parts')
  }
  req.onsuccess=()=>resolve(req.result)
  req.onerror=()=>reject(req.error)
 })
 async function transaction(write,fn){
  const conn=await db
  return new Promise((resolve,reject)=>{
   const t=conn.transaction(['sessions','parts'],write?'readwrite':'readonly')
   t.onabort=()=>reject(t.error)
   const req=fn(t.objectStore('sessions'),t.objectStore('parts'))
   t.oncomplete=()=>resolve(req?.result)
  })
 }
 const range=id=>IDBKeyRange.bound([id,0],[id,Number.MAX_SAFE_INTEGER])
 const get=id=>transaction(false,s=>s.get(id))
 async function update(id,changes){
  return transaction(true,store=>{
   const req=store.get(id)
   req.onsuccess=()=>{if(req.result)store.put({...req.result,...changes})}
  })
 }
 const mode=()=>localStorage.whisperMode||'base'
 const info=msg=>$('modelInfo').textContent=msg
 const choices={base:'Base · 80 МБ',small:'Small · 250 МБ',turbo:'Large v3 Turbo · 760 МБ'}
 let worker,serial=0,broken=false
 const pending=new Map(),processing=new Set()
 function reset(){
  worker?.terminate();worker=null
  for(const callback of pending.values())callback.reject(Error('Whisper unavailable'))
  pending.clear()
  $('prepare').hidden=false
 }
 function fail(){
  broken=true;reset()
  info('Whisper недоступен. Проверьте сеть или выберите меньшую модель.')
 }
 function recognize(pcm,rate){
  if(broken)return Promise.reject(Error('Model unavailable'))
  if(!worker){
   info('Загрузка Whisper…')
   worker=new Worker('/assets/speech-worker.js',{type:'module'})
   worker.onerror=fail
   worker.onmessage=({data})=>{
    if(data.error){console.warn(data.error);fail();return}
    if(data.ready){$('prepare').hidden=true;info('Whisper готов · Записи на этом устройстве')}
    if(data.progress!==undefined)info('Загрузка Whisper · '+data.progress+' МБ')
    if(data.id){pending.get(data.id)?.resolve(data.text);pending.delete(data.id)}
   }
  }
  return new Promise((resolve,reject)=>{
   const id=++serial
   pending.set(id,{resolve,reject})
   worker.postMessage({id,mode:mode(),rate,pcm},pcm?[pcm]:[])
  })
 }
 $('prepare').onclick=()=>{broken=false;recognize().catch(fail)}
 info('Архив в этом браузере · '+choices[mode()])
 function wav(rate,bytes){
  const header=new ArrayBuffer(44),d=new DataView(header)
  for(const [i,c] of [...'RIFF    WAVEfmt     '].entries())d.setUint8(i,c.charCodeAt(0))
  d.setUint32(4,36+bytes,true);d.setUint32(16,16,true)
  d.setUint16(20,1,true);d.setUint16(22,1,true)
  d.setUint32(24,rate,true);d.setUint32(28,rate*2,true)
  d.setUint16(32,2,true);d.setUint16(34,16,true)
  d.setUint32(36,0x64617461);d.setUint32(40,bytes,true)
  return header
 }
 async function media(s){
  const blocks=await transaction(false,(_,p)=>p.getAll(range(s.id)))
  const bytes=blocks.reduce((a,b)=>a+b.size,0)
  return URL.createObjectURL(new Blob([wav(s.rate,bytes),...blocks],{type:'audio/wav'}))
 }
 async function convert(id){
  const s=await get(id)
  const sentences=[]
  for(let i=0;i<s.parts;){
   const blocks=[]
   let bytes=0
   while(i<s.parts&&bytes<s.rate*2*27){
    const block=await transaction(false,(_,p)=>p.get([id,i++]))
    blocks.push(block);bytes+=block.size
    if(s.seconds>27&&bytes>s.rate*2*17){
     const tail=new Int16Array(await block.slice(-Math.min(block.size,4000)).arrayBuffer())
     if(tail.every(v=>Math.abs(v)<500))break
    }
   }
   const text=await recognize(await new Blob(blocks).arrayBuffer(),s.rate)
   if(text)sentences.push(text)
  }
  return sentences.join(' ')
 }
 async function api(url,method,data){
  const [,,id,action]=url.split('/')
  if(!id)return (await transaction(false,s=>s.getAll())).filter(s=>s.id!==activeId).sort((a,b)=>b.stamp.localeCompare(a.stamp))
  if(action==='review'){
   if(processing.has(id))return {state:'pending'}
   const s=await get(id)
   return {state:'browser',text:s.body,failed:s.failed}
  }
  if(action?.startsWith('refine')){
   broken=false
   const refined=await convert(id)
   if(!refined)throw Error('No speech')
   return {refined,checks:[]}
  }
  if(method==='PATCH')return update(id,data)
  if(method==='DELETE')return transaction(true,(s,p)=>{s.delete(id);p.delete(range(id))})
 }
 let activeId=null
 function recorder(){
  const id=crypto.randomUUID()
  let s,frames=[],bytes=0,part=0,samples=0,write=Promise.resolve(),decode=Promise.resolve()
  let first=0,failed=false,body='',stopped=false,quiet=0
  const channel={readyState:1,bufferedAmount:0,close(){channel.readyState=3;if(activeId===id)activeId=null}}
  const emit=data=>{if(channel.readyState===1)channel.onmessage({data:JSON.stringify(data)})}
  setTimeout(()=>channel.onopen(),0)
  function flush(){
   if(!bytes)return
   const blob=new Blob(frames),index=part++,seconds=samples/s.rate
   frames=[];bytes=0
   write=write.then(()=>transaction(true,(sessions,parts)=>{
    parts.put(blob,[id,index])
    sessions.put({...s,body,parts:index+1,seconds})
   }))
   write.catch(()=>{
    if(channel.readyState===1){channel.close();channel.onclose()}
   })
  }
  function queue(){
   const from=first,to=first=part,stored=write
   if(from===to||failed)return
   decode=decode.then(async()=>{
    if(failed)return
    await stored
    const blobs=await transaction(false,(_,p)=>p.getAll(IDBKeyRange.bound([id,from],[id,to-1])))
    const result=await recognize(await new Blob(blobs).arrayBuffer(),s.rate)
    if(result){
     body=(body+' '+result).trim()
     await update(id,{body})
     if(!stopped)emit({resolved:body})
    }
   }).catch(()=>{failed=true})
  }
  channel.send=msg=>{
   if(!s){
    const {rate,title}=JSON.parse(msg)
    const now=new Date(),stamp=new Date(+now-now.getTimezoneOffset()*60000).toISOString().slice(0,19)
    s={id,rate,stamp,title:title||'Сессия '+stamp.slice(11,16)}
    activeId=id;broken=false
    navigator.storage?.persist?.().catch(()=>{})
    recognize().catch(()=>{failed=true})
    emit({ready:true});return
   }
   if(msg==='stop'){
    stopped=true;flush();queue()
    write.then(()=>{
     if(samples){
      processing.add(id)
      decode.then(async()=>{
       if(!failed&&samples/s.rate<=27&&part>7){
        try{
         const final=await convert(id)
         if(final)body=final
        }catch{failed=true}
       }
       await update(id,{body,failed})
      }).finally(()=>processing.delete(id))
     }
     emit({done:samples?id:''})
    }).catch(()=>{})
    return
   }
   frames.push(msg);bytes+=msg.byteLength;samples+=msg.length
   if(bytes>=s.rate*2)flush()
   if(part-first>=7){
    let peak=0
    for(const sample of msg)peak=Math.max(peak,Math.abs(sample))
    quiet=peak<500?quiet+msg.length:0
    if(quiet>=s.rate*.32||part-first>=24){flush();queue();quiet=0}
   }
  }
  return channel
 }
 function settings(){
  $('speakers').parentElement.hidden=true
  $('refine').parentElement.hidden=true
  $('content').querySelector('div').innerHTML='<label>Whisper на устройстве<select id="mode"></select></label><p>Модели загружаются с Hugging Face. Для Turbo нужно много памяти. Аудио и текст остаются в этом браузере. Очистка данных сайта удалит архив. Скачивайте важные записи и не блокируйте экран.</p>'
  for(const [key,value] of Object.entries(choices))$('mode').add(new Option(value,key,false,key===mode()))
  $('mode').disabled=processing.size>0||pending.size>0
  $('apply').addEventListener('click',()=>{
   if($('mode').value!==mode()){
    localStorage.whisperMode=$('mode').value;reset();broken=false;info('Архив в этом браузере · '+choices[mode()])
   }
  },{capture:true})
 }
 return {recorder,api,media,settings}
})()
