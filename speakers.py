"""Session-local speaker tracking. PCM input is 16 kHz mono, 16 bits."""
import numpy as np
import onnxruntime as ort
import sherpa_onnx as sh

opts=ort.SessionOptions()
opts.intra_op_num_threads=2
opts.inter_op_num_threads=1
segment=ort.InferenceSession('sherpa-onnx-pyannote-segmentation-3-0/model.onnx',opts,providers=['CPUExecutionProvider'])
extractor=sh.SpeakerEmbeddingExtractor(sh.SpeakerEmbeddingExtractorConfig(model='speaker.onnx',num_threads=2))
# Powerset outputs: silence, 3 individual speakers, 3 possible pairs.
classes=np.array([0,1,2,3,-1,-1,-1])
def unit(v):
    return v/max(1e-9,np.linalg.norm(v))

def embedding(samples):
    if len(samples)<7200:return None
    stream=extractor.create_stream()
    stream.accept_waveform(16000,samples)
    stream.input_finished()
    return unit(np.array(extractor.compute(stream))) if extractor.is_ready(stream) else None

class Speakers:
    def __init__(self):
        self.samples=bytearray()
        self.offset=0
        self.labels=np.empty(0,dtype=np.int8)
        self.profiles=[]
        self.words=[]
        self.failed=False

    def feed(self,pcm):
        self.samples.extend(pcm)
        if len(self.samples)>=320000:self.process()

    def process(self):
        if not self.samples:return
        signal=np.frombuffer(self.samples,dtype='<i2').astype('float32')/32768
        size=min(len(signal),160000)
        n=(size+799)//800
        if self.offset+n<=len(self.labels):return
        x=np.zeros((1,1,160000),'float32')
        x[0,0,:size]=signal[:size]
        pred=segment.run(None,{'x':x})[0][0].argmax(1)
        indexes=np.clip(np.rint((np.arange(n)*800+400-495)/270).astype(int),0,len(pred)-1)
        raw=classes[pred[indexes]]
        # Remove isolated 50 ms fluctuations.
        raw[1:-1]=np.where(raw[:-2]==raw[2:],raw[:-2],raw[1:-1])
        prior=self.labels[self.offset:]
        out=np.minimum(raw,0).astype(np.int8)
        used=set()
        groups=sorted(set(raw[raw>0]),key=lambda k:np.argmax(raw==k))
        for k in groups:
            mask=raw==k
            indexes=np.flatnonzero(mask)
            if len(indexes)<3:continue
            votes=prior[mask[:len(prior)]]
            votes=votes[votes>0]
            vec=embedding(x.reshape(-1,800)[:n][mask].reshape(-1))
            scores=[float(v@vec) if vec is not None else 0 for v in self.profiles]
            candidate=int(np.argmax(scores))+1 if scores else 1
            if len(votes)>=4:
                who=int(np.bincount(votes).argmax())
            elif not scores:
                who=2 if 1 in used else 1
            elif len(scores)==1:
                who=2 if 1 in used or (vec is not None and scores[0]<.37) else 1
            elif candidate in used and len(used)==1:
                who=3-candidate
            else:
                who=candidate
            if vec is not None:
                if who>len(self.profiles) and who==len(self.profiles)+1:
                    self.profiles.append(vec)
                elif who<=len(scores) and scores[who-1]>.4 and len(indexes)>20:
                    self.profiles[who-1]=unit(.8*self.profiles[who-1]+.2*vec)
            used.add(who)
            out[mask]=who
        # Prefer the middle of the overlapping windows to their edges.
        cut=min(len(prior)//2,n)
        self.labels=np.concatenate((self.labels[:self.offset+cut],out[cut:]))
        if size==160000:
            self.offset+=100
            del self.samples[:160000]

    def finish(self):
        self.process()
        if self.offset+(len(self.samples)+1599)//1600>len(self.labels):self.process()

    def format(self,words):
        groups=[]
        for w in words:
            a=int(w['start']*20)
            b=max(a+1,round(w['end']*20))
            region=self.labels[a:b]
            spoken=region[region!=0]
            if len(spoken):
                speaker=int(np.bincount(spoken+1).argmax())-1
            else:
                speaker=groups[-1][0] if groups else 1
            if not groups or groups[-1][0]!=speaker:
                groups.append((speaker,[]))
            groups[-1][1].append(w['word'])
        return '\n'.join(('Говорят одновременно' if k==-1 else f'Участник {k}')+': '+' '.join(words) for k,words in groups)

