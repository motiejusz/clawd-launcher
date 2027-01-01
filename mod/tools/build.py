#!/usr/bin/env python3
"""Builds the mod without Gradle or a Minecraft download.
Usage: build.py <yarn checkout on branch 1.21.11>. Class shapes come from the Yarn mappings; see Remap.java for the checks.
The normal way is `gradlew build` in this folder; both give the same mod."""
import os, re, sys, shutil, subprocess, zipfile, glob
HERE = os.path.dirname(os.path.abspath(__file__)); MOD = os.path.dirname(HERE); W = os.path.join(MOD, 'build', 'direct'); yarn = os.path.join(sys.argv[1], 'mappings')
shutil.rmtree(W, ignore_errors=True); os.makedirs(W)
cls, members, statics = {}, {}, {}  # intermediary -> named; named owner -> [(kind, inter, name, desc, static?)]
for root, _, fs in os.walk(yarn):
    for f in fs:
        if not f.endswith('.mapping'): continue
        stack = []; cur = None
        for line in open(os.path.join(root, f), encoding='utf8'):
            d = len(line) - len(line.lstrip('\t')); p = line.split()
            if not p: continue
            if p[0] == 'CLASS':
                stack = stack[:d]; oi, on = stack[-1] if stack else ('', ''); i = p[1]; n = p[2] if len(p) > 2 and not p[2].startswith('ACC:') else i
                if oi: i = oi + '$' + i; n = on + '$' + n
                stack.append((i, n)); cls[i] = n; members.setdefault(i, []); cur = None
            elif p[0] in ('METHOD', 'FIELD') and d <= len(stack):
                stack = stack[:d]; own = stack[-1][0]; named = len(p) == 4; cur = [p[0], p[1], p[2] if named else p[1], p[-1], None]; members[own].append(cur)
            elif p[0] == 'ARG' and cur: cur[4] = (int(p[1]) == 0) if cur[4] is None else cur[4]
def name_desc(d): return re.sub(r'L([^;]+);', lambda m: 'L' + cls.get(m[1], m[1]) + ';', d)
inv = {v: k for k, v in cls.items()}
with open(W + '/map.tsv', 'w') as o:
    for i, n in cls.items(): o.write(f'c\t{n}\t{i}\n')
    for i, ms in members.items():
        for k, im, nm, d, st in ms: o.write(f"{'m' if k == 'METHOD' else 'f'}\t{cls[i]}.{nm}{'' if k == 'METHOD' else ':'}{name_desc(d)}\t{im}\n")
PRIM = dict(V='void', Z='boolean', B='byte', C='char', S='short', I='int', J='long', F='float', D='double')
def types(d):
    out = []; i = 0
    while i < len(d):
        a = 0
        while d[i] == '[': a += 1; i += 1
        if d[i] == 'L': e = d.index(';', i); t = d[i + 1:e]; i = e + 1
        else: t = d[i]; i += 1
        out.append((t, a))
    return out
java = lambda t: PRIM.get(t[0], t[0].replace('/', '.').replace('$', '.')) + '[]' * t[1]
# what the mappings do not say: parents and interfaces of the classes the mod touches (1.21.11)
P = 'net/minecraft/'; C = P + 'client/'
IFACE = {P + x for x in ('text/Text', 'util/math/RotationAxis', 'world/entity/UniquelyIdentifiable', 'client/gui/Element', 'client/gui/ParentElement', 'client/gui/Drawable', 'client/input/AbstractInput', 'client/render/RenderTickCounter', 'client/render/command/OrderedRenderCommandQueue', 'util/math/random/Random')}
SUP = {C + 'gui/ParentElement': (None, [C + 'gui/Element']), C + 'gui/AbstractParentElement': (None, [C + 'gui/ParentElement']), C + 'gui/screen/Screen': (C + 'gui/AbstractParentElement', [C + 'gui/Drawable']),
       C + 'gui/screen/TitleScreen': (C + 'gui/screen/Screen', []), C + 'gui/screen/GameMenuScreen': (C + 'gui/screen/Screen', []), C + 'input/KeyInput': (None, [C + 'input/AbstractInput']), C + 'input/MouseInput': (None, [C + 'input/AbstractInput']),
       P + 'entity/Entity': (None, [P + 'world/entity/UniquelyIdentifiable']), P + 'entity/LivingEntity': (P + 'entity/Entity', []), P + 'entity/ItemEntity': (P + 'entity/Entity', []), C + 'network/ClientPlayerEntity': (P + 'entity/LivingEntity', []), C + 'world/ClientWorld': (P + 'world/World', []),
       C + 'render/entity/state/ItemStackEntityRenderState': (C + 'render/entity/state/EntityRenderState', []), C + 'render/entity/state/ItemEntityRenderState': (C + 'render/entity/state/ItemStackEntityRenderState', []), P + 'text/MutableText': (None, [P + 'text/Text'])}
STATIC0 = {C + 'MinecraftClient.getInstance'}
ABSTRACT_OK = {P + 'entity/EquipmentSlot'}
src = ''.join(open(f, encoding='utf8').read() for f in glob.glob(MOD + '/src/main/java/**/*.java', recursive=True))
want = {m.replace('.', '/') for m in re.findall(r'import (net\.minecraft\.[\w.]+);', src)}
want |= {C + x for x in ('option/KeyBinding', 'network/ClientPlayNetworkHandler', 'network/ClientPlayerEntity', 'world/ClientWorld', 'util/Window', 'Keyboard')} | {P + 'text/MutableText'}  # used through fields, so never imported
while True:
    more = {x for k in want if k in SUP for x in [SUP[k][0], *SUP[k][1]] if x} - want
    if not more: break
    want |= more
full = {w for w in want} | {P + 'text/Text'}; done = set(); S = W + '/stubs-src'
fakes = {os.path.relpath(f, HERE + '/fakes')[:-5] for f in glob.glob(HERE + '/fakes/**/*.java', recursive=True)}
bad = []
def emit(t, body):
    f = f'{S}/{t}.java'; os.makedirs(os.path.dirname(f), exist_ok=True); open(f, 'w', encoding='utf8').write(body)
queue = list(full); nested = {}; meta = {}
while queue:
    t = queue.pop()
    if t in done: continue
    done.add(t)
    if '$' in t: top = t.split('$')[0]; nested.setdefault(top, set()).add(t); queue.append(top) if top not in done else None; continue
    if t.startswith('java/') or t in fakes: continue
    if not t.startswith(P): 
        if not os.path.exists(f'{HERE}/api/{t}.java'): emit(t, f"package {os.path.dirname(t).replace('/', '.')}; public class {os.path.basename(t)} {{}}")
        continue
    if t not in inv and t not in cls: bad.append(t); continue
    iface = t in IFACE; lines = ['  default String getString() { return ""; }'] if t == P + 'text/Text' else []; seen = set()  # getString comes from Brigadier's Message and keeps its name
    if t in full:
        for k, im, nm, d, st in members.get(inv.get(t, t), []):
            d = name_desc(d)
            if re.search(r'L(?!net/minecraft/)[^;]*\$', d): continue  # nested types of other libraries: not needed here
            if nm.startswith('lambda') or nm in ('<init>',) and iface: continue
            if k == 'FIELD': ts = types(d); lines.append(f'  public {"static " if iface or nm.isupper() else ""}{java(ts[0])} {nm}{(" = 0" if len(ts[0][0]) == 1 and not ts[0][1] else " = null") if iface else ""};') if (k, nm) not in seen else None; seen.add((k, nm)); queue += [x[0] for x in ts if len(x[0]) > 1]; continue
            a, r = d[1:].split(')'); at = types(a); rt = types(r)[0]; sig = (nm, a)
            if sig in seen: continue
            seen.add(sig); queue += [x[0] for x in at + [rt] if len(x[0]) > 1]
            args = ', '.join(f'{java(x)} p{i}' for i, x in enumerate(at)); stat = st or f'{t}.{nm}' in STATIC0
            ret = '' if rt == ('V', 0) else ' return ' + ('false' if rt == ('Z', 0) else '0' if rt[1] == 0 and len(rt[0]) == 1 else 'null') + ';'
            if nm == '<init>': lines.append(f'  public {os.path.basename(t)}({args}) {{}}')
            else: lines.append(f'  public {"static " if stat else "default " if iface else ""}{java(rt)} {nm}({args}) {{{ret} }}')
        if '<init>' not in {s[0] for s in seen if isinstance(s, tuple)} or not any(s == ('<init>', '') for s in seen): 
            if not iface: lines.append(f'  public {os.path.basename(t)}() {{}}')
    meta[t] = (iface, lines)
for t, (iface, lines) in meta.items():
    inner = nested.get(t, set()); e, im = SUP.get(t, (None, [])); jn = lambda x: x.replace('/', '.')
    head = f"public {'interface' if iface else 'class'} {os.path.basename(t)}" + (f' extends {jn(e)}' if e else '') + ((' extends ' if iface else ' implements ') + ', '.join(map(jn, im)) if im else '')
    def nest(pre): return ''.join(f"  public static class {n} {{ {nest(pre + '$' + n)} }}\n" for n in sorted({x[len(pre) + 1:].split('$')[0] for x in inner if x.startswith(pre + '$')}))
    emit(t, f"package {jn(os.path.dirname(t))};\n{head} {{\n" + '\n'.join(l for l in lines if l) + '\n' + nest(t) + '}\n')
if bad: print('Classes missing from the mappings:', bad); sys.exit(1)
def run(*a): r = subprocess.run(a, capture_output=True, text=True); out = '\n'.join(l for l in (r.stdout + r.stderr).split('\n') if 'Picked up' not in l and not l.startswith('Note:')); print(out.strip()[:6000]) if out.strip() else None; (r.returncode == 0) or sys.exit(1)
J = lambda d: glob.glob(d + '/**/*.java', recursive=True)
run('javac', '-nowarn', '-Xlint:none', '-encoding', 'UTF-8', '-d', W + '/stubs', *J(S), *J(HERE + '/api'), *J(HERE + '/fakes'))
run('javac', '--release', '21', '-Xlint:all,-rawtypes,-processing', '-encoding', 'UTF-8', '-cp', W + '/stubs', '-d', W + '/classes', *J(MOD + '/src/main/java'))
asm = '--add-exports=java.base/jdk.internal.org.objectweb.asm=ALL-UNNAMED', '--add-exports=java.base/jdk.internal.org.objectweb.asm.commons=ALL-UNNAMED'
run('javac', '-nowarn', '-Xlint:none', *asm, '-d', W + '/tool', HERE + '/Remap.java')
run('java', *asm, '-cp', W + '/tool', 'Remap', W + '/map.tsv', W + '/classes', W + '/stubs', W + '/out')
# static or not must match too: a parameter numbered 0 in the mappings means the method is static
st = {f"{cls[i]}.{m[2]}{name_desc(m[3])}": m[4] for i, ms in members.items() for m in ms if m[0] == 'METHOD'}
jp = subprocess.run(['javap', '-c', '-p', '-cp', W + '/classes', *[os.path.relpath(f, W + '/classes')[:-6].replace('/', '.') for f in glob.glob(W + '/classes/**/*.class', recursive=True)]], capture_output=True, text=True).stdout
wrong = set()
for op, ref in re.findall(r'(invoke\w+).*// (?:Interface)?Method (net/minecraft/\S+)', jp):
    o, d = ref.split(':'); k = f'{o.replace(chr(34), "")}{d}'; s = st.get(k)
    if s is not None and s != (op == 'invokestatic'): wrong.add(f'{op} {k}')
    t = o.split('.')[0]
    if (op == 'invokeinterface') != (t in IFACE) and op in ('invokeinterface', 'invokevirtual'): wrong.add(f'{op} on {t}')
if wrong: print('WRONG KIND OF CALL', *sorted(wrong), sep='\n  '); sys.exit(1)
jar = os.path.join(MOD, '..', 'src', 'main', 'mod', 'clawd-client-1.21.11.jar'); os.makedirs(os.path.dirname(jar), exist_ok=True)
with zipfile.ZipFile(jar, 'w', zipfile.ZIP_DEFLATED) as z:
    def put(name, data): i = zipfile.ZipInfo(name, (2027, 1, 1, 0, 0, 0)); i.compress_type = zipfile.ZIP_DEFLATED; z.writestr(i, data)
    for f in sorted(glob.glob(W + '/out/**/*.class', recursive=True)): put(os.path.relpath(f, W + '/out'), open(f, 'rb').read())
    for f in ('fabric.mod.json', 'clawd.mixins.json'): put(f, open(f'{MOD}/src/main/resources/{f}', 'rb').read())
print('Built', os.path.normpath(jar), os.path.getsize(jar), 'bytes')
