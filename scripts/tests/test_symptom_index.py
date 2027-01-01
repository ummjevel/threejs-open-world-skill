#!/usr/bin/env python3
"""test_symptom_index.py — 증상 색인(references/symptom-index.md)의 모든 행이 실제로 있는 문서와 절을 가리키는지 확인한다. 브라우저도 인터넷도 필요 없다.

쓰는 법: python3 scripts/tests/test_symptom_index.py [색인 파일]        끝 코드 0 = 통과, 1 = 실패
행의 꼴: | 증상 | 먼저 볼 것 | `문서.md` N장 절 제목 |      여러 곳이면 " · " 로 잇는다. 제목 끝의 상태 표시([제작 사례] 등)는 적지 않는다
보는 것:
  번호와 제목  둘 다 맞아야 한다. 문서에 절을 끼워 넣으면 번호는 남아 있어도 다른 절이 된다
  빠진 행      참조가 없거나 꼴이 틀린 행, 칸이 빈 행, 두 번 적은 증상
  검사 자체    일부러 틀리게 쓴 행을 모두 잡는지 먼저 본다
보지 않는 것: 그 절이 정말 그 증상을 다루는지. 행을 더할 때 사람이 절을 열어 본다.
"""
import os, re, sys

HERE = os.path.dirname(os.path.abspath(__file__)); DOCS = os.path.join(HERE, '..', '..', 'references')
REF = re.compile(r'`([^`]+\.md)` (\d+)장 (.+?)(?: · (?=`)|$)'); cache = {}; fails = 0
def check(name, ok, more=''):
    global fails; fails += not ok; print('통과' if ok else '실패', name, more if not ok else ''); return ok

def sections(doc):
    """문서의 절: { 번호: 제목 }. 제목 끝의 상태 표시는 뗀다. 문서가 없으면 None."""
    if doc not in cache:
        fp = os.path.join(DOCS, doc); cache[doc] = None
        if os.path.isfile(fp):
            with open(fp, encoding='utf-8') as f: cache[doc] = {int(n): re.sub(r'\s*\[[^\]]*\]$', '', t.strip()) for n, t in re.findall(r'^## (\d+)\. (.+)$', f.read(), re.M)}
    return cache[doc]

def rows(text):
    """표의 내용 행: [(줄 번호, [칸…])]. 머리 행과 구분 행은 뺀다."""
    L = text.splitlines(); is_rule = lambda s: bool(re.match(r'^\|[\s:|-]+\|$', s))
    return [(i + 1, [c.strip() for c in s.strip().strip('|').split('|')]) for i, s in enumerate(L) if s.startswith('|') and not is_rule(s) and not (i + 1 < len(L) and is_rule(L[i + 1]))]

def problems(text):
    """색인의 잘못을 [(줄 번호, 까닭)] 으로 돌려준다."""
    out = []; seen = {}
    for no, c in rows(text):
        if len(c) != 3 or not all(c): out.append((no, f'칸 세 개가 차 있어야 한다: {c}')); continue
        if c[0] in seen: out.append((no, f'{seen[c[0]]}줄과 같은 증상이다: {c[0]}'))
        seen[c[0]] = no; refs = REF.findall(c[2])
        if not refs or REF.sub('', c[2]).strip(): out.append((no, f'참조의 꼴이 틀렸다: {c[2]}')); continue
        for doc, n, title in refs:
            S = sections(doc)
            if S is None: out.append((no, f'문서가 없다: {doc}'))
            elif int(n) not in S: out.append((no, f'절이 없다: {doc} {n}장'))
            elif S[int(n)] != title: out.append((no, f'제목이 다르다: {doc} {n}장은 "{S[int(n)]}" 인데 "{title}" 로 적었다'))
    return out

def main():
    for _s in (sys.stdout, sys.stderr): hasattr(_s, 'reconfigure') and _s.reconfigure(encoding='utf-8')   # Windows 의 기본 인코딩(cp949 등)에 없는 글자를 찍다가 멈추지 않게 한다
    # 검사 자체: 맞는 행은 통과하고 틀린 행은 모두 걸려야 한다
    t = sections('case-notes.md')[2]; good = f'`case-notes.md` 2장 {t}'; head = '| 증상 | 먼저 볼 것 | 읽을 곳 |\n|---|---|---|\n'
    check('맞는 행은 통과한다', not problems(f'{head}| 가 | 나 | {good} · {good} |'), str(problems(f'{head}| 가 | 나 | {good} · {good} |')))
    for name, row in {'없는 문서': f'| 가 | 나 | `none.md` 2장 {t} |', '없는 절': f'| 가 | 나 | `case-notes.md` 99장 {t} |', '번호와 제목이 어긋난 절': f'| 가 | 나 | `case-notes.md` 1장 {t} |', '둘째 참조만 틀린 행': f'| 가 | 나 | {good} · `none.md` 1장 가 |',
                      '참조가 없는 행': '| 가 | 나 | 물리 문서 |', '장 번호가 없는 행': '| 가 | 나 | `case-notes.md` |', '빈 칸': f'| 가 |  | {good} |', '두 번 적은 증상': f'| 가 | 나 | {good} |\n| 가 | 다 | {good} |'}.items():
        check(f'일부러 틀린 행을 잡는다: {name}', problems(head + row))
    # 색인
    fp = sys.argv[1] if len(sys.argv) > 1 else os.path.join(DOCS, 'symptom-index.md')
    if check('색인 파일이 있다', os.path.isfile(fp), fp):
        with open(fp, encoding='utf-8') as f: text = f.read()
        R = rows(text); refs = [r for _, c in R for r in REF.findall(c[-1])]; bad = problems(text)
        check('색인에 행이 있다', R); check(f'행 {len(R)}개, 참조 {len(refs)}개(문서 {len({r[0] for r in refs})}개)가 모두 실제 절을 가리킨다', not bad, ''.join(f'\n  {no}줄: {m}' for no, m in bad))
    print(f'끝: 실패 {fails}'); return 1 if fails else 0

if __name__ == '__main__': sys.exit(main())
