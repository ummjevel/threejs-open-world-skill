#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""lines_ja.json(대사의 일본어판, Irodori-TTS v5 대본)을 lines.json 과 견주어 검사한다. 표준 라이브러리만 쓴다.

쓰는 법
    python3 chk_ja.py              이 파일 옆의 lines.json 과 lines_ja.json 을 검사한다
    python3 chk_ja.py --stats      검사 뒤에 태그와 한자 통계를 보여 준다
    python3 chk_ja.py --strict     경고도 문제로 친다
    python3 chk_ja.py --src 다른_lines.json --ja 다른_lines_ja.json

문제를 한 줄에 하나씩 적는다. 오류가 하나라도 있으면 종료 코드 1, 없으면 0.

오류
  · lines 가 lines.json 과 같은 개수, 같은 순서, 같은 id 이고 ko 가 lines.json 의 text 와 글자 그대로 같다
  · '[' 와 ']', '<' 와 '>' 의 짝이 맞다
  · 범위 태그 이름은 whisper emphasis soft fast slow stress forceful 뿐이고, 여닫이와 겹침 순서가 맞다
  · 태그 밖에 한글, 영문자, 숫자가 없다
  · '[' ']' 안은 영어 소문자, 쉼표, 빈칸, 하이픈뿐이다
  · 태그를 뺀 일본어가 비어 있지 않고 40자 이하다(문장부호도 센다)
  · 대본이 연기 태그 '[…]' 나 범위 태그 '<…>' 로 시작한다
  · by 의 키가 그 줄을 읽는 목소리다(lines.json 의 voices, 없으면 defaultVoices)
경고(종료 코드에 넣지 않는다. --strict 면 넣는다)
  · 같은 줄에서 ja 와 by 값이 똑같다
  · 태그 밖에 가나, 한자, '、。！？…' 가 아닌 글자(빈칸, 기호)가 있다
  · 태그 안의 쉼표와 빈칸 모양이 어색하다, 범위 태그 안에 읽을 말이 없다
  · 연기 태그가 없다(소리 태그뿐이다), 첫 연기 태그가 2~4낱말이 아니다  ← 낱말로 가늠한 것이라 틀릴 수 있다
  · 모르는 항목 이름, 쓰이지 않는 ja
"""
from __future__ import annotations

import argparse
import json
import re
import sys
import unicodedata
from collections import Counter
from pathlib import Path

HERE = Path(__file__).resolve().parent
SCOPED = ("whisper", "emphasis", "soft", "fast", "slow", "stress", "forceful")
MAX_SPOKEN = 40                      # 태그를 뺀 일본어의 글자 수 한도
PUNCT = set("、。！？…!?")            # 태그 밖에 써도 되는 문장부호
LINE_KEYS = {"id", "ko", "ja", "by", "note", "_"}
TAG_CHARS = re.compile(r"[a-z ,\-]+")
TAG_SHAPE = re.compile(r"[a-z]+(?:[ -][a-z]+)*(?:, [a-z]+(?:[ -][a-z]+)*)*")
# 소리 태그를 가려내는 낱말(태그의 마지막 낱말로 본다). 통계와 경고에만 쓴다.
EVENT_LAST = {
    "gasp", "gasps", "sigh", "exhale", "exhalation", "inhale", "inhalation", "breath", "breaths", "intake",
    "chuckle", "giggle", "laugh", "laughing", "laughter", "panting", "pause", "hesitation", "grunt", "groan",
    "hum", "sob", "sniffle", "yawn", "cough", "coughing", "gulp", "click", "smack", "scoff", "shriek", "yelp",
    "squeak", "whimper", "moan", "cry", "clear", "sound", "sounds", "release",
}


# ------------------------------------------------------------------ 글자 종류
def is_hangul(ch: str) -> bool:
    o = ord(ch)
    return 0x1100 <= o <= 0x11FF or 0x3130 <= o <= 0x318F or 0xA960 <= o <= 0xA97F or 0xAC00 <= o <= 0xD7FF


def is_latin(ch: str) -> bool:
    if ch.isascii():
        return ch.isalpha()
    return unicodedata.category(ch).startswith("L") and "LATIN" in unicodedata.name(ch, "")


def is_digit(ch: str) -> bool:
    return unicodedata.category(ch) in ("Nd", "Nl", "No")


def is_kanji(ch: str) -> bool:
    o = ord(ch)
    return 0x4E00 <= o <= 0x9FFF or 0x3400 <= o <= 0x4DBF or 0xF900 <= o <= 0xFAFF or ch == "々"


def is_kana(ch: str) -> bool:
    o = ord(ch)
    return 0x3041 <= o <= 0x3096 or 0x309D <= o <= 0x309E or 0x30A1 <= o <= 0x30FA or 0x30FC <= o <= 0x30FE


def show(chars) -> str:
    """문제 글자를 보이게 적는다(빈칸은 이름으로)."""
    out = []
    for ch in dict.fromkeys(chars):
        out.append("빈칸" if ch == " " else "전각 빈칸" if ch == "\u3000" else repr(ch) if ch.isspace() else ch)
    return " ".join(out)


# ------------------------------------------------------------------ 대본 한 개 읽기
def parse(script: str):
    """대본을 조각으로 나눈다. 돌려주는 것: (조각 목록, 오류 목록, 경고 목록).

    조각은 ('free', 설명) · ('open', 이름) · ('close', 이름) · ('text', 글자들).
    """
    toks: list[tuple[str, str]] = []
    errs: list[str] = []
    warns: list[str] = []
    buf: list[str] = []
    stack: list[tuple[str, int]] = []          # (범위 태그 이름, 열 때까지 읽은 글자 수)
    spoken = 0
    i, n = 0, len(script)

    def flush() -> None:
        if buf:
            toks.append(("text", "".join(buf)))
            buf.clear()

    while i < n:
        c = script[i]
        if c == "[":
            j = i + 1
            while j < n and script[j] not in "[]":
                j += 1
            if j >= n or script[j] == "[":
                errs.append(f"'[' 가 ']' 로 닫히지 않았다: {script[i:j][:24]}")
                i = j
                continue
            inner = script[i + 1:j]
            flush()
            if not inner.strip():
                errs.append("빈 태그 '[]' 가 있다")
            elif not TAG_CHARS.fullmatch(inner):
                bad = [ch for ch in inner if not TAG_CHARS.fullmatch(ch)]
                errs.append(f"태그 안에 영어 소문자·쉼표·빈칸·하이픈이 아닌 글자가 있다: [{inner}] → {show(bad)}")
            elif not TAG_SHAPE.fullmatch(inner):
                warns.append(f"태그 모양이 어색하다(낱말 사이 빈칸 하나, 쉼표 뒤 빈칸 하나): [{inner}]")
            toks.append(("free", inner))
            i = j + 1
        elif c == "]":
            errs.append("짝이 없는 ']' 가 있다")
            i += 1
        elif c == "<":
            j = i + 1
            while j < n and script[j] not in "<>":
                j += 1
            if j >= n or script[j] == "<":
                errs.append(f"'<' 가 '>' 로 닫히지 않았다: {script[i:j][:24]}")
                i = j
                continue
            inner = script[i + 1:j]
            flush()
            closing = inner.startswith("/")
            name = inner[1:] if closing else inner
            if name not in SCOPED:
                errs.append(f"범위 태그 이름이 아니다: <{inner}> (쓸 수 있는 것: {' '.join(SCOPED)})")
            elif not closing:
                stack.append((name, spoken))
                toks.append(("open", name))
            else:
                names = [s[0] for s in stack]
                if not stack:
                    errs.append(f"여는 태그 없이 </{name}> 로 닫았다")
                elif names[-1] != name:
                    if name in names:
                        errs.append(f"겹침 순서가 틀렸다: <{names[-1]}> 를 닫기 전에 </{name}> 가 나왔다")
                        while stack and stack[-1][0] != name:
                            stack.pop()
                        stack.pop()
                    else:
                        errs.append(f"여는 태그 없이 </{name}> 로 닫았다")
                else:
                    if stack[-1][1] == spoken:
                        warns.append(f"<{name}> 안에 읽을 말이 없다")
                    stack.pop()
                toks.append(("close", name))
            i = j + 1
        elif c == ">":
            errs.append("짝이 없는 '>' 가 있다")
            i += 1
        else:
            buf.append(c)
            spoken += 1
            i += 1
    flush()
    if stack:
        errs.append("닫지 않은 범위 태그: " + " ".join(f"<{s[0]}>" for s in stack))
    return toks, errs, warns


def is_event(desc: str) -> bool:
    """소리 태그인지 가늠한다: 쉼표 없는 설명이고 마지막 낱말이 소리 이름이다."""
    if "," in desc:
        return False
    words = desc.replace("-", " ").split()
    return bool(words) and words[-1] in EVENT_LAST


def word_count(desc: str) -> int:
    return len(desc.replace(",", " ").split())


def spoken_of(toks) -> str:
    return "".join(v for k, v in toks if k == "text")


def check_script(script) -> tuple[list[str], list[str], list]:
    """대본 하나의 오류와 경고를 돌려준다."""
    if not isinstance(script, str) or not script.strip():
        return ["대본이 비었다"], [], []
    toks, errs, warns = parse(script)
    spoken = spoken_of(toks)

    if not toks or toks[0][0] not in ("free", "open"):
        errs.append("대본이 연기 태그 '[…]' 나 범위 태그 '<…>' 로 시작하지 않는다")

    hangul = [ch for ch in spoken if is_hangul(ch)]
    latin = [ch for ch in spoken if is_latin(ch)]
    digit = [ch for ch in spoken if is_digit(ch)]
    if hangul:
        errs.append(f"태그 밖에 한글이 있다: {show(hangul)}")
    if latin:
        errs.append(f"태그 밖에 영문자가 있다: {show(latin)}")
    if digit:
        errs.append(f"태그 밖에 숫자가 있다: {show(digit)}")
    other = [ch for ch in spoken
             if not (is_kana(ch) or is_kanji(ch) or ch in PUNCT or is_hangul(ch) or is_latin(ch) or is_digit(ch))]
    if other:
        warns.append(f"태그 밖에 가나·한자·문장부호(、。！？…)가 아닌 글자가 있다: {show(other)}")

    if not any(is_kana(ch) or is_kanji(ch) for ch in spoken):
        errs.append("태그를 뺀 일본어가 비어 있다")
    elif len(spoken) > MAX_SPOKEN:
        errs.append(f"태그를 뺀 일본어가 {len(spoken)}자다({MAX_SPOKEN}자 이하여야 한다)")

    delivery = [v for k, v in toks if k == "free" and not is_event(v)]
    if any(k == "free" for k, _ in toks) and not delivery:
        warns.append("연기 태그가 없다(소리 태그뿐이다)")
    elif delivery and not 2 <= word_count(delivery[0]) <= 4:
        warns.append(f"첫 연기 태그가 2~4낱말이 아니다: [{delivery[0]}]")
    return errs, warns, toks


# ------------------------------------------------------------------ 파일 전체
def load(path: Path, out: list):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError:
        out.append(("오류", "-", "파일", f"파일이 없다: {path}"))
    except (OSError, ValueError) as e:
        out.append(("오류", "-", "파일", f"읽지 못했다: {path} ({e})"))
    return None


def check(src_path: Path, ja_path: Path):
    """돌려주는 것: (문제 목록, 통계용 자료). 문제는 (종류, id, 자리, 내용)."""
    out: list[tuple[str, str, str, str]] = []
    stats = {"lines": 0, "scripts": [], "by_lines": 0, "by_items": 0}
    src, ja = load(src_path, out), load(ja_path, out)
    if src is None or ja is None:
        return out, stats

    src_lines = src.get("lines") if isinstance(src, dict) else None
    if not isinstance(src_lines, list):
        out.append(("오류", "-", "lines.json", "lines 목록이 없다"))
        return out, stats
    default_voices = list(src.get("defaultVoices") or src.get("voices") or [])
    ja_lines = ja.get("lines") if isinstance(ja, dict) else None
    if not isinstance(ja_lines, list):
        out.append(("오류", "-", "lines_ja.json", "lines 목록이 없다"))
        return out, stats
    stats["lines"] = len(ja_lines)

    src_by_id = {ln.get("id"): ln for ln in src_lines if isinstance(ln, dict)}
    src_ids = [ln.get("id") for ln in src_lines if isinstance(ln, dict)]
    ja_ids = []
    for n, ln in enumerate(ja_lines, start=1):
        if not isinstance(ln, dict) or not isinstance(ln.get("id"), str) or not ln.get("id"):
            out.append(("오류", "-", f"{n}번째", "id 가 있는 항목이 아니다"))
            ja_ids.append(None)
        else:
            ja_ids.append(ln["id"])

    # 개수, 빠진 것, 남는 것, 겹친 것, 순서
    if len(ja_lines) != len(src_lines):
        out.append(("오류", "-", "lines", f"줄 수가 다르다: lines.json {len(src_lines)}개, lines_ja.json {len(ja_lines)}개"))
    seen = Counter(i for i in ja_ids if i)
    for i, c in seen.items():
        if c > 1:
            out.append(("오류", i, "id", f"id 가 {c}번 나온다"))
    ja_set = set(seen)
    for i in src_ids:
        if i not in ja_set:
            out.append(("오류", str(i), "id", "lines_ja.json 에 이 줄이 없다"))
    for i in seen:
        if i not in src_by_id:
            out.append(("오류", i, "id", "lines.json 에 없는 id 다"))
    want = [i for i in src_ids if i in ja_set]
    have = list(dict.fromkeys(i for i in ja_ids if i in src_by_id))
    for pos, (a, b) in enumerate(zip(want, have), start=1):
        if a != b:
            out.append(("오류", b, "순서", f"순서가 lines.json 과 다르다: 여기(겹치는 줄 가운데 {pos}번째)에는 {a} 가 와야 한다"))
            break

    # 줄마다
    for ln, lid in zip(ja_lines, ja_ids):
        if lid is None:
            continue
        s = src_by_id.get(lid)
        voices = list((s or {}).get("voices") or default_voices)
        for k in ln:
            if k not in LINE_KEYS:
                out.append(("경고", lid, k, "모르는 항목 이름이다(id ko ja by 만 쓴다)"))
        if s is not None:
            if "ko" not in ln:
                out.append(("오류", lid, "ko", "ko 가 없다"))
            elif ln["ko"] != s.get("text"):
                out.append(("오류", lid, "ko", f"lines.json 의 text 와 다르다: {ln['ko']!r} ≠ {s.get('text')!r} → 이 줄을 다시 쓴다"))

        errs, warns, toks = check_script(ln.get("ja"))
        out += [("오류", lid, "ja", m) for m in errs] + [("경고", lid, "ja", m) for m in warns]
        stats["scripts"].append((lid, "ja", toks))

        by = ln.get("by")
        if by is None:
            continue
        if not isinstance(by, dict):
            out.append(("오류", lid, "by", "by 는 {목소리: 대본} 꼴이어야 한다"))
            continue
        if not by:
            out.append(("경고", lid, "by", "by 가 비었다(지워도 된다)"))
            continue
        stats["by_lines"] += 1
        for v, script in by.items():
            where = f"by.{v}"
            stats["by_items"] += 1
            if v not in voices:
                out.append(("오류", lid, where, f"'{v}' 는 이 줄을 읽는 목소리가 아니다(읽는 목소리: {' '.join(voices)})"))
            errs, warns, toks = check_script(script)
            out += [("오류", lid, where, m) for m in errs] + [("경고", lid, where, m) for m in warns]
            stats["scripts"].append((lid, where, toks))
            if isinstance(script, str) and script == ln.get("ja"):
                out.append(("경고", lid, where, "ja 와 똑같다(by 에서 지워도 된다)"))
        if voices and all(v in by for v in voices):
            out.append(("경고", lid, "by", "읽는 목소리 모두에 by 가 있어 ja 는 쓰이지 않는다"))
    return out, stats


def print_stats(stats) -> None:
    scripts = stats["scripts"]
    first, descs, events, scoped, kanji = Counter(), Counter(), Counter(), Counter(), Counter()
    ev_lines, sc_lines, longest = set(), set(), []
    for lid, where, toks in scripts:
        delivery = [v for k, v in toks if k == "free" and not is_event(v)]
        if delivery:
            first[delivery[0]] += 1
        for d in delivery:
            descs.update(x.strip() for x in d.split(","))
        ev = [v for k, v in toks if k == "free" and is_event(v)]
        events.update(ev)
        if ev:
            ev_lines.add(lid)
        op = [v for k, v in toks if k == "open"]
        scoped.update(op)
        if op:
            sc_lines.add(lid)
        text = spoken_of(toks)
        kanji.update(ch for ch in text if is_kanji(ch))
        longest.append((len(text), lid, where))
    longest.sort(reverse=True)
    print()
    print(f"[통계] 줄 {stats['lines']}개 · 대본 {len(scripts)}개(ja {stats['lines']} + by {stats['by_items']}) · by 를 쓴 줄 {stats['by_lines']}개")
    print(f"  첫 연기 태그 {len(first)}가지. 많이 쓴 것: " + " · ".join(f"[{t}] {c}" for t, c in first.most_common(10)))
    print(f"  연기 태그의 낱말(쉼표로 나눈 설명) {len(descs)}가지: " + " · ".join(f"{t} {c}" for t, c in descs.most_common()))
    print(f"  소리 태그를 쓴 줄 {len(ev_lines)}개: " + (" · ".join(f"[{t}] {c}" for t, c in events.most_common()) or "없음"))
    print(f"  범위 태그를 쓴 줄 {len(sc_lines)}개: " + (" · ".join(f"<{t}> {c}" for t, c in scoped.most_common()) or "없음"))
    print(f"  소리 태그나 범위 태그를 쓴 줄 {len(ev_lines | sc_lines)}개")
    print(f"  한자 {len(kanji)}자: " + " ".join(f"{k}{c}" for k, c in kanji.most_common()))
    print("  긴 대본(태그를 뺀 글자 수): " + " · ".join(f"{n}자 {lid}({w})" for n, lid, w in longest[:5]))


def main() -> int:
    ap = argparse.ArgumentParser(description="lines_ja.json 검사기")
    ap.add_argument("--src", type=Path, default=HERE / "lines.json", help="한국어 대사 목록(기본: 이 파일 옆의 lines.json)")
    ap.add_argument("--ja", type=Path, default=HERE / "lines_ja.json", help="일본어판(기본: 이 파일 옆의 lines_ja.json)")
    ap.add_argument("--strict", action="store_true", help="경고도 문제로 친다")
    ap.add_argument("--stats", action="store_true", help="태그와 한자 통계를 보여 준다")
    a = ap.parse_args()

    out, stats = check(a.src, a.ja)
    for kind, lid, where, msg in out:
        print(f"{kind}  {lid}  {where}: {msg}")
    n_err = sum(1 for o in out if o[0] == "오류")
    n_warn = len(out) - n_err
    print(f"검사 끝: 줄 {stats['lines']}개 · 대본 {len(stats['scripts'])}개 · 오류 {n_err}개 · 경고 {n_warn}개")
    if a.stats:
        print_stats(stats)
    return 1 if n_err or (a.strict and n_warn) else 0


if __name__ == "__main__":
    sys.exit(main())
