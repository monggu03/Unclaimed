#!/usr/bin/env python3
"""MakeHuman(CC0) 기본 메시 → 「인수인계」 인물용 저폴리 스킨 메시(vendor/makehuman/figures.glb).
사용: MH_DATA=<makehuman/data 폴더> MESHOPT=<node_modules/meshoptimizer/index.js> python3 -I build_figs.py [out.glb] [--preview]
  필요: numpy, scipy, node(meshoptimizer), --preview는 matplotlib(view.py 없으면 생략)
  MakeHuman 데이터: https://github.com/makehumancommunity/makehuman (makehuman/data, 자산은 CC0 1.0 — LICENSE.md C절)
- 체형: MakeHuman macro 타깃(asian male/female young, 키)
- 뼈대: MakeHuman default 골격(163개)을 21개로 합침, 가중치도 합침
- 자세: A자 자세를 '편히 선 자세'로 바꿔 굽기(선형 블렌드 스키닝), 뼈 쉼 자세는 회전 없음(축 정렬)
- 옷: 부위별(상의·하의·신발·머리) 평활화 + 법선 방향 부풀림. 손님은 팔·손·목을 늘림
- meshoptimizer로 간략화 → 부위별 원통 UV(아틀라스 칸) → glb
"""
import sys, json, struct, subprocess, os
import numpy as np
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import tempfile; TMP = tempfile.mkdtemp(prefix='figs')
from mhload import load_obj, apply_targets, skeleton

OUT = next((a for a in sys.argv[1:] if a.endswith('.glb')), os.path.join(HERE, '..', 'figures.glb'))
PREVIEW = '--preview' in sys.argv

V0, F0, G0 = load_obj()
SK, WT = skeleton()
MB = SK['bones']

def tris_of(groups):
    T = []
    for f, g in zip(F0, G0):
        if g in groups:
            T.append([f[0], f[1], f[2]])
            if len(f) == 4: T.append([f[0], f[2], f[3]])
    return np.array(T, dtype=np.int64)

# ── 뼈 줄이기 ──
SIDES = ['L', 'R']
RB = [('hips', None), ('spine', 'hips'), ('chest', 'spine'), ('neck', 'chest'), ('head', 'neck')]
for s in SIDES:
    RB += [(f'shoulder.{s}', 'chest'), (f'upperarm.{s}', f'shoulder.{s}'), (f'forearm.{s}', f'upperarm.{s}'), (f'hand.{s}', f'forearm.{s}'), (f'fingers.{s}', f'hand.{s}')]
for s in SIDES:
    RB += [(f'thigh.{s}', 'hips'), (f'shin.{s}', f'thigh.{s}'), (f'foot.{s}', f'shin.{s}')]
RBN = [n for n, _ in RB]
RBI = {n: i for i, n in enumerate(RBN)}
PARENT = {n: p for n, p in RB}
EXPLICIT = {'root': 'hips', 'spine05': 'hips', 'pelvis.L': 'hips', 'pelvis.R': 'hips', 'spine04': 'spine', 'spine03': 'spine',
            'spine02': 'chest', 'spine01': 'chest', 'breast.L': 'chest', 'breast.R': 'chest', 'neck01': 'neck', 'neck02': 'neck', 'neck03': 'neck', 'head': 'head'}
for s in SIDES:
    EXPLICIT.update({f'clavicle.{s}': f'shoulder.{s}', f'shoulder01.{s}': f'shoulder.{s}', f'upperarm01.{s}': f'upperarm.{s}', f'upperarm02.{s}': f'upperarm.{s}',
                     f'lowerarm01.{s}': f'forearm.{s}', f'lowerarm02.{s}': f'forearm.{s}', f'wrist.{s}': f'hand.{s}',
                     f'upperleg01.{s}': f'thigh.{s}', f'upperleg02.{s}': f'thigh.{s}', f'lowerleg01.{s}': f'shin.{s}', f'lowerleg02.{s}': f'shin.{s}', f'foot.{s}': f'foot.{s}'})
    for k in range(1, 5): EXPLICIT[f'metacarpal{k}.{s}'] = f'hand.{s}'
    for k in range(1, 4): EXPLICIT[f'finger1-{k}.{s}'] = f'hand.{s}'
    for f in range(2, 6):
        for k in range(1, 4): EXPLICIT[f'finger{f}-{k}.{s}'] = f'fingers.{s}'
def mapbone(b):
    while b not in EXPLICIT: b = MB[b]['parent']
    return EXPLICIT[b]
BMAP = {b: mapbone(b) for b in MB}
NV = len(V0)
WR = np.zeros((NV, len(RBN)))
for b, lst in WT.items():
    j = RBI[BMAP[b]]
    for vi, w in lst: WR[vi, j] += w
ws = WR.sum(1, keepdims=True); ws[ws == 0] = 1; WR /= ws

def conv(P):  # MakeHuman(dm, 앞 +z, 왼쪽 +x) → 미터, 앞 -z (y축 180° 회전)
    Q = P * 0.1; Q[:, 0] *= -1; Q[:, 2] *= -1; return Q

def jpos(P, name):
    return P[np.array(SK['joints'][name])].mean(0)

def pivots(P):  # P: 변환된 좌표(전체 정점). 뼈 머리 위치
    head = lambda b: jpos(P, MB[b]['head'])
    tail = lambda b: jpos(P, MB[b]['tail'])
    pv = {'hips': head('spine05'), 'spine': head('spine04'), 'chest': head('spine02'), 'neck': head('neck01'), 'head': head('head')}
    ex = {'head_tail': tail('head'), 'eye.L': head('eye.L'), 'eye.R': head('eye.R')}
    for s in SIDES:
        pv[f'shoulder.{s}'] = head(f'clavicle.{s}'); pv[f'upperarm.{s}'] = head(f'upperarm01.{s}'); pv[f'forearm.{s}'] = head(f'lowerarm01.{s}')
        pv[f'hand.{s}'] = head(f'wrist.{s}'); pv[f'fingers.{s}'] = np.mean([head(f'finger{f}-1.{s}') for f in range(2, 6)], 0)
        pv[f'thigh.{s}'] = head(f'upperleg01.{s}'); pv[f'shin.{s}'] = head(f'lowerleg01.{s}'); pv[f'foot.{s}'] = head(f'foot.{s}')
        ex[f'tip.{s}'] = tail(f'finger3-3.{s}'); ex[f'toe.{s}'] = head(f'toe3-1.{s}')
    return pv, ex

# ── 회전 도구 ──
def rotm(axis, ang):
    a = np.asarray(axis, float); a = a / np.linalg.norm(a); c, s = np.cos(ang), np.sin(ang); x, y, z = a
    return np.array([[c + x * x * (1 - c), x * y * (1 - c) - z * s, x * z * (1 - c) + y * s],
                     [y * x * (1 - c) + z * s, c + y * y * (1 - c), y * z * (1 - c) - x * s],
                     [z * x * (1 - c) - y * s, z * y * (1 - c) + x * s, c + z * z * (1 - c)]])
def align(a, b):
    a = a / np.linalg.norm(a); b = b / np.linalg.norm(b); v = np.cross(a, b); c = float(a @ b)
    if np.linalg.norm(v) < 1e-9: return np.eye(3)
    return rotm(v, np.arctan2(np.linalg.norm(v), c))
def fk(pv, rot):  # rot: 뼈 → 쉼 자세 축 기준 회전(부모에 이어 붙음). 반환: 뼈 → (R, t)
    M = {}
    for n in RBN:
        R = rot.get(n, np.eye(3)); p = pv[n]
        A = (R, p - R @ p)
        if PARENT[n]:
            Rp, tp = M[PARENT[n]]; A = (Rp @ A[0], Rp @ A[1] + tp)
        M[n] = A
    return M
def skin(P, W, M):
    out = np.zeros_like(P)
    for n in RBN:
        j = RBI[n]; w = W[:, j]
        if not w.any(): continue
        R, t = M[n]; out += w[:, None] * (P @ R.T + t)
    return out
def xf(M, n, p): R, t = M[n]; return R @ p + t

# ── 메시 위상 ──
def adjacency(T, n):
    import scipy.sparse as sp
    e = np.vstack([T[:, [0, 1]], T[:, [1, 2]], T[:, [2, 0]]])
    e = np.vstack([e, e[:, ::-1]])
    A = sp.coo_matrix((np.ones(len(e)), (e[:, 0], e[:, 1])), shape=(n, n)).tocsr()
    A.data[:] = 1
    return A
def vnormals(P, T):
    n = np.zeros_like(P)
    fn = np.cross(P[T[:, 1]] - P[T[:, 0]], P[T[:, 2]] - P[T[:, 0]])
    for k in range(3): np.add.at(n, T[:, k], fn)
    return n / (np.linalg.norm(n, axis=1, keepdims=True) + 1e-12)
def taubin(P, A, mask, iters, lam=0.5, mu=-0.53):
    if iters <= 0 or not mask.any(): return P
    deg = np.asarray(A.sum(1)).ravel(); deg[deg == 0] = 1
    m = mask.astype(float)[:, None] if mask.dtype == bool else mask[:, None]
    P = P.copy()
    for _ in range(iters):
        for f in (lam, mu):
            L = (A @ P) / deg[:, None] - P
            P = P + f * m * L
    return P

# ── 체형 정의 ──
def build_variant(cfg):
    name = cfg['name']
    V = apply_targets(V0, cfg['targets'])
    P = conv(V)
    groups = {'body'} | set(cfg.get('extra_groups', []))
    T = tris_of(groups)
    used = np.unique(T)
    body_used = np.unique(tris_of({'body'}))
    # 키 맞추기(발바닥~정수리)
    ymin, ymax = P[body_used, 1].min(), P[body_used, 1].max()
    k = cfg['height'] / (ymax - ymin)
    P = (P - [0, ymin, 0]) * k
    pv, ex = pivots(P)
    W = WR.copy()
    # ── 편히 선 자세로 굽기 ──
    rot = {}
    M = fk(pv, {})
    for s, sx in (('L', -1), ('R', 1)):
        # 위팔: 거의 아래로, 조금 바깥·앞으로
        d = pv[f'forearm.{s}'] - pv[f'upperarm.{s}']
        rot[f'upperarm.{s}'] = align(d, np.array([sx * cfg.get('armOut', 0.13), -1, -0.04]))
        M = fk(pv, rot)
        # 아래팔: 팔꿈치 살짝 굽힘(앞으로), 손바닥이 허벅지 쪽
        d2 = pv[f'hand.{s}'] - pv[f'forearm.{s}']
        Rp = M[f'upperarm.{s}'][0]
        tgt = np.array([sx * 0.05, -1, -0.16])
        rot[f'forearm.{s}'] = align(d2, Rp.T @ tgt)
        M = fk(pv, rot)
        # 손: 아래팔 방향을 따라 (손목 꺾임 펴기)
        d3 = ex[f'tip.{s}'] - pv[f'hand.{s}']
        Rp = M[f'forearm.{s}'][0]
        rot[f'hand.{s}'] = align(d3, Rp.T @ np.array([sx * 0.02, -1, -0.10]))
        M = fk(pv, rot)
        # 다리: 발 사이를 조금 좁힘
        d4 = pv[f'shin.{s}'] - pv[f'thigh.{s}']
        foot_x = cfg.get('footX', 0.105)
        tgt = np.array([sx * foot_x, 0, 0]) + [0, pv[f'foot.{s}'][1], pv[f'foot.{s}'][2]] - pv[f'thigh.{s}']
        rot[f'thigh.{s}'] = align(pv[f'foot.{s}'] - pv[f'thigh.{s}'], tgt)
        M = fk(pv, rot)
        # 발이 다시 평평하게(정강이 회전 보정)
        rot[f'foot.{s}'] = M[f'thigh.{s}'][0].T
    M = fk(pv, rot)
    P = skin(P, W, M)
    pv = {n: xf(M, PARENT[n], pv[n]) if PARENT[n] else xf(M, n, pv[n]) for n in RBN}
    ex = {kk: (xf(M, 'head', v) if kk.startswith('eye') or kk == 'head_tail' else xf(M, 'hand.' + kk[-1], v) if kk.startswith('tip') else xf(M, 'foot.' + kk[-1], v)) for kk, v in ex.items()}
    # ── 손님: 팔·손·목 늘이기 ──
    if cfg.get('stretch'):
        st = cfg['stretch']
        delta = {n: np.zeros(3) for n in RBN}
        newP = P.copy() * 0
        segs = {}
        for s in SIDES:
            segs[f'upperarm.{s}'] = (pv[f'upperarm.{s}'], pv[f'forearm.{s}'], st['upper'])
            segs[f'forearm.{s}'] = (pv[f'forearm.{s}'], pv[f'hand.{s}'], st['fore'])
            segs[f'hand.{s}'] = (pv[f'hand.{s}'], ex[f'tip.{s}'], st['hand'])
            segs[f'fingers.{s}'] = (pv[f'fingers.{s}'], ex[f'tip.{s}'], st['hand'])
        segs['neck'] = (pv['neck'], pv['head'], st['neck'])
        # 뼈 머리 이동량(부모 사슬을 따라 누적)
        for n in RBN:
            p = PARENT[n]
            if p is None: continue
            d = delta[p].copy()
            if p in segs:
                a, b, kk = segs[p]; ax = (b - a) / np.linalg.norm(b - a)
                d = d + ax * ((pv[n] - a) @ ax) * (kk - 1)
            delta[n] = d
        out = np.zeros_like(P)
        for n in RBN:
            w = W[:, RBI[n]]
            if not w.any(): continue
            q = P + delta[n]
            if n in segs:
                a, b, kk = segs[n]; ax = (b - a) / np.linalg.norm(b - a)
                t = np.clip((P - a) @ ax, 0, None)
                q = q + ax[None] * (t * (kk - 1))[:, None]
            out += w[:, None] * q
        P = out
        for n in RBN: pv[n] = pv[n] + delta[n]
        for s in SIDES:
            a, b, kk = segs[f'hand.{s}']; ax = (b - a) / np.linalg.norm(b - a)
            ex[f'tip.{s}'] = ex[f'tip.{s}'] + delta[f'hand.{s}'] + ax * ((b - a) @ ax) * (kk - 1)
        ex['head_tail'] = ex['head_tail'] + delta['head']
        for s in SIDES: ex[f'eye.{s}'] = ex[f'eye.{s}'] + delta['head']
    return dict(name=name, P=P, T=T, used=used, W=W, pv=pv, ex=ex, cfg=cfg)

# ── 부위 ──
PARTS = ['torso', 'arm', 'hand', 'hip', 'leg', 'foot', 'head', 'skirt', 'hair']
PI = {n: i for i, n in enumerate(PARTS)}
# 아틀라스(64×64 캔버스 픽셀): 칸 x, y, w, h. 칸 안에서 v=1이 위
ATLAS = {'torso': (0, 0, 32, 32), 'head': (32, 0, 32, 32), 'arm': (0, 32, 16, 32), 'leg': (16, 32, 16, 32),
         'hip': (32, 32, 32, 10), 'hand': (32, 42, 8, 8), 'foot': (40, 42, 8, 8), 'skirt': (48, 42, 16, 22), 'hair': (32, 50, 16, 14)}
AW, AH = 64, 64

def hair_y(az, m):  # 머리 칸: 방위각(0=정면) → 머리카락 경계 높이
    a = np.abs(np.degrees(az))
    return m['crown'] - np.interp(a, [0, 50, 78, 118, 180], m['hairDrop'])

def classify(v):
    P, W, pv, cfg = v['P'], v['W'], v['pv'], v['cfg']
    dom = W.argmax(1)
    beltY = pv['hips'][1] + cfg.get('belt', 0.085)
    collarY = pv['neck'][1] + cfg.get('collar', 0.03)
    part = np.full(len(P), -1)
    nm = np.array(RBN)[dom]
    y = P[:, 1]
    is_ = lambda *names: np.isin(nm, names)
    part[is_('head')] = PI['head']
    part[is_('neck')] = np.where(y[is_('neck')] > collarY, PI['head'], PI['torso'])
    part[is_('chest', 'shoulder.L', 'shoulder.R')] = PI['torso']
    sel = is_('spine', 'hips'); part[sel] = np.where(y[sel] > beltY, PI['torso'], PI['hip'])
    part[is_('upperarm.L', 'upperarm.R', 'forearm.L', 'forearm.R')] = PI['arm']
    part[is_('hand.L', 'hand.R', 'fingers.L', 'fingers.R')] = PI['hand']
    part[is_('thigh.L', 'thigh.R', 'shin.L', 'shin.R')] = PI['leg']
    part[is_('foot.L', 'foot.R')] = PI['foot']
    # 목 위 머리 칸 안쪽에서 아래 테두리가 깃 높이보다 낮게 내려오지 않게
    v['beltY'], v['collarY'] = beltY, collarY
    return part

def head_metrics(v, part, mask_body):
    P, pv, ex = v['P'], v['pv'], v['ex']
    H = P[(part == PI['head']) & mask_body]
    crown = H[:, 1].max()
    zc = (H[:, 2].min() + H[:, 2].max()) / 2
    hc = np.array([0.0, (crown + v['collarY']) / 2, zc])
    return dict(crown=float(crown), zc=float(zc), collar=float(v['collarY']), hairDrop=v['cfg'].get('hairDrop', [0.052, 0.06, 0.115, 0.175, 0.185]),
                front=float(H[:, 2].min()), back=float(H[:, 2].max()), halfW=float(np.abs(H[:, 0]).max()))

def process(v):
    cfg = v['cfg']; P = v['P'].copy(); T = v['T']; n = len(P)
    body_set = np.zeros(n, bool); body_set[np.unique(tris_of({'body'}))] = True
    part = classify(v)
    hm = head_metrics(v, part, body_set)
    T = v['T']
    # 머리카락 마스크(머리 칸, 기하로)
    az = np.arctan2(P[:, 0], -(P[:, 2] - hm['zc']))
    hairmask = body_set & (part == PI['head']) & (P[:, 1] > hair_y(az, hm))
    # 덧붙인 도우미(머리카락·치마)
    if 'helper-hair' in cfg.get('extra_groups', []):
        hv = np.unique(tris_of({'helper-hair'})); part[hv] = PI['hair']
    if 'helper-skirt' in cfg.get('extra_groups', []):
        sv = np.unique(tris_of({'helper-skirt'})); part[sv] = PI['skirt']
    # 머리카락 도우미: 띠 사이 틈 메우기(가까운 꼭짓점 합치기), 얼굴 앞 가닥 잘라 내기 / 치마: 종아리 중간에서 자르기
    if 'helper-hair' in cfg.get('extra_groups', []):
        from scipy.spatial import cKDTree
        hv = np.where(part == PI['hair'])[0]
        tree = cKDTree(P[hv]); rep = np.arange(n)
        for a, b in sorted(tree.query_pairs(cfg.get('hairWeld', 0.009))):
            ra, rb = rep[hv[a]], rep[hv[b]]
            rep[hv[b]] = ra if ra < rb else rb
        for _ in range(4): rep = rep[rep]
        T = rep[T]
        T = T[(T[:, 0] != T[:, 1]) & (T[:, 1] != T[:, 2]) & (T[:, 0] != T[:, 2])]
        c = P[T].mean(1); hmz = hm['zc']
        cut = (part[T] == PI['hair']).all(1) & (c[:, 2] < hmz - cfg.get('hairCutZ', 0.03)) & (np.abs(c[:, 0]) < cfg.get('hairCutX', 0.07)) & (c[:, 1] < hm['crown'] - 0.045)
        T = T[~cut]
    if 'helper-skirt' in cfg.get('extra_groups', []):
        knee = np.mean([v['pv'][f'shin.{s}'][1] for s in SIDES])
        c = P[T].mean(1)
        T = T[~((part[T] == PI['skirt']).all(1) & (c[:, 1] < knee - cfg.get('skirtBelowKnee', 0.18)))]
        sv = part == PI['skirt']
        if cfg.get('skirtNarrow'):  # 옷자락을 조금 좁게(치마보다 코트에 가깝게)
            zc = np.mean(P[part == PI['torso'], 2]); k = cfg['skirtNarrow']
            P[sv, 0] *= k; P[sv, 2] = zc + (P[sv, 2] - zc) * k
    v['T'] = T
    A = adjacency(T, n)
    # 옷: 부위별 평활화(근육·가슴·발가락 지우기) 후 부풀림
    cl = cfg['cloth']
    for pname, (it, inf) in cl.items():
        m = (part == PI[pname]) & body_set
        P = taubin(P, A, m, it)
    if cfg.get('egg'):  # 달걀귀신: 얼굴(머리카락 아닌 머리 앞쪽)을 매끈하게
        fm = body_set & (part == PI['head']) & ~hairmask & (P[:, 1] > v['collarY'] + 0.05)
        # 가장자리는 덜 움직이게(이웃 평균으로 번진 가중치)
        deg = np.asarray(A.sum(1)).ravel(); deg[deg == 0] = 1
        wm = fm.astype(float)
        for _ in range(3): wm = np.minimum(wm, (A @ wm) / deg)
        P = taubin(P, A, wm, cfg['egg'], lam=0.6, mu=0.0)
        P = taubin(P, A, fm.astype(float) * 0.5, 10)
    if cfg.get('hairSmooth'):
        P = taubin(P, A, hairmask, cfg['hairSmooth'])
    N = vnormals(P, T)
    off = np.zeros(n)
    for pname, (it, inf) in cl.items(): off[(part == PI[pname]) & body_set] = inf
    off[hairmask] = cfg.get('hairInflate', 0.008)
    if 'skirt' in cl: off[part == PI['skirt']] = cl['skirt'][1]
    if 'hair' in cl: off[part == PI['hair']] = cl['hair'][1]
    # 경계를 부드럽게(이웃 평균 두 번)
    deg = np.asarray(A.sum(1)).ravel(); deg[deg == 0] = 1
    offs = off.copy()
    for _ in range(2): offs = 0.5 * offs + 0.5 * (A @ offs) / deg
    off = np.maximum(off * 0.6, offs) if cfg.get('softEdge', True) else off
    P = P + N * off[:, None]
    # 신발: 바닥을 평평하게, 발바닥 y=0
    fm = (part == PI['foot']) & body_set
    if fm.any():
        fy = P[fm, 1].min()
        low = fm & (P[:, 1] < fy + cfg.get('sole', 0.018))
        P[low, 1] = fy
    P[:, 1] -= P[body_set, 1].min()
    v.update(P=P, part=part, hairmask=hairmask, hm=head_metrics(dict(v, P=P), part, body_set), body_set=body_set)
    return v

# ── 간략화 ──
def simplify(P, T, attrs, weights, target, error=1.0, flags=None, lock=None):
    used = np.unique(T); remap = -np.ones(len(P), int); remap[used] = np.arange(len(used))
    J = dict(pos=P[used].astype(np.float32).ravel().tolist(), idx=remap[T].ravel().tolist(), attr=attrs[used].astype(np.float32).ravel().tolist(),
             stride=attrs.shape[1], weights=weights, target=int(target) * 3, error=error, flags=flags or [])
    if lock is not None: J['lock'] = lock[used].astype(np.uint8).tolist()
    json.dump(J, open(os.path.join(TMP, 'simp_in.json'), 'w'))
    r = subprocess.run(['node', os.path.join(HERE, 'simplify.mjs'), os.path.join(TMP, 'simp_in.json'), os.path.join(TMP, 'simp_out.bin')], capture_output=True, text=True)
    print('   ', r.stdout.strip(), r.stderr.strip()[:300])
    idx = np.frombuffer(open(os.path.join(TMP, 'simp_out.bin'), 'rb').read(), dtype=np.uint32).reshape(-1, 3)
    return used[idx]

def decimate(v):
    cfg = v['cfg']; P, T, part = v['P'], v['T'], v['part']
    onehot = np.zeros((len(P), len(PARTS))); onehot[np.arange(len(P)), np.maximum(part, 0)] = 1
    hm = v['hairmask'].astype(float)[:, None]
    attrs = np.hstack([onehot, hm])
    tp = part[T]
    body_t = np.isin(tp, [PI[k] for k in PARTS if k not in ('hair', 'skirt')]).all(1)
    out = [simplify(P, T[body_t], attrs, [cfg.get('partW', 0.06)] * len(PARTS) + [0.03], cfg['tris'])]
    for extra, budget in (('hair', cfg.get('hairTris', 0)), ('skirt', cfg.get('skirtTris', 0))):
        sel = (tp == PI[extra]).all(1)
        if sel.any() and budget: out.append(simplify(P, T[sel], attrs, [0.0] * (len(PARTS) + 1), budget, flags=['LockBorder'] if extra == 'skirt' else []))
    v['Ts'] = np.vstack(out)
    return v

# ── UV ──
def cyl_uv(Q, a, b, fwd=np.array([0, 0, -1.0])):
    ax = (b - a) / np.linalg.norm(b - a)
    t = (Q - a) @ ax / np.linalg.norm(b - a)
    r = Q - a - np.outer((Q - a) @ ax, ax)
    f = fwd - ax * (fwd @ ax); f /= np.linalg.norm(f); s = np.cross(ax, f)
    ang = np.arctan2(r @ s, r @ f)
    return ang, t

def finalize(v):
    P, Ts, part, pv, ex, W = v['P'], v['Ts'], v['part'], v['pv'], v['ex'], v['W']
    hm = v['hm']
    # 삼각형 부위 = 꼭짓점 다수결
    tp = part[Ts]
    tpart = np.array([np.bincount(r, minlength=len(PARTS)).argmax() for r in tp])
    used = np.unique(Ts)
    N = vnormals(P, Ts)
    # 꼭짓점별(부위마다) UV: 각도 ang(0=앞), 높이 t(0..1, 칸 위=1)
    def uv_for(pname, idx):
        Q = P[idx]
        if pname == 'torso' or pname == 'hip':
            zc = np.mean(P[part == PI['torso'], 2])
            ang = np.arctan2(Q[:, 0], -(Q[:, 2] - zc))
            if pname == 'torso':
                top = P[(part == PI['torso']) & v['body_set'], 1].max()
                vv = (Q[:, 1] - v['beltY']) / (top - v['beltY'])
            else:
                vv = (Q[:, 1] - v['crotchY']) / (v['beltY'] - v['crotchY'])
            return ang, vv
        if pname == 'head':
            ang = np.arctan2(Q[:, 0], -(Q[:, 2] - hm['zc']))
            return ang, (Q[:, 1] - hm['collar']) / (hm['crown'] - hm['collar'])
        if pname in ('arm', 'hand', 'leg', 'foot'):
            angs, vs = np.zeros(len(idx)), np.zeros(len(idx))
            for s in SIDES:
                side = (Q[:, 0] < 0) if s == 'L' else (Q[:, 0] >= 0)
                if pname == 'arm': a, b = pv[f'upperarm.{s}'] + [0, 0.03, 0], pv[f'hand.{s}']
                elif pname == 'hand': a, b = pv[f'hand.{s}'], ex[f'tip.{s}']
                elif pname == 'leg': a, b = np.array([pv[f'thigh.{s}'][0], v['crotchY'] + 0.0, pv[f'thigh.{s}'][2]]), pv[f'foot.{s}']
                else: a, b = pv[f'foot.{s}'] + [0, 0.0, 0.06], ex[f'toe.{s}'] * [1, 0, 1]
                ang, t = cyl_uv(Q[side], a, b, np.array([0, 1.0, 0]) if pname == 'foot' else np.array([0, 0, -1.0]))
                if s == 'L': ang = -ang  # 좌우 대칭으로
                angs[side], vs[side] = ang, 1 - t
            return angs, vs
        if pname == 'skirt':
            zc = np.mean(P[part == PI['torso'], 2])
            ang = np.arctan2(Q[:, 0], -(Q[:, 2] - zc)); y0, y1 = P[part == PI['skirt'], 1].min(), P[part == PI['skirt'], 1].max()
            return ang, (Q[:, 1] - y0) / (y1 - y0)
        if pname == 'hair':
            ang = np.arctan2(Q[:, 0], -(Q[:, 2] - hm['zc'])); y0, y1 = P[part == PI['hair'], 1].min(), P[part == PI['hair'], 1].max()
            return ang, (Q[:, 1] - y0) / (y1 - y0)
    # 새 꼭짓점 목록: (원래 정점, 부위, 이음매 쪽) → 새 번호
    newv = {}; VP, VN, VUV, VW, VI = [], [], [], [], []
    faces = []
    cache = {}
    for pi_, pname in enumerate(PARTS):
        tsel = np.where(tpart == pi_)[0]
        if not len(tsel): continue
        idx = np.unique(Ts[tsel])
        ang, vv = uv_for(pname, idx)
        u = 0.5 + ang / (2 * np.pi)
        vv = np.clip(vv, 0, 1)
        lu = dict(zip(idx.tolist(), zip(u.tolist(), vv.tolist())))
        cx, cy, cw, ch = ATLAS[pname]
        for t in tsel:
            tri = Ts[t]; us = [lu[i][0] for i in tri]
            wrap = max(us) - min(us) > 0.5
            f = []
            for i in tri:
                uu, vvv = lu[i]
                side = 0
                if wrap and uu < 0.5: uu, side = 1.0, 1
                elif wrap: uu = max(uu, 0.0)
                key = (i, pi_, side)
                if key not in newv:
                    newv[key] = len(VP)
                    VP.append(P[i]); VN.append(N[i])
                    px = cx + 0.5 + uu * (cw - 1); py = cy + 0.5 + (1 - vvv) * (ch - 1)
                    VUV.append((px / AW, 1 - py / AH))
                    w = W[i]; top = np.argsort(-w)[:4]; ww = w[top]; ww = ww / ww.sum()
                    VW.append(ww); VI.append(top)
                f.append(newv[key])
            faces.append(f)
    VP, VN, VUV, VW, VI, faces = map(np.array, (VP, VN, VUV, VW, VI, faces))
    # 열린 면(머리카락·치마)은 양면: 뒤집은 면 + 뒤집은 법선 복사
    open_t = np.isin(tpart, [PI['hair'], PI['skirt']])
    fo = faces[open_t]
    if len(fo):
        ov = np.unique(fo); rm = {o: len(VP) + k for k, o in enumerate(ov)}
        VP = np.vstack([VP, VP[ov]]); VN = np.vstack([VN, -VN[ov]]); VUV = np.vstack([VUV, VUV[ov]]); VW = np.vstack([VW, VW[ov]]); VI = np.vstack([VI, VI[ov]])
        faces = np.vstack([faces, np.array([[rm[a] for a in f[::-1]] for f in fo])])
    v.update(VP=VP, VN=VN, VUV=VUV, VW=VW, VI=VI, faces=faces)
    return v

# ── glb ──
def write_glb(path, variants):
    bin_ = bytearray(); views, accs = [], []
    def add(arr, comp, typ, target=None, normalized=False, minmax=False):
        a = np.ascontiguousarray(arr)
        while len(bin_) % 4: bin_.append(0)
        off = len(bin_); bin_.extend(a.tobytes())
        bv = dict(buffer=0, byteOffset=off, byteLength=a.nbytes)
        if target: bv['target'] = target
        views.append(bv)
        ncomp = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}[typ]
        acc = dict(bufferView=len(views) - 1, componentType=comp, count=int(a.size // ncomp), type=typ)
        if normalized: acc['normalized'] = True
        if minmax: acc['min'] = a.reshape(-1, ncomp).min(0).tolist(); acc['max'] = a.reshape(-1, ncomp).max(0).tolist()
        accs.append(acc); return len(accs) - 1
    nodes, meshes, skins, scene_nodes = [], [], [], []
    for v in variants:
        VP = v['VP'].astype(np.float32); nn = np.linalg.norm(v['VN'], axis=1, keepdims=True); VN = np.where(nn > 1e-9, v['VN'] / np.maximum(nn, 1e-9), [0, 1, 0]).astype(np.float32)
        VUV = v['VUV'].astype(np.float32); VI = v['VI'].astype(np.uint8)
        q = np.round(v['VW'] * 255).astype(int); q[np.arange(len(q)), q.argmax(1)] += 255 - q.sum(1); VW = q.astype(np.uint8)
        idx = v['faces'].astype(np.uint16 if len(VP) < 65536 else np.uint32).ravel()
        a_pos = add(VP, 5126, 'VEC3', 34962, minmax=True); a_n = add(VN, 5126, 'VEC3', 34962); a_uv = add(VUV, 5126, 'VEC2', 34962)
        a_j = add(VI, 5121, 'VEC4', 34962); a_w = add(VW, 5121, 'VEC4', 34962, normalized=True)
        a_i = add(idx, 5123 if idx.dtype == np.uint16 else 5125, 'SCALAR', 34963)
        meshes.append(dict(name=v['name'], primitives=[dict(attributes=dict(POSITION=a_pos, NORMAL=a_n, TEXCOORD_0=a_uv, JOINTS_0=a_j, WEIGHTS_0=a_w), indices=a_i)]))
        # 뼈 노드(쉼 자세 회전 없음, 부모 기준 이동)
        base = len(nodes); pv = v['pv']
        for n in RBN:
            p = PARENT[n]; t = pv[n] - (pv[p] if p else 0)
            nodes.append(dict(name=f"{v['name']}:{n}", translation=[float(x) for x in t]))
        for k, n in enumerate(RBN):
            ch = [base + j for j, m in enumerate(RBN) if PARENT[m] == n]
            if ch: nodes[base + k]['children'] = ch
        ibm = np.stack([np.array([[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [-pv[n][0], -pv[n][1], -pv[n][2], 1]], np.float32) for n in RBN])
        a_ibm = add(ibm, 5126, 'MAT4')
        skins.append(dict(name=v['name'], joints=list(range(base, base + len(RBN))), skeleton=base, inverseBindMatrices=a_ibm))
        nodes.append(dict(name=v['name'], mesh=len(meshes) - 1, skin=len(skins) - 1, extras=v['meta']))
        holder = dict(name=v['name'] + ':rig', children=[base, len(nodes) - 1])
        nodes.append(holder); scene_nodes.append(len(nodes) - 1)
    gl = dict(asset=dict(version='2.0', generator='unclaimed build_figs.py (MakeHuman CC0 base mesh)', copyright='Base mesh, targets, skeleton and weights: MakeHuman (CC0 1.0). Processing: Unclaimed.'),
              scene=0, scenes=[dict(nodes=scene_nodes)], nodes=nodes, meshes=meshes, skins=skins, accessors=accs, bufferViews=views,
              buffers=[dict(byteLength=len(bin_))])
    js = json.dumps(gl, separators=(',', ':')).encode()
    while len(js) % 4: js += b' '
    while len(bin_) % 4: bin_.append(0)
    total = 12 + 8 + len(js) + 8 + len(bin_)
    with open(path, 'wb') as f:
        f.write(struct.pack('<III', 0x46546C67, 2, total)); f.write(struct.pack('<II', len(js), 0x4E4F534A)); f.write(js)
        f.write(struct.pack('<II', len(bin_), 0x004E4942)); f.write(bin_)
    return total

def meta(v):
    pv, ex, hm = v['pv'], v['ex'], v['hm']
    r = lambda a: [round(float(x), 4) for x in a]
    m = dict(height=round(float(v['VP'][:, 1].max()), 4), bones=RBN, pivots={n: r(pv[n]) for n in RBN},
             eyeL=r(ex['eye.L']), eyeR=r(ex['eye.R']), tipL=r(ex['tip.L']), tipR=r(ex['tip.R']),
             head=dict(crown=round(hm['crown'], 4), collar=round(hm['collar'], 4), zc=round(hm['zc'], 4), front=round(hm['front'], 4), back=round(hm['back'], 4), halfW=round(hm['halfW'], 4), hairDrop=hm['hairDrop']),
             beltY=round(float(v['beltY']), 4), crotchY=round(float(v['crotchY']), 4), atlas={k: list(a) for k, a in ATLAS.items()}, atlasSize=[AW, AH],
             tris=int(len(v['faces'])), verts=int(len(v['VP'])), source='MakeHuman 1.x base mesh + default skeleton/weights (CC0 1.0)')
    return m

VARIANTS = [
    dict(name='man', height=1.72, targets=[('macrodetails/asian-male-young', 1)],
         cloth={'torso': (14, 0.014), 'arm': (8, 0.011), 'hip': (10, 0.012), 'leg': (10, 0.011), 'foot': (30, 0.012), 'hand': (2, 0.0)}, tris=1700),
    dict(name='senior', height=1.70, targets=[('macrodetails/asian-male-young', 0.45), ('macrodetails/asian-male-old', 0.55)],
         cloth={'torso': (16, 0.020), 'arm': (8, 0.012), 'hip': (10, 0.013), 'leg': (10, 0.012), 'foot': (30, 0.012), 'hand': (2, 0.0)}, tris=1700, armOut=0.15),
    dict(name='woman', height=1.62, targets=[('macrodetails/asian-female-young', 1)], extra_groups=['helper-hair', 'helper-skirt'],
         cloth={'torso': (16, 0.016), 'arm': (8, 0.012), 'hip': (10, 0.012), 'leg': (6, 0.004), 'foot': (30, 0.01), 'hand': (2, 0.0), 'hair': (0, 0.012), 'skirt': (0, 0.02)},
         egg=80, tris=1500, hairTris=300, skirtTris=160, footX=0.095, skirtNarrow=0.92),
    dict(name='guest', height=1.86, targets=[('macrodetails/asian-male-young', 1), ('macrodetails/universal-male-young-minmuscle-minweight', 0.6)],
         stretch=dict(upper=1.32, fore=1.52, hand=1.6, neck=1.55), armOut=0.17,
         cloth={'torso': (10, 0.006), 'arm': (4, 0.004), 'hip': (8, 0.006), 'leg': (6, 0.005), 'foot': (20, 0.006), 'hand': (0, 0.0)}, tris=1300),
]

def build(cfg):
    v = build_variant(cfg)
    v['crotchY'] = float(np.mean([v['pv'][f'thigh.{s}'][1] for s in SIDES]) - 0.06)
    v = process(v)
    v['crotchY'] = float(np.mean([v['pv'][f'thigh.{s}'][1] for s in SIDES]) - 0.06) - (v['P'][v['body_set'], 1].min() * 0)
    v = decimate(v)
    v = finalize(v)
    v['meta'] = meta(v)
    print(cfg['name'], 'verts', len(v['VP']), 'tris', len(v['faces']), 'height', v['meta']['height'])
    return v

if __name__ == '__main__':
    only = [a for a in sys.argv[1:] if not a.startswith('-') and not a.endswith('.glb')]
    vs = [build(c) for c in VARIANTS if not only or c['name'] in only]
    try:
        from view import render  # (선택) 정사영 미리보기 도구, 저장소에는 없음
    except ImportError:
        PREVIEW = False
    if PREVIEW:
        views = []
        cols = np.array([[.35, .4, .55], [.3, .35, .5], [.85, .7, .6], [.3, .3, .3], [.25, .25, .3], [.1, .1, .1], [.85, .7, .6], [.4, .3, .2], [.1, .1, .1]])
        for v in vs:
            tc = np.array([np.bincount(r, minlength=9).argmax() for r in v['part'][v['Ts']]])
            C = cols[tc].copy()
            views += [(v['P'], v['Ts'], C, 0, v['name']), (v['P'], v['Ts'], C, 90, v['name'] + ' side')]
        render(os.path.join(TMP, 'prev-final.png'), views); print('preview', os.path.join(TMP, 'prev-final.png'))
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    n = write_glb(OUT, vs)
    print('wrote', OUT, n, 'bytes')
