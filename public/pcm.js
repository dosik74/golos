class Recorder extends AudioWorkletProcessor{
 constructor(){super();this.buf=new Int16Array(4096);this.n=0;this.paused=false
 this.port.onmessage=({data})=>{this.paused=data!=='resume';if(data==='stop'){if(this.n)this.port.postMessage(this.buf.slice(0,this.n));this.port.postMessage(null)}}}
 process(inputs){if(!this.paused&&inputs[0][0])for(let x of inputs[0][0]){
 this.buf[this.n++]=Math.round(Math.max(-1,Math.min(1,x))*32767)
 if(this.n===4096){this.port.postMessage(this.buf);this.n=0}
 }return true}
}
registerProcessor('pcm',Recorder)
