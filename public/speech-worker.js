import {env,pipeline} from './transformers.min.js'
env.allowLocalModels=false
env.backends.onnx.wasm.wasmPaths=new URL('./',self.location.href).href
env.backends.onnx.wasm.numThreads=1
const models={
 base:['Xenova/whisper-base','64da57285918e20ea79ea5c88eed7197933abaa8','q8'],
 small:['Xenova/whisper-small','2d67713f236afa48a18992566e7647f6ca848e13','q8'],
 turbo:['onnx-community/whisper-large-v3-turbo','360ebcde2559d60bb474678be3c1de9ef347d01a','q4']
}
let recognizer
async function run({id,mode,pcm,rate}){
 try{
  if(!recognizer){
   const [repo,revision,dtype]=models[mode]
   const files={}
   let last=-1
   recognizer=await pipeline('automatic-speech-recognition',repo,{
    revision,dtype,device:'wasm',progress_callback:e=>{
     if(e.status==='progress'){
      files[e.file]=e.loaded
      const progress=Math.round(Object.values(files).reduce((a,b)=>a+b,0)/1048576)
      if(progress!==last){postMessage({progress});last=progress}
     }
    }
   })
   postMessage({ready:true})
  }
  let text=''
  if(pcm){
   const samples=new Int16Array(pcm),audio=new Float32Array(Math.floor(samples.length*16000/rate))
   let energy=0
   for(let i=0;i<audio.length;i++){
    const start=Math.floor(i*rate/16000),end=Math.max(start+1,Math.floor((i+1)*rate/16000))
    let sum=0
    for(let j=start;j<end;j++)sum+=samples[j]
    audio[i]=sum/((end-start)*32768)
    energy+=audio[i]*audio[i]
   }
   if(audio.length>4800&&energy/audio.length>0.000001){
    const result=await recognizer(audio,{language:'ru',task:'transcribe',max_new_tokens:240,do_sample:false})
    text=result.text.trim()
   }
  }
  postMessage({id,text})
 }catch(e){postMessage({id,error:String(e)})}
}
let tail=Promise.resolve()
onmessage=e=>{tail=tail.then(()=>run(e.data))}
