# MakeHuman 데이터 읽기 (CC0 자산). 데이터 폴더는 환경 변수 MH_DATA (makehuman/data를 받아 둔 곳: 3dobjs/base.obj, rigs/default.mhskel,
# rigs/default_weights.mhw, targets/macrodetails/...)
import numpy as np, json, os
D = os.environ.get('MH_DATA', os.path.join(os.path.dirname(os.path.abspath(__file__)), 'mhdata'))
def load_obj(path=D + '/3dobjs/base.obj'):
    V, VT, F, G = [], [], [], []
    g = None
    for l in open(path):
        if l.startswith('v '): V.append([float(t) for t in l.split()[1:4]])
        elif l.startswith('vt '): VT.append([float(t) for t in l.split()[1:3]])
        elif l.startswith('g '): g = l.split()[1]
        elif l.startswith('f '):
            idx = [int(t.split('/')[0]) - 1 for t in l.split()[1:]]
            F.append(idx); G.append(g)
    return np.array(V), F, G
def load_target(name):
    p = D + '/targets/' + name + '.target'
    idx, d = [], []
    for l in open(p):
        if l.startswith('#') or not l.strip(): continue
        t = l.split(); idx.append(int(t[0])); d.append([float(t[1]), float(t[2]), float(t[3])])
    return np.array(idx, dtype=int), np.array(d)
def apply_targets(V, tw):
    V = V.copy()
    for name, w in tw:
        if w == 0: continue
        i, d = load_target(name); V[i] += d * w
    return V
def skeleton():
    s = json.load(open(D + '/rigs/default.mhskel'))
    w = json.load(open(D + '/rigs/default_weights.mhw'))['weights']
    return s, w
def joints(V, s):
    return {k: V[np.array(v)].mean(0) for k, v in s['joints'].items()}
