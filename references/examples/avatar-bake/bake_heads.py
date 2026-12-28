import sys, time; sys.path.insert(0, './ava/src'); from heads import *; from pack import pack; from headspec import H as SPEC; import avlib
want = sys.argv[1:] or list(SPEC); t = time.time()
for k in want:
    try: p, s = make(k, **SPEC[k]); n = pack(f'{OUT}{k}.bin', p, s); print(k, n // 1024, sum(os.path.getsize(OUT + f) for f in os.listdir(OUT) if f.startswith(k)) // 1024, 'KB', round(time.time() - t), 's', flush=True)
    except Exception as e: print(k, 'FAIL', repr(e), flush=True)
    avlib._hm.clear()
