# report.py : from /tmp/trace.txt, for each return to the desktop: every moment at which the picture moves or stands still
import re
T = []
for l in open('/tmp/trace.txt', errors='replace'):
    m = re.match(r'(\d{13}) (\w+) (.*)', l.rstrip('\n'))
    if m: T.append((int(m[1]), m[2], m[3]))
T.sort(key=lambda x: x[0]); marks = [(x, m) for x, w, m in T if w == 'USER' and m.startswith('== ')]; all_ = []
print('  start: ' + '; '.join(m.replace('SCREEN ', '') for x, w, m in T if x < marks[0][0] and w == 'FRAME')[:700])
for i, (t, m) in enumerate(marks):
    if 'returns' not in m: continue
    stop = marks[i + 1][0]; plan = marks[i - 1][1].split()[-1]
    ev = [(x - t, m) for x, w, m in T if t - 300 <= x < stop and (w in ('FRAME', 'PAGE', 'LOG') or (w == 'APP' and 'looks' not in m) or (w == 'USER' and 'network' in m))]
    still, last, moving, first = 0, 0, False, None; steady = None
    for x, m in ev:
        if not m.startswith('SCREEN') and m != 'NEW PLAYER': continue
        x = max(x, 0)
        if not moving: still += x - last
        was = moving; last = x; moving = m.startswith('SCREEN MOVING')
        if moving and not was: steady = x
        if moving and first is None: first = x
    if not moving: still += stop - t - last; steady = None
    all_.append(still); tags = [k for k in ('JUMP to', 'NEW PLAYER', 'SKIP', 'REFUSED') if any(k in m for _, m in ev)]
    up = [x for x, m in ev if m == 'network works']; tags += [f'network back after {up[0] / 1000:.1f} s, steady {(steady - up[0]) / 1000 if steady is not None else 99:.1f} s later'] if up else []
    print(f'  VISIT {len(all_)} ({plan}) first movement {"NEVER" if first is None else f"{first / 1000:.2f} s"}, steady from {"-" if steady is None else f"{steady / 1000:.2f} s"}, standing still {still / 1000:.2f} of {(stop - t) / 1000:.1f} s, at the end {"moving" if moving else "STILL"} {tags or ""}')
    print('     ' + '; '.join(f'{x / 1000:.2f} ' + m.replace('SCREEN ', '') for x, m in ev)[:1900])
s = sorted(all_); print(f'  == {len(s)} returns, standing still in all: ' + ' '.join(f'{x / 1000:.2f}' for x in s))
