# How did each opening of a camera go? Seconds until it moves, and errors of the video element
import re
T = [(int(l[:13]) / 1e3, l[14:]) for l in open('/tmp/trace.txt', errors='replace').read().split('\n') if l[:13].isdigit()]
T.sort(key=lambda x: x[0]); at = [i for i, (t, l) in enumerate(T) if '== opening' in l] + [len(T)]
ok = bad = 0
for a, b in zip(at, at[1:]):
    t0 = T[a][0]; part = T[a:b]; err = [round(t - t0, 2) for t, l in part if 'VIDEO says error' in l]; got = [round(t - t0, 2) for t, l in part if 'video gets the live' in l]
    mv = next((round(t - t0, 2) for t, l in part if 'SCREEN MOVING [playing]' in l), None); ok += not err; bad += bool(err)
    if err or mv is None or mv > 6: print(f"  OPENING {T[a][1].split()[-1]}: moving after {mv}, stream given at {got}, errors at {err}")
if len(at) > 1: print(f"  {ok} openings without an error, {bad} with")
