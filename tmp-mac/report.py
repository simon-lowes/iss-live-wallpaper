# report.py : from /tmp/trace.txt, for each return to the desktop: when does macOS report it, what does the app do, when does the picture move?
import re
T = []
for l in open('/tmp/trace.txt', errors='replace'):
    m = re.match(r'(\d{13}) (\w+) (.*)', l.rstrip('\n'))
    if m: T.append((int(m[1]), m[2], m[3]))
T.sort(key=lambda x: x[0])
def screen(t):
    s = '-'
    for x, w, m in T:
        if x > t: break
        if m == 'NEW PLAYER': s = 'black, player loads'
        elif m.startswith('SCREEN '): s = m[7:]
    return s
marks = [(x, m) for x, w, m in T if w == 'USER' and m.startswith('== ')]; end = marks[-1][0]
first = lambda a, b, f: next((x for x, w, m in T if a <= x < b and f(w, m)), None)
tot = quick = never = 0
for i, (t, m) in enumerate(marks):
    if 'returns' not in m: continue
    n = m.split()[2]; plan = marks[i - 1][1].split()[-1]; stop = marks[i + 1][0]; ms = lambda x: '-' if x is None else f'{x - t} ms'
    rep = first(t - 900, stop, lambda w, m: w == 'APP' and 'reports: visible=true' in m); look = first(t - 900, stop, lambda w, m: w == 'APP' and 'itself: visible=true' in m)
    new = first(t, stop, lambda w, m: m == 'NEW PLAYER'); play = first(t, stop, lambda w, m: m.startswith('play()')); ref = first(t, stop, lambda w, m: 'REFUSED' in m or 'FAILED' in m)
    was = screen(t); mov = t if was.startswith('MOVING') else first(t, stop, lambda w, m: m.startswith('SCREEN MOVING'))
    tot += 1; quick += mov is not None and mov - t <= 1500; never += mov is None
    print(f'  visit {n} ({plan}): before: {was} | macOS reports the return {ms(rep)} (seen by looking {ms(look)}) | ' + ('NEW PLAYER | ' if new else '') + f'app starts it {ms(play)} | ' + (f'refused {ms(ref)} | ' if ref else '') + ('MOVES ' + ms(mov) if mov is not None else 'STANDS STILL for the whole visit') + (' (had not stopped!)' if was.startswith('MOVING') else '') + ' | 0.5 s: ' + screen(t + 500) + ' | 1 s: ' + screen(t + 1000) + ' | at the end: ' + screen(stop))
print(f'  == {tot} returns: {quick} moving within 1.5 s, {never} never')
