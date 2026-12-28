#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""게임 대사 전체를 Irodori-TTS v5 일본어 음성으로 만든다. 맥에서 로컬로 돌고 API 키가 필요 없다.

보통은 make_voices_ja.sh 가 이 파일을 부른다.

읽는 것
  lines.json          게임의 대사 목록(build_lines.mjs 가 만든다). id, text(화면에 뜨는 한국어), voices, pack
  lines_ja.json       대사의 일본어판(연기 태그 포함). id 로 맞추고, ko 가 lines.json 의 text 와 같은지 본다
  voice_ref/irodori/  목소리 넷의 기준 음성 f1.wav f2.wav m1.wav m2.wav. 이 파일을 참조로 써서 목소리를 고정한다
쓰는 것
  <저장소>/voice_src_ja/<목소리>/<id>.wav   48 kHz
  <저장소>/voice_src_ja/manifest.json       무엇을 어떤 대본으로 만들었는지(다시 실행하면 바뀐 줄만 만든다)
그 뒤: pack_voices.py --src voice_src_ja 로 묶어 게임의 voice/ 에 넣는다.

옵션
  --only f1,m2     그 목소리만
  --pack talk      그 묶음만(life, eat, talk)
  --ids a,b        그 대사만 다시 만든다(이미 있어도)
  --reseed 1       씨앗을 바꿔 다시 뽑는다(--ids 와 함께 쓴다. 이상하게 나온 줄을 다시 만들 때)
  --limit 8        앞에서 8개만(시험 삼아)
  --force          전부 다시
  --device cpu     장치를 정한다(기본: 맥은 mps, 실패하면 cpu)
  --dry            만들 목록만 보여 준다(모델을 읽지 않는다)
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import platform
import re
import sys
import time
import zlib
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
sys.path.insert(0, str(HERE))
import gen_irodori as G  # noqa: E402  저장소 찾기, 모델 올리기, 합성, 소리 파일 쓰기를 함께 쓴다

ENGINE = "irodori-tts-v5-small"
SAVE_EVERY = 10
TAG = re.compile(r"\[[^\]]*\]|</?[a-z]+>")
MARKS = re.compile(r"[、。！？!?…‥・「」『』（）()\s〜~―]")


def spoken(text: str) -> str:
    """태그와 문장부호를 뺀, 실제로 소리가 나는 글자."""
    return MARKS.sub("", TAG.sub("", text))


def sha16(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for block in iter(lambda: f.read(1 << 20), b""):
            h.update(block)
    return h.hexdigest()[:16]


def save_json(path: Path, data) -> None:
    """쓰는 도중에 멈춰도 파일이 깨지지 않게 옆에 쓴 뒤 바꿔 끼운다."""
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, indent=0), encoding="utf-8")
    os.replace(tmp, path)


def load_plan(lines_path: Path, ja_path: Path):
    cfg = json.loads(lines_path.read_text(encoding="utf-8"))
    if not ja_path.is_file():
        raise SystemExit(f"일본어 대본이 없습니다: {ja_path}")
    ja = json.loads(ja_path.read_text(encoding="utf-8"))
    by_id = {e["id"]: e for e in ja.get("lines", [])}
    all_voices = list(cfg.get("defaultVoices") or cfg["voices"].keys())
    bad = []
    for ln in cfg["lines"]:
        e = by_id.get(ln["id"])
        if e is None:
            bad.append(f"{ln['id']}: 일본어 대본이 없습니다")
        elif e.get("ko") != ln["text"]:
            bad.append(f"{ln['id']}: 한국어 문장이 바뀌었습니다(대본 '{e.get('ko')}' ≠ 게임 '{ln['text']}')")
        elif not (e.get("ja") or "").strip():
            bad.append(f"{ln['id']}: ja 가 비었습니다")
        else:
            for v in (e.get("by") or {}):
                if v not in (ln.get("voices") or all_voices):
                    bad.append(f"{ln['id']}: by 의 '{v}' 는 이 대사를 읽는 목소리가 아닙니다")
    if bad:
        more = f"\n  … 그 밖에 {len(bad) - 12}건" if len(bad) > 12 else ""
        raise SystemExit("일본어 대본이 게임의 대사 목록과 맞지 않습니다:\n  - " + "\n  - ".join(bad[:12]) + more)
    return cfg, ja, by_id, all_voices


def build_jobs(cfg, ja, by_id, all_voices, args, src: Path, refs: Path):
    base = int(ja.get("seed", 1227))
    gen_cfg = dict(ja.get("gen") or {})
    only = [s.strip() for s in args.only.split(",")] if args.only else None
    ids = [s.strip() for s in args.ids.split(",")] if args.ids else None
    if only:
        unknown = [v for v in only if v not in all_voices]
        if unknown:
            raise SystemExit(f"--only 에 없는 목소리가 있습니다: {', '.join(unknown)}")
    if ids:
        known = {ln["id"] for ln in cfg["lines"]}
        unknown = [i for i in ids if i not in known]
        if unknown:
            raise SystemExit(f"--ids 에 없는 대사가 있습니다: {', '.join(unknown)}")
    jobs = []
    for ln in cfg["lines"]:
        if args.pack and ln.get("pack", "life") != args.pack:
            continue
        if ids and ln["id"] not in ids:
            continue
        e = by_id[ln["id"]]
        for v in (ln.get("voices") or all_voices):
            if only and v not in only:
                continue
            text = (e.get("by") or {}).get(v) or e["ja"]
            key = f"{v}/{ln['id']}"
            seed = (base + zlib.crc32(key.encode("utf-8")) + args.reseed * 7919) % (2 ** 31 - 1)
            jobs.append({
                "key": key, "voice": v, "id": ln["id"], "ko": ln["text"], "ja": text, "pack": ln.get("pack", "life"),
                "path": src / v / f"{ln['id']}.wav", "seed": seed,
                "fields": {"text": text, "ref_wav": str(refs / f"{v}.wav"), "seed": seed, **gen_cfg},
            })
    return jobs, gen_cfg


def judge(info: dict, text: str) -> list[str]:
    """듣지 않고도 알 수 있는 이상을 표시한다. 표시가 붙은 줄은 사람이 듣거나 다시 만든다."""
    n = max(1, len(spoken(text)))
    odd = []
    if info["seconds"] < max(0.35, n * 0.05):
        odd.append("너무 짧음(잘렸을 수 있음)")
    if info["seconds"] > 2.0 + n * 0.45:
        odd.append("너무 김(군말이나 긴 무음)")
    if info["rms_db"] < -32:
        odd.append("너무 작음")
    if info["peak_db"] < -30:
        odd.append("거의 무음")
    if info.get("clipped"):
        odd.append("소리가 넘침")
    return odd


def main() -> int:
    ap = argparse.ArgumentParser(description="게임 대사 전체를 Irodori-TTS v5 일본어 음성으로 만든다")
    ap.add_argument("--lines", type=Path, default=HERE / "lines.json")
    ap.add_argument("--ja", type=Path, default=HERE / "lines_ja.json")
    ap.add_argument("--refs", type=Path, default=HERE / "voice_ref" / "irodori")
    ap.add_argument("--src", type=Path, default=ROOT / "voice_src_ja")
    ap.add_argument("--only", default=None)
    ap.add_argument("--pack", default=None)
    ap.add_argument("--ids", default=None)
    ap.add_argument("--reseed", type=int, default=0)
    ap.add_argument("--limit", type=int, default=0)
    ap.add_argument("--device", default=None)
    ap.add_argument("--force", action="store_true")
    ap.add_argument("--dry", action="store_true")
    args = ap.parse_args()

    cfg, ja, by_id, all_voices = load_plan(args.lines, args.ja)
    src: Path = args.src
    jobs, gen_cfg = build_jobs(cfg, ja, by_id, all_voices, args, src, args.refs)
    if not jobs:
        raise SystemExit("조건에 맞는 대사가 없습니다.")

    man_path = src / "manifest.json"
    man: dict = {}
    if man_path.is_file():
        try:
            man = json.loads(man_path.read_text(encoding="utf-8"))
        except ValueError:
            print("manifest.json 을 읽지 못해 새로 씁니다.")
            man = {}

    redo = args.force or bool(args.ids)
    def need(j: dict) -> bool:
        old = man.get(j["key"])
        return redo or not j["path"].is_file() or not old or old.get("ja") != j["ja"]

    todo = [j for j in jobs if need(j)]
    if args.limit > 0:
        todo = todo[:args.limit]
    counts = {v: sum(1 for j in jobs if j["voice"] == v) for v in all_voices}
    print(f"대사 {len({j['id'] for j in jobs})}문장 · 녹음 {len(jobs)}개 ({' · '.join(f'{v} {n}' for v, n in counts.items() if n)}) → {src}")
    print(f"새로 만들 것 {len(todo)}개, 이미 있는 것 {len(jobs) - len([j for j in jobs if need(j)])}개")

    if args.dry:
        for i, j in enumerate(todo[:40], 1):
            print(f"  {i:3d}. {j['key']:26s} {j['ko']}")
            print(f"       {j['ja']}")
        if len(todo) > 40:
            print(f"  … 그 밖에 {len(todo) - 40}개")
        return 0
    if not todo:
        print("만들 것이 없습니다. 다음: 묶기(pack_voices.py).")
        return 0

    voices_needed = sorted({j["voice"] for j in todo})
    missing = [v for v in voices_needed if not (args.refs / f"{v}.wav").is_file()]
    if missing:
        raise SystemExit(f"기준 음성이 없습니다: {', '.join(str(args.refs / (v + '.wav')) for v in missing)}\n"
                         "try_irodori.sh 로 만든 ref_<목소리>.wav 를 그 자리에 복사해 주세요.")
    ref_ids = {v: sha16(args.refs / f"{v}.wav") for v in voices_needed}
    old_refs = man.get("_refs") or {}
    changed = [v for v in voices_needed if old_refs.get(v) and old_refs[v] != ref_ids[v]]
    if changed:
        print(f"알림: 기준 음성이 지난번과 다릅니다({', '.join(changed)}). 그 목소리의 예전 파일과 목소리가 달라질 수 있습니다.")

    t0 = time.time()
    repo = G.use_repo()
    print(f"저장소: {repo}")
    print("모델을 준비합니다.")
    import dataclasses

    import torch
    from irodori_tts.devices import default_runtime_device
    from irodori_tts.inference_runtime import SamplingRequest, download_hf_checkpoint

    known = {f.name for f in dataclasses.fields(SamplingRequest)}
    unknown = [k for k in gen_cfg if k not in known]
    if unknown:
        raise SystemExit(f"lines_ja.json 의 gen 에 모르는 이름이 있습니다: {', '.join(unknown)}")

    state: dict = {"rt": None, "device": None, "ckpt": None, "fallback": None}
    state["ckpt"] = download_hf_checkpoint(ja.get("checkpoint", "Aratako/Irodori-TTS-v5-Small"))
    state["device"] = args.device or default_runtime_device()
    try:
        state["rt"] = G.make_runtime(state["ckpt"], state["device"])
    except Exception as exc:
        if state["device"] == "cpu":
            raise
        print(f"   ! {state['device']} 로 모델을 올리지 못했습니다({type(exc).__name__}). CPU 로 합니다.")
        state["fallback"] = f"load: {type(exc).__name__}: {str(exc)[:300]}"
        state["device"] = "cpu"
        state["rt"] = G.make_runtime(state["ckpt"], "cpu")
    src.mkdir(parents=True, exist_ok=True)
    reader = G.ensure_audio_reader(src)
    print(f"준비 끝: 장치 {state['device']}, torch {torch.__version__}, 참조 읽기 {reader}, {time.time() - t0:.0f}초")

    man["_refs"] = {**old_refs, **ref_ids}
    man["_meta"] = {"engine": ENGINE, "checkpoint": ja.get("checkpoint", "Aratako/Irodori-TTS-v5-Small"),
                    "torch": torch.__version__, "python": platform.python_version(), "os": platform.platform(),
                    "gen": gen_cfg}

    failed, odd_keys, done, audio_sec = [], [], 0, 0.0
    t_run = time.time()
    try:
        for n, j in enumerate(todo, 1):
            t1 = time.time()
            try:
                result = G.synthesize(state, j["fields"])
                samples = G.to_numpy(result.audio)
                info = G.write_wav(j["path"], samples, int(result.sample_rate))
            except KeyboardInterrupt:
                raise
            except Exception as exc:
                print(f"[{n}/{len(todo)}] {j['key']}: 실패 — {type(exc).__name__}: {str(exc)[:200]}")
                failed.append(j["key"])
                continue
            took = time.time() - t1
            odd = judge(info, j["ja"])
            man[j["key"]] = {
                "t": j["ko"], "ja": j["ja"], "seed": int(getattr(result, "used_seed", j["seed"])),
                "seconds": info["seconds"], "peak_db": info["peak_db"], "rms_db": info["rms_db"],
                "rate": int(result.sample_rate), "took": round(took, 1), "device": state["device"],
                "ref": ref_ids[j["voice"]], "odd": odd,
            }
            done += 1
            audio_sec += info["seconds"]
            if odd:
                odd_keys.append(j["key"])
            left = (time.time() - t_run) / n * (len(todo) - n)
            mark = f"  ※ {', '.join(odd)}" if odd else ""
            print(f"[{n}/{len(todo)}] {j['key']}: {info['seconds']}초 (남은 시간 약 {left / 60:.0f}분){mark}")
            if n % SAVE_EVERY == 0:
                save_json(man_path, man)
    except KeyboardInterrupt:
        print("\n멈췄습니다. 여기까지 만든 것은 남아 있습니다. 같은 명령을 다시 실행하면 이어서 만듭니다.")
    finally:
        if state["fallback"]:
            man["_meta"]["fallback"] = state["fallback"]
        save_json(man_path, man)

    all_odd = sorted(k for k, v in man.items() if not k.startswith("_") and v.get("odd"))
    print("")
    print(f"만든 녹음 {done}개 · 소리 {audio_sec / 60:.1f}분 · 걸린 시간 {(time.time() - t_run) / 60:.0f}분 · 장치 {state['device']}")
    if state["fallback"]:
        print(f"참고: 가속 장치에서 한 번 실패해 CPU 로 만들었습니다 — {state['fallback'][:120]}")
    if all_odd:
        print(f"표시가 붙은 녹음 {len(all_odd)}개(잘렸거나 군말이 붙었을 수 있습니다):")
        for k in all_odd[:20]:
            print(f"  {k}: {', '.join(man[k]['odd'])} — {man[k]['seconds']}초 · {man[k]['ja']}")
        ids = ",".join(sorted({k.split("/", 1)[1] for k in all_odd}))
        print(f"다시 뽑으려면: bash tools/voice/make_voices_ja.sh --ids {ids} --reseed 1")
    if failed:
        print(f"실패 {len(failed)}개: {', '.join(failed[:12])}")
        print("Claude 에게 '일본어 음성 실패했어'라고 알려 주세요.")
        return 1
    remaining = len([j for j in jobs if need(j) and not j["path"].is_file()])
    if remaining:
        print(f"아직 만들지 않은 녹음이 {remaining}개 있습니다. 같은 명령을 다시 실행하면 이어서 만듭니다.")
        return 0
    print("다 만들었습니다. Claude 에게 '일본어 음성 다 만들었어'라고 알려 주세요.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
