#!/usr/bin/env python3
"""pack_voices.py — gen_voices.mjs 가 만든 WAV 를 게임에 넣을 꼴로 묶는다. 표준 라이브러리 + ffmpeg.
쓰는 법: python3 tools/voice/pack_voices.py [--src voice_src] [--out voice_src/_pack] [--model 엔진 이름] [--voice-tag 꼬리표] [--script lines_ja.json]
 · 목소리마다 한 파일(<키>.mp3)로 잇는다. 파일 수를 줄이려는 것이다(아티팩트는 파일 수에 한도가 있다). 조각의 자리는 index.json 에 적는다.
 · 조각마다 앞뒤 무음을 자르고, 크기를 고르게 맞춘다(평균 크기 기준, 최대 +9 dB, 꼭대기는 -1.5 dB 아래).
 · 듣기용: samples.mp3(목소리 견본을 차례로), lines_demo.mp3(같은 대사를 목소리 4가지로)."""
import sys, os, json, wave, array, subprocess, math, datetime, tempfile
A = sys.argv[1:]; opt = lambda k, d: A[A.index(k) + 1] if k in A else d
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(os.path.dirname(HERE))
SRC = os.path.abspath(opt('--src', os.path.join(ROOT, 'voice_src'))); OUT = os.path.abspath(opt('--out', os.path.join(SRC, '_pack')))
CFG = json.load(open(os.path.join(HERE, 'lines.json'), encoding='utf-8')); MAN = json.load(open(os.path.join(SRC, 'manifest.json'), encoding='utf-8')) if os.path.exists(os.path.join(SRC, 'manifest.json')) else {}
RATE, GAP, PAD, THR, TARGET, PEAK = 24000, 0.2, 0.05, 130, 2300, 27500   # RATE 는 첫 파일을 읽을 때 그 파일의 값으로 바뀐다(엔진마다 다르다: OpenAI 24 kHz, Supertonic 44.1 kHz)      # 조각 사이 무음(초) · 남기는 여백(초) · 무음 기준(16비트 크기) · 목표 평균 크기 · 꼭대기 한도

def load(path):
    global RATE
    w = wave.open(path); assert w.getsampwidth() == 2, path; ch = w.getnchannels(); RATE = w.getframerate()
    a = array.array('h'); a.frombytes(w.readframes(w.getnframes()))
    return a if ch == 1 else array.array('h', (sum(a[i:i + ch]) // ch for i in range(0, len(a), ch)))
def trim(a):
    n = len(a); i = 0
    while i < n and abs(a[i]) < THR: i += 1
    j = n - 1
    while j > i and abs(a[j]) < THR: j -= 1
    p = int(PAD * RATE); return a[max(0, i - p):min(n, j + 1 + p)]
def level(a, db=0):
    if not len(a): return a
    rms = math.sqrt(sum(x * x for x in a) / len(a)) or 1; pk = max(1, max(abs(x) for x in a)); g = min(min(TARGET / rms, 2.82) * 10 ** (db / 20), PEAK / pk)
    fade = int(0.008 * RATE); out = array.array('h', (max(-32768, min(32767, int(x * g))) for x in a))
    for k in range(min(fade, len(out) // 2)): out[k] = out[k] * k // fade; out[-1 - k] = out[-1 - k] * k // fade    # 끝이 툭 끊기지 않게 6 ms 동안 줄인다
    return out
# 연기에 맞춘 크기. 엔진은 속삭임도 외침도 같은 크기로 만든다(Irodori 351개의 평균 크기 표준편차 0.7 dB). 대본의 태그를 보고 되돌린다
SCRIPT = {}; _sp = opt('--script', '')
if _sp: SCRIPT = {l['id']: l for l in json.load(open(_sp, encoding='utf-8'))['lines']}
SOFT, MILD, LOUD = ('hushed', 'whisper', 'murmured', 'quiet'), ('musing', 'weary', 'timid', 'sheepish', 'resigned', 'tired'), ('calling out', 'angry', 'indignant', 'startled', 'excited', 'forceful', 'panting', 'protesting')
def acted(cid, key):
    l = SCRIPT.get(cid)
    if not l: return 0
    t = (l.get('by', {}).get(key) or l['ja']).lower(); return -5 if any(w in t for w in SOFT) else 3 if any(w in t for w in LOUD) else -2 if any(w in t for w in MILD) else 0
def wavout(samples, path):
    w = wave.open(path, 'wb'); w.setnchannels(1); w.setsampwidth(2); w.setframerate(RATE); w.writeframes(samples.tobytes()); w.close()
def mp3(samples, path, kbps=96):
    # 임시 파일은 시스템 임시 폴더에 둔다(연결 폴더 안에서는 지우기가 막혀 있을 수 있다)
    tmp = os.path.join(tempfile.gettempdir(), 'pack_' + os.path.basename(path) + '.wav'); w = wave.open(tmp, 'wb'); w.setnchannels(1); w.setsampwidth(2); w.setframerate(RATE); w.writeframes(samples.tobytes()); w.close()
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', tmp, '-ac', '1', '-ar', str(RATE), '-codec:a', 'libmp3lame', '-b:a', f'{kbps}k', path], check=True); os.remove(tmp)
sil = lambda sec: array.array('h', bytes(int(sec * RATE) * 2))
def rate_of(path):
    global RATE
    RATE = wave.open(path).getframerate(); return RATE

# 묶음(pack): 대사를 쓰임새별로 나눈 것(life 한 줄 말 · talk 대화 · eat 가게 …). 게임은 묶음 × 목소리마다 한 파일을 쓸 때 받아서 푼다(다 풀어 두면 메모리를 많이 쓴다)
os.makedirs(OUT, exist_ok=True); PK = {L['id']: L.get('pack', 'life') for L in CFG['lines']}
MODEL = opt('--model', CFG.get('model')); VTAG = opt('--voice-tag', '')   # 다른 엔진으로 만든 것을 묶을 때: --model 이름, --voice-tag 꼬리표(색인의 voice 가 '꼬리표:f1' 꼴이 된다)
idx = {'v': 2, 'model': MODEL, 'made': datetime.date.today().isoformat(), 'packs': {}, 'lines': {L['id']: {'t': L['text'], 'p': PK[L['id']]} for L in CFG['lines']}}
for key in CFG['voices']:
    have = sorted(k.split('/')[1] for k in MAN if k.startswith(key + '/') and k.split('/')[1] in PK and os.path.exists(os.path.join(SRC, key, k.split('/')[1] + '.wav')))
    for pack in sorted(set(PK[c] for c in have)):
        clips = [c for c in have if PK[c] == pack]; rate_of(os.path.join(SRC, key, clips[0] + '.wav')); buf = sil(0.1); pos = {}
        for cid in clips:
            a = level(trim(load(os.path.join(SRC, key, cid + '.wav'))), acted(cid, key)); pos[cid] = [round(len(buf) / RATE, 3), round(len(a) / RATE, 3)]; buf.extend(a); buf.extend(sil(GAP))
        name = f'{pack}_{key}.mp3'; mp3(buf, os.path.join(OUT, name), 96 if RATE <= 24000 else 128); idx['rate'] = RATE; idx['packs'].setdefault(pack, {})[key] = {'file': name, 'voice': f'{VTAG}:{key}' if VTAG else CFG['voices'][key]['voice'], 'sec': round(len(buf) / RATE, 1), 'clips': pos}
        print(f'{name}: 조각 {len(clips)}개 · {len(buf) / RATE:.1f}초 · {os.path.getsize(os.path.join(OUT, name)) // 1024} KB')
json.dump(idx, open(os.path.join(OUT, 'index.json'), 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
# 듣기용 두 파일
order = [v for v in CFG.get('sampleVoices', []) if os.path.exists(os.path.join(SRC, '_' + v, 'sample.wav'))]
if order:
    rate_of(os.path.join(SRC, '_' + order[0], 'sample.wav')); buf = sil(0.2)
    for v in order: buf.extend(level(trim(load(os.path.join(SRC, '_' + v, 'sample.wav'))))); buf.extend(sil(0.8))
    wavout(buf, os.path.join(OUT, 'samples.wav')); print('samples.wav 순서:', ' → '.join(order))
demo = [c for c in opt('--demo', 'bump_01,queue_02,rain_01,phone_01').split(',') if c in idx['lines']]; keys = [k for k in CFG['voices'] if any(k in P for P in idx['packs'].values())]
if demo and keys:
    buf = sil(0.2)
    for c in demo:
        for k in keys:
            f = os.path.join(SRC, k, c + '.wav')
            if os.path.exists(f): buf.extend(level(trim(load(f)))); buf.extend(sil(0.45))
        buf.extend(sil(0.6))
    wavout(buf, os.path.join(OUT, 'lines_demo.wav')); print('lines_demo.wav: 대사', ' / '.join(idx['lines'][c]['t'] for c in demo), '· 목소리 순서', ' → '.join(keys))
cmp = os.path.join(SRC, '_compare')
if os.path.isdir(cmp):
    for E in CFG.get('compare', {}).get('engines', []):
        d0 = os.path.join(cmp, E['id']); f0 = sorted(os.listdir(d0))[:1] if os.path.isdir(d0) else []
        if not f0: continue
        rate_of(os.path.join(d0, f0[0])); V = E['voices']; parts = [V] if len(V) <= 6 else [V[k:k + 5] for k in range(0, len(V), 5)]   # 목소리가 많으면 다섯씩 나눈다
        for n, part in enumerate(parts):
            buf = sil(0.2); got = []
            for v in part:
                fs = sorted(f for f in os.listdir(d0) if f.startswith(v + '_'))
                for f in fs: buf.extend(level(trim(load(os.path.join(d0, f))))); buf.extend(sil(0.5))
                if fs: got.append(v); buf.extend(sil(0.5))
            name = 'compare_' + E['id'] + (f'_{n + 1}' if len(parts) > 1 else '') + '.wav'
            if got: wavout(buf, os.path.join(OUT, name)); print(f"{name}: {len(buf) / RATE:.0f}초 · {RATE} Hz · 목소리 순서", ' → '.join(got))
print('끝:', OUT)
