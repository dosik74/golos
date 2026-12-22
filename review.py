"""Background, local transcript refinement and links to the original audio."""
import asyncio
import audioop
import json
import re
import subprocess
import sys
import wave
from pathlib import Path
from speakers import Speakers

queue = asyncio.Semaphore(1)
jobs = {}


def track_file(path):
    tracker = Speakers()
    state = None
    with wave.open(str(path), 'rb') as source:
        rate = source.getframerate()
        while raw := source.readframes(rate):
            pcm, state = audioop.ratecv(raw, 2, 1, rate, 16000, state)
            tracker.feed(pcm)
    tracker.finish()
    return tracker


def checkpoints(words):
    # These are listening shortcuts, not a guarantee of factual accuracy.
    groups = []
    for i, w in enumerate(words):
        value = w['word'].lower().strip('.,!?;:«»')
        if not (re.search(r'\d', value) or w['probability'] < .65 or
                value in {'не','нет','без','нельзя','никогда','ни','кроме'}):
            continue
        if groups and i <= groups[-1][1]+1:
            groups[-1][1] = i
        else:
            groups.append([i, i])
    return [{'time':words[a]['start'],
             'label':' '.join(w['word'] for w in words[a:b+2])}
            for a,b in groups]


def prepare(result, path, tracker):
    words = json.loads(result)
    if not words:
        raise ValueError('No speech')
    if tracker is True:
        tracker = track_file(path)
    if tracker:
        text = tracker.format(words)
    else:
        text = ' '.join(w['word'] for w in words)
    return text, checkpoints(words)


async def run(path, tracker):
    async with queue:
        for device in ('cuda','cpu'):
            proc = await asyncio.create_subprocess_exec(
                sys.executable, str(Path(__file__).with_name('refine.py')), str(path), device,
                stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
            try:
                data, _ = await asyncio.wait_for(proc.communicate(), timeout=7200)
            finally:
                if proc.returncode is None:
                    proc.kill()
                    await proc.wait()
            if proc.returncode == 0:
                return await asyncio.to_thread(prepare, data, path, tracker)
        raise RuntimeError('Whisper unavailable')


def init(db):
    db.execute('CREATE TABLE IF NOT EXISTS reviews(id TEXT PRIMARY KEY,draft TEXT,refined TEXT,checks TEXT)')


def schedule(db, uid, path, tracker):
    draft = db.execute('SELECT body FROM sessions WHERE id=?',(uid,)).fetchone()[0]
    db.execute('INSERT OR REPLACE INTO reviews VALUES(?,?,NULL,NULL)',(uid,draft))

    async def work():
        try:
            refined, checks = await run(path,tracker)
            if db.execute('SELECT 1 FROM sessions WHERE id=?',(uid,)).fetchone():
                db.execute('UPDATE reviews SET refined=?,checks=? WHERE id=?',
                           (refined,json.dumps(checks,ensure_ascii=False),uid))
                db.execute('UPDATE sessions SET body=? WHERE id=? AND body=?',(refined,uid,draft))
        except Exception as error:
            print('Refinement failed:',type(error).__name__,file=sys.stderr)
        finally:
            jobs.pop(uid,None)
    jobs[uid] = asyncio.create_task(work())


def status(db,uid):
    if uid in jobs:
        return {'state':'pending'}
    row = db.execute('SELECT draft,refined,checks FROM reviews WHERE id=?',(uid,)).fetchone()
    if not row:
        return {'state':'original'}
    if not row[1]:
        return {'state':'failed'}
    return dict(state='ready',draft=row[0],refined=row[1],checks=json.loads(row[2]))

