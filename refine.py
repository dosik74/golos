"""Isolated local second pass. No network or database access."""
import audioop
import json
import os
from pathlib import Path
import sys
import wave

import numpy as np

MODEL = Path.home() / 'GolosStudio' / 'whisper-turbo'


def load_model(device):
    if device == 'cuda':
        import nvidia.cublas
        directory = Path(next(iter(nvidia.cublas.__path__))) / 'bin'
        os.environ['PATH'] = str(directory) + os.pathsep + os.environ['PATH']
        if hasattr(os, 'add_dll_directory'):
            global dll_path
            dll_path = os.add_dll_directory(str(directory))
    from faster_whisper import WhisperModel
    return WhisperModel(str(MODEL), device=device, cpu_threads=8,
                        compute_type='int8_float16' if device == 'cuda' else 'int8',
                        local_files_only=True)


def transcribe(path, model):
    with wave.open(str(path), 'rb') as src:
        rate = src.getframerate()
        assert src.getnchannels() == 1 and src.getsampwidth() == 2
        # Bound memory on long recordings. Cut at the quietest half-second
        # near each five-minute boundary.
        while src.tell() < src.getnframes():
            start = src.tell()
            raw = src.readframes(300 * rate)
            if src.tell() < src.getnframes():
                width = rate // 2
                end = min(range(290 * rate, 299 * rate, width),
                          key=lambda i: audioop.rms(raw[i*2:(i+width)*2], 2)) + width//2
                src.setpos(start + end)
                raw = raw[:end*2]
            pcm = audioop.ratecv(raw, 2, 1, rate, 16000, None)[0]
            signal = np.frombuffer(pcm, dtype='<i2').astype('float32') / 32768
            segments, _ = model.transcribe(
                signal, language='ru', task='transcribe', beam_size=5, temperature=0,
                word_timestamps=True, condition_on_previous_text=False,
                vad_filter=True, vad_parameters={'min_silence_duration_ms': 550},
                hallucination_silence_threshold=2.0)
            for segment in segments:
                for word in segment.words or []:
                    if word.word.strip():
                        yield dict(start=round(start/rate + word.start, 3),
                                   end=round(start/rate + word.end, 3),
                                   word=word.word.strip(), probability=round(word.probability, 3))


if __name__ == '__main__':
    engine = load_model(sys.argv[2])
    print(json.dumps(list(transcribe(sys.argv[1], engine)), ensure_ascii=True))
