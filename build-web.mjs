import {cpSync,readFileSync,writeFileSync,mkdirSync} from 'node:fs'
mkdirSync('dist/assets',{recursive:true})
cpSync('public','dist/assets',{recursive:true})
for(const filename of ['transformers.min.js','ort-wasm-simd-threaded.jsep.wasm','ort-wasm-simd-threaded.jsep.mjs']){
 cpSync('node_modules/@huggingface/transformers/dist/'+filename,'dist/assets/'+filename)
}
const html=readFileSync('public/index.html','utf8')
 .replace('<script defer src="/assets/app.js">','<script defer src="/assets/standalone.js"></script><script defer src="/assets/app.js">')
 .replace('<p id="error"', '<div class="browserInfo"><span id="modelInfo">Записи хранятся в этом браузере</span><button id="prepare">Загрузить Whisper</button></div><p id="error"')
writeFileSync('dist/index.html',html)
