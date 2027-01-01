#!/usr/bin/env python3
"""merge_survey.py — 여러 담당이 낸 조사 데이터(형식: references/templates/SURVEY_SCHEMA.md)를 게임 모듈 하나로 합친다.

쓰는 법: python3 merge_survey.py game/bldgdata.js work/*/data.json [work/*/fronts.json …]
받는 것: ① 건물 객체의 배열(옛 형식) ② { "meta": {…}, "buildings": [건물 …], "fronts": [가게 …] }
  건물 조사와 가게 전면 조사를 한 파일에 넣어도, 다른 파일로 나눠도 된다. fronts 의 가게는 id 로 건물을 가리킨다. 건물 안의 shops 와 형식이 같다.
- 형식이 틀린 칸은 버리고 계속한다. 한 담당의 실수로 전체가 멈추지 않는다.
- 같은 건물이 여러 파일에 있으면 근거가 좋고 정보가 많은 쪽을 바탕으로 합친다. 같은 가게(표시 이름과 층이 같다)도 근거가 좋은 쪽을 바탕으로 빈칸을 채운다.
- 근거 등급(ev)은 다섯 가지다: photo 사진 · address 주소 · label 표기 · category 업종 · none 없음. 옛 표기는 옮겨 읽는다: seen true/false → photo/address, conf high/mid/low → photo/label/none.
- 게임에는 표시 이름과 색·형태만 넣는다. 조사 메모(src, notes, unit, wall, glass, front, night)와 로고 설명은 넣지 않는다.
- 메모로 보이는 상호("상호 미확인", "추정" …)는 간판에 찍히지 않게 업종 이름으로 바꾸고 수를 찍는다.
- 입력을 다 읽은 뒤에 쓴다. 읽은 건물이 하나도 없으면 있던 출력 파일을 건드리지 않고 실패로 끝난다. 되풀이해도 안전하다.
시험: python3 scripts/tests/test_merge_survey.py
"""
import json, os, re, sys, tempfile, time

ENUM = {'type': {'tile', 'stone', 'glass', 'metal', 'concrete', 'brick', 'paint'}, 'windows': {'band', 'grid', 'curtain', 'punched'}, 'roof': {'sign', 'ac', 'tank', 'garden'}, 'dir': {'N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'}, 'density': {'low', 'mid', 'high'},
        'cat': {'food', 'cafe', 'bar', 'retail', 'beauty', 'medical', 'academy', 'bank', 'office', 'fitness', 'etc'}, 'style': {'panel', 'channel', 'flex', 'awning', 'vertical', 'window'}}
EV = ('none', 'category', 'label', 'address', 'photo')          # 근거 등급. 뒤로 갈수록 좋다
EV_KO = {'photo': '사진', 'address': '주소', 'label': '표기', 'category': '업종', 'none': '없음'}
EV_OLD = {'high': 'photo', 'mid': 'label', 'low': 'none', **{v: k for k, v in EV_KO.items()}}   # 옛 conf 값과 한글 등급 이름
CONF_OF = {'photo': 'high', 'address': 'mid', 'label': 'mid', 'category': 'low', 'none': 'low'}  # 옛 게임 코드가 읽는 conf 칸을 위해 남긴다
CAT_KO = {'food': '식당', 'cafe': '커피', 'bar': '주점', 'retail': '상점', 'beauty': '미용실', 'medical': '의원', 'academy': '학원', 'bank': '은행', 'office': '사무실', 'fitness': '헬스', 'etc': ''}   # 상호를 모를 때 간판에 쓰는 업종 이름
MEMO = re.compile(r'미확인|확인\s*(필요|안|중)|추정|모름|불명|\?|todo', re.I)   # 표시 이름 칸에 들어온 조사 메모
HEX = re.compile(r'#[0-9a-fA-F]{6}$'); ID = re.compile(os.environ.get('ID_RE', r'[A-Za-z][\w-]{0,31}$')); TYPE = re.compile(r'[a-z][a-z0-9_-]{0,23}$'); DATE = re.compile(r'\d{4}-\d{2}(-\d{2})?$')
pick = lambda k, v: v if isinstance(v, str) and v in ENUM[k] else None
color = lambda v: v.lower() if isinstance(v, str) and HEX.match(v) else None
text = lambda v, n: re.sub(r'\s+', ' ', v).strip()[:n] if isinstance(v, str) else ''
sub = lambda b, k: b.get(k) if isinstance(b.get(k), dict) else {}
flag = lambda v: v if isinstance(v, bool) else None
isnum = lambda v: isinstance(v, (int, float)) and not isinstance(v, bool)
def num(v, lo, hi): return int(v) if isnum(v) and lo <= v <= hi else None
def evidence(o):
    """근거 등급을 읽는다. ev 가 먼저고, 없으면 옛 표기(seen, conf)를 옮긴다. 아무것도 없으면 None."""
    v = o.get('ev')
    if isinstance(v, str) and (v in EV or v in EV_OLD): return v if v in EV else EV_OLD[v]
    if isinstance(o.get('seen'), bool): return 'photo' if o['seen'] else 'address'
    c = o.get('conf'); return EV_OLD.get(c) if isinstance(c, str) else None

# 가게 한 줄 = [표시 이름, 층, 면, 면 위 위치, 업종, 간판 바탕색, 글자색, 간판 형태, 근거 등급, 면에서 차지하는 폭, 전면 유형]. 앞의 여덟 칸은 옛 형식과 같다
def shop(s, S):
    if not isinstance(s, dict): return None
    g, p, w = sub(s, 'sign'), s.get('pos'), s.get('width'); name, cat, ev, d = text(s.get('name'), 30), pick('cat', s.get('cat')), evidence(s), pick('dir', s.get('dir'))
    if name and MEMO.search(name): S['memo'] += 1; name, ev = CAT_KO.get(cat, ''), 'category'      # 메모가 간판에 찍힌 적이 있다
    if not name and cat and ev != 'none': name, ev = CAT_KO[cat], 'category'                       # 상호를 모르면 업종 이름을 쓴다
    if not name:
        if not d: return None                                                                      # 이름도 면도 없으면 놓을 곳이 없다
        ev = 'none'                                                                                # 이름 없는 칸(벽, 주차장 입구, 출입구)
    if ev is None: S['noev'] += 1; ev = 'label'
    t = s.get('type')
    return [name, num(s.get('floor'), -5, 80), d, round(min(1, max(0, float(p))), 2) if isnum(p) else None, cat, color(g.get('bg')), color(g.get('fg')), pick('style', g.get('style')),
            ev, round(float(w), 3) if isnum(w) and 0 < w <= 1 else None, t if isinstance(t, str) and TYPE.match(t) else None]
key = lambda r: (r[0], r[1]) if r[0] else ('', r[2], r[3])
def join(a, b):
    """같은 가게 두 줄을 합친다: 근거가 좋은 쪽이 바탕, 빈칸만 다른 쪽에서 채운다."""
    a, b = (a, b) if EV.index(a[8]) >= EV.index(b[8]) else (b, a); return [x if x is not None else y for x, y in zip(a, b)]
def add_shops(have, rows):
    at = {key(r): i for i, r in enumerate(have)}
    for r in rows:
        k = key(r)
        if k in at: have[at[k]] = join(have[at[k]], r)
        else: at[k] = len(have); have.append(r)
def building(b, S):
    fa, sg, en = sub(b, 'facade'), sub(b, 'signs'), sub(b, 'entrance'); shops = []; add_shops(shops, filter(None, (shop(s, S) for s in b.get('shops') or [])))
    return {'name': text(re.sub(r'\([^)]*\)', ' ', b.get('name') or ''), 24), 'levels': num(b.get('levels'), 1, 120), 'type': pick('type', fa.get('type')), 'color': color(fa.get('color')), 'accent': color(fa.get('accent')), 'win': pick('windows', fa.get('windows')), 'roof': [r for r in b.get('roof') or [] if r in ENUM['roof']],
            'ent': pick('dir', en.get('dir')), 'bands': flag(sg.get('bands')), 'vertical': flag(sg.get('vertical')), 'dens': pick('density', sg.get('density')), 'ev': evidence(b) or 'none', 'shops': shops}
EMPTY = lambda: building({}, {'memo': 0, 'noev': 0})
score = lambda r: EV.index(r['ev']) * 10 + len(r['shops']) + sum(1 for k in ('name', 'levels', 'type', 'color', 'win', 'ent', 'dens') if r[k])
def meta(m, fp):
    """조사 파일의 meta: 누가(by), 본 날짜(date), 본 곳(sources), 브라우저 조작 횟수(ops). 옛 이름 source · browserOps 도 받는다."""
    src = m.get('sources', m.get('source')); src = [src] if isinstance(src, str) else src if isinstance(src, list) else []; ops = m.get('ops', m.get('browserOps'))
    if isinstance(ops, str): k = re.match(r'\s*(\d+)', ops); ops = int(k.group(1)) if k else None
    d = m.get('date'); return {'by': text(m.get('by'), 24) or os.path.basename(os.path.dirname(os.path.abspath(fp))), 'date': d if isinstance(d, str) and DATE.match(d) else None, 'sources': [text(s, 60) for s in src if text(s, 60)][:8], 'ops': num(ops, 0, 100000)}

def main():
    for _s in (sys.stdout, sys.stderr): hasattr(_s, 'reconfigure') and _s.reconfigure(encoding='utf-8')   # 출력은 UTF-8 로 고정한다. Windows 의 기본 인코딩(cp949 등)에 없는 글자를 찍다가 UnicodeEncodeError 로 멈췄다
    if len(sys.argv) < 3: sys.exit(__doc__)
    out, used, surveys, fronts, S = {}, [], [], [], {'memo': 0, 'noev': 0}
    for fp in sys.argv[2:]:
        try:
            data = json.load(open(fp, encoding='utf-8')); m, L, F = ({}, data, []) if isinstance(data, list) else (sub(data, 'meta'), data.get('buildings') or [], data.get('fronts') or []) if isinstance(data, dict) else (None, None, None)
            assert isinstance(L, list) and isinstance(F, list) and (isinstance(data, list) or 'buildings' in data or 'fronts' in data), '건물 배열도, buildings · fronts 를 가진 객체도 아니다'
        except (OSError, ValueError, AssertionError) as e: print('건너뜀:', fp, '-', str(e)[:80]); continue
        n = 0
        for b in L:
            if not isinstance(b, dict) or not isinstance(b.get('id'), str) or not ID.match(b['id']): print('건너뜀(id):', fp, str(b)[:60]); continue
            r, o = building(b, S), out.get(b['id']); n += 1
            if o:
                a, c = (r, o) if score(r) > score(o) else (o, r); add_shops(a['shops'], c['shops'])
                for k in a:
                    if a[k] in (None, '', []) and c[k] not in (None, '', []): a[k] = c[k]
                r = a
            out[b['id']] = r
        nf = 0
        for s in F:                                             # 가게 전면: 건물을 다 읽은 뒤에 붙인다(파일 순서에 상관없게)
            if not isinstance(s, dict) or not isinstance(s.get('id'), str) or not ID.match(s['id']): print('건너뜀(전면 id):', fp, str(s)[:60]); continue
            r = shop(s, S)
            if r: fronts.append((s['id'], r)); nf += 1
        mm = meta(m, fp); surveys.append({**mm, 'buildings': n, 'fronts': nf}); used.append(f"{fp}: 건물 {n}개, 전면 {nf}개" + (f" ({mm['by']}" + (f", {mm['date']}" if mm['date'] else '') + (f", 조작 {mm['ops']}회" if mm['ops'] is not None else '') + ')'))
    for i, r in fronts: add_shops(out.setdefault(i, EMPTY())['shops'], [r])
    if not out: sys.exit(f'읽은 건물이 없다. {sys.argv[1]} 은 건드리지 않았다.')
    ids, total, ev = sorted(out), sum(len(r['shops']) for r in out.values()), {k: 0 for k in EV[::-1]}
    for r in out.values():
        r['conf'] = CONF_OF[r['ev']]; r['shops'] = [s[:4] + [s[4] or 'etc'] + s[5:7] + [s[7] or 'panel'] + s[8:] for s in r['shops']]
        for s in r['shops']: ev[s[8]] += 1
    ops = [s['ops'] for s in surveys if s['ops'] is not None]
    M = {'merged': time.strftime('%Y-%m-%d %H:%M'), 'buildings': len(ids), 'shops': total, 'ev': ev, 'ops': sum(ops) if ops else None, 'surveys': surveys}
    head = ['// bldgdata.js — 건물·가게 조사 데이터. 자동 생성(merge_survey.py), 직접 고치지 않는다. 눈으로 확인한 이름·층수·외장과 상호(글자와 색·형태만).',
            '// shops 한 줄 = [표시 이름, 층, 면, 면 위 위치(0 왼쪽 ~ 1 오른쪽), 업종, 간판 바탕색, 글자색, 형태, 근거(photo|address|label|category|none), 면에서 차지하는 폭(0~1), 전면 유형]',
            '// ev = 근거 등급: photo 사진·로드뷰로 봄 · address 주소로 상호와 층만 확인 · label 지도 표기 · category 업종만 앎 · none 본 것 없음. conf 는 옛 코드를 위한 같은 뜻의 칸이다.',
            f'export const BLDG_META = {json.dumps(M, ensure_ascii=False)};', 'export const BLDG = {']
    # 임시 파일에 쓴 뒤 바꿔치기한다. 쓰다가 멈춰도 있던 파일이 반쪽이 되지 않는다
    fd, tmp = tempfile.mkstemp(dir=os.path.dirname(os.path.abspath(sys.argv[1])), suffix='.tmp')
    with os.fdopen(fd, 'w', encoding='utf-8') as f: f.write('\n'.join(head + [f"  {json.dumps(i)}: {json.dumps(out[i], ensure_ascii=False, separators=(',', ':'))}," for i in ids] + ['};']) + '\n')
    os.replace(tmp, sys.argv[1])
    print(f'{sys.argv[1]}: 건물 {len(ids)}개, 가게 {total}개' + (f', 브라우저 조작 {sum(ops)}회' if ops else '')); print('근거: ' + ' · '.join(f'{EV_KO[k]} {v}' for k, v in ev.items())); print('\n'.join('  ' + u for u in used))
    if S['memo'] or S['noev']: print(f"메모로 보여 업종 이름으로 바꾼 상호 {S['memo']}개 · 근거 등급이 없어 표기(label)로 둔 가게 {S['noev']}개")

if __name__ == '__main__': main()
