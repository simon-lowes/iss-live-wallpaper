# How did each opening of a camera go? Seconds until it moves, and errors of the video element
import re
T = [(int(l[:13]) / 1e3, l[14:]) for l in open('/tmp/trace.txt', errors='replace').read().split('\n') if l[:13].isdigit()]
T.sort(key=lambda x: x[0]); at = [i for i, (t, l) in enumerate(T) if '== opening' in l] + [len(T)]
ok = bad = 0; tally = {}; seen = {}
for a, b in zip(at, at[1:]):
    t0 = T[a][0]; part = T[a:b]; err = [round(t - t0, 2) for t, l in part if 'VIDEO says error' in l]; got = [round(t - t0, 2) for t, l in part if 'video gets the live' in l]
    mv = next((round(t - t0, 2) for t, l in part if 'SCREEN MOVING [playing]' in l), None); ok += not err; bad += bool(err)
    modes = [l.split('mode ')[1].strip() for t, l in part if 'video gets the live' in l and 'mode ' in l]; tally[(tuple(modes[:1]), bool(err))] = tally.get((tuple(modes[:1]), bool(err)), 0) + 1
    if err or any(m != 'null' for m in modes) or mv is None or mv > 6: print(f"  OPENING {T[a][1].split()[-1]}: moving after {mv}, stream given at {got}, errors at {err}, modes {modes}")
    for t, l in part:
        if 'MODE ' in l and sum(seen.values()) < 12 and seen.setdefault(l[:60], 0) < 2: seen[l[:60]] += 1; print(f'     {t - t0:6.2f} {l[:460]}')
if len(at) > 1: print(f"  {ok} openings without an error, {bad} with"); print('  mode at the first request, error?, openings:', tally)
