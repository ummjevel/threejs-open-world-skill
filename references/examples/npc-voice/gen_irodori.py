#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Irodori-TTS v5 로 일본어 연기 견본을 만든다. 맥에서 로컬로 돌고 API 키가 필요 없다.

보통은 try_irodori.sh 가 이 파일을 부른다. 직접 부를 때는 Irodori-TTS 저장소 폴더에서:
    uv run --no-sync python <이 파일> --plan act_ja.json --out <출력 폴더>

핵심 흐름
  1) 목소리를 글로 묘사해 한 번 만든다(voice caption). 남의 음성 파일을 쓰지 않는다.
  2) 그 음성을 참조(ref_wav)로 고정하고, 대사마다 연기 태그만 바꿔 만든다.
     묘사만으로는 만들 때마다 다른 사람이 나온다(공식 안내서 "Two ways to choose the voice").
  3) 목소리별로 이어 붙인 듣기용 파일과 한국어 자막 대본을 남긴다.

옵션
  --only f2        그 목소리만 만든다(쉼표로 여러 개)
  --seed 7         씨앗을 바꾼다. 같은 묘사라도 다른 사람이 나온다. 그 목소리의 파일을 새로 만든다
  --force          이미 있는 파일도 다시 만든다
  --device cpu     장치를 정한다(기본: 맥은 mps, 실패하면 cpu 로 넘어간다)
  --dry            만들 목록만 보여 준다(모델을 읽지 않는다)

확인한 판: Irodori-TTS 저장소 f3c7855 (2026-12-25), 모델 Aratako/Irodori-TTS-v5-Small.
"""
from __future__ import annotations

import argparse
import gc
import json
import math
import os
import platform
import sys
import time
from pathlib import Path

# MPS 에 없는 연산은 CPU 로 넘긴다. torch 를 읽기 전에 정해야 한다.
os.environ.setdefault("PYTORCH_ENABLE_MPS_FALLBACK", "1")
os.environ.setdefault("TOKENIZERS_PARALLELISM", "false")

GAP = 0.6  # 듣기용 파일에서 대사 사이에 넣는 쉼(초)


# ------------------------------------------------------------------ 공식 저장소 찾기
def use_repo() -> str:
    """Irodori-TTS 저장소 폴더를 파이썬 경로 맨 앞에 넣는다.

    공식 저장소는 꾸러미로 설치되지 않는다(`uv sync` 는 의존성만 깐다). 그래서 저장소 밖에 있는
    이 파일에서는 `irodori_tts` 를 그냥 가져올 수 없다. 찾는 순서: 환경변수 IRODORI_REPO,
    실행한 자리(try_irodori.sh 는 저장소 안에서 부른다), 이 파일 옆의 .irodori/Irodori-TTS.
    """
    here = Path(__file__).resolve().parent
    for cand in (os.environ.get("IRODORI_REPO"), os.getcwd(), str(here / ".irodori" / "Irodori-TTS")):
        if cand and os.path.isdir(os.path.join(cand, "irodori_tts")):
            cand = os.path.abspath(cand)
            if cand not in sys.path:
                sys.path.insert(0, cand)
            return cand
    raise SystemExit(
        "Irodori-TTS 저장소를 찾지 못했습니다. try_irodori.sh 로 실행하거나, "
        "저장소 폴더를 환경변수 IRODORI_REPO 에 적어 주세요."
    )


# ------------------------------------------------------------------ 계획 읽기와 검사
def load_plan(path: Path) -> dict:
    plan = json.loads(path.read_text(encoding="utf-8"))
    bad = []
    for need in ("checkpoint", "voices", "ref", "lines"):
        if need not in plan:
            bad.append(f"'{need}' 항목이 없습니다")
    ids = [ln.get("id") for ln in plan.get("lines", [])]
    if len(ids) != len(set(ids)):
        bad.append("lines 의 id 가 겹칩니다")
    for ln in plan.get("lines", []):
        for k in ("id", "ko", "ja"):
            if not ln.get(k):
                bad.append(f"대사 {ln.get('id', '?')}: '{k}' 가 비었습니다")
        ja = ln.get("ja", "")
        if ja.count("[") != ja.count("]") or ja.count("<") != ja.count(">"):
            bad.append(f"대사 {ln.get('id', '?')}: 태그 괄호의 짝이 맞지 않습니다")
    for key, v in plan.get("voices", {}).items():
        if not v.get("caption"):
            bad.append(f"목소리 {key}: caption 이 비었습니다")
    cmp_ = plan.get("compare")
    if cmp_:
        if cmp_.get("voice") not in plan.get("voices", {}):
            bad.append("compare.voice 가 voices 에 없습니다")
        for i in cmp_.get("lines", []):
            if i not in ids:
                bad.append(f"compare.lines 의 '{i}' 가 lines 에 없습니다")
    if bad:
        raise SystemExit("계획 파일에 문제가 있습니다:\n  - " + "\n  - ".join(bad))
    return plan


def build_jobs(plan: dict, out: Path, only: list[str] | None, seed: int) -> list[dict]:
    """만들 파일을 순서대로 늘어놓는다. 목소리마다 참조가 먼저다."""
    jobs: list[dict] = []
    line_cfg = dict(plan.get("line_cfg") or {})
    cmp_ = plan.get("compare") or {}
    for vi, (key, voice) in enumerate(plan["voices"].items()):
        if only and key not in only:
            continue
        vseed = seed + 1000 * vi
        ref_path = out / f"ref_{key}.wav"
        jobs.append({
            "kind": "ref", "voice": key, "label": "참조(목소리 고정용)", "path": ref_path,
            "fields": {"text": plan["ref"]["text"], "voice_caption": voice["caption"], "seed": vseed},
        })
        for li, ln in enumerate(plan["lines"], start=1):
            jobs.append({
                "kind": "line", "voice": key, "line": ln["id"], "label": ln.get("label", ln["id"]),
                "path": out / f"{key}_{li:02d}_{ln['id']}.wav",
                "fields": {"text": ln["ja"], "ref_wav": str(ref_path), "seed": vseed + li, **line_cfg},
            })
        if cmp_.get("voice") == key:
            for li, ln in enumerate(plan["lines"], start=1):
                if ln["id"] not in cmp_.get("lines", []):
                    continue
                jobs.append({
                    "kind": "free", "voice": key, "line": ln["id"],
                    "label": ln.get("label", ln["id"]) + " (참조 없이)",
                    "path": out / f"free_{key}_{li:02d}_{ln['id']}.wav",
                    "fields": {"text": ln["ja"], "voice_caption": voice["caption"], "seed": vseed + li},
                })
    return jobs


# ------------------------------------------------------------------ 소리 파일
def to_numpy(audio):
    """모델이 준 소리(torch 텐서 (1, 표본 수))를 1차원 numpy 배열로 바꾼다."""
    import numpy as np

    if hasattr(audio, "detach"):
        audio = audio.detach().to("cpu").float().numpy()
    return np.asarray(audio, dtype="float32").reshape(-1)


def write_wav(path: Path, samples, rate: int) -> dict:
    import numpy as np
    import soundfile as sf

    path.parent.mkdir(parents=True, exist_ok=True)
    peak = float(np.max(np.abs(samples))) if samples.size else 0.0
    rms = float(np.sqrt(np.mean(samples.astype("float64") ** 2))) if samples.size else 0.0
    sf.write(str(path), np.clip(samples, -1.0, 1.0), rate, subtype="PCM_16")
    return {
        "seconds": round(samples.size / rate, 2),
        "peak_db": round(20 * math.log10(max(peak, 1e-9)), 1),
        "rms_db": round(20 * math.log10(max(rms, 1e-9)), 1),
        "clipped": bool(peak > 1.0),
    }


def montage(paths: list[Path], dest: Path) -> float:
    """파일을 순서대로 잇는다. 크기는 손대지 않는다(속삭임과 외침의 차이를 그대로 듣기 위해)."""
    import numpy as np
    import soundfile as sf

    parts, rate = [], None
    for p in paths:
        data, sr = sf.read(str(p), dtype="float32")
        if data.ndim > 1:
            data = data.mean(axis=1)
        if rate is None:
            rate = sr
        elif sr != rate:
            raise SystemExit(f"표본화 주파수가 다릅니다: {p.name} {sr} Hz, 앞 파일 {rate} Hz")
        parts += [data, np.zeros(int(GAP * sr), dtype="float32")]
    if not parts:
        return 0.0
    joined = np.concatenate(parts[:-1])
    sf.write(str(dest), joined, rate, subtype="PCM_16")
    return joined.size / rate


def ensure_audio_reader(tmp: Path) -> str:
    """참조 음성을 읽을 수 있는지 먼저 확인한다.

    torchaudio 는 FFmpeg 이 없으면 파일을 못 읽는 판이 있다. 그럴 때 soundfile 로 바꿔 끼운다.
    """
    import numpy as np
    import soundfile as sf
    from irodori_tts import audio_io

    probe = tmp / "_probe.wav"
    tmp.mkdir(parents=True, exist_ok=True)
    sf.write(str(probe), np.zeros(4800, dtype="float32"), 48000, subtype="PCM_16")
    try:
        audio_io.load_audio(probe)
        how = "torchaudio"
    except Exception:  # RuntimeError 말고 다른 오류로 실패하는 경우까지 막는다
        import torch

        def load_audio(path):
            data, sr = sf.read(str(path), dtype="float32")
            wav = torch.from_numpy(data)
            return (wav.unsqueeze(0) if wav.ndim == 1 else wav.T.contiguous()), sr

        import importlib

        for name in ("irodori_tts.audio_io", "irodori_tts.reference", "irodori_tts.codec"):
            mod = importlib.import_module(name)
            if hasattr(mod, "load_audio"):
                mod.load_audio = load_audio
        how = "soundfile"
    try:
        probe.unlink()
    except OSError:
        pass
    return how


# ------------------------------------------------------------------ 모델
def make_runtime(checkpoint: str, device: str):
    from irodori_tts.inference_runtime import InferenceRuntime, RuntimeKey

    return InferenceRuntime.from_key(RuntimeKey(checkpoint=checkpoint, model_device=device))


def synthesize(state: dict, fields: dict):
    """한 문장을 만든다. 가속 장치에서 실패하면 CPU 로 바꿔 한 번 더 한다."""
    from irodori_tts.inference_runtime import SamplingRequest

    req = SamplingRequest(**fields)
    try:
        return state["rt"].synthesize(req)
    except Exception as exc:
        # 요청 내용이 틀려서 난 오류(글이 너무 길다, 파일이 없다)는 장치를 바꿔도 같다.
        bad_request = isinstance(exc, (ValueError, TypeError, KeyError, FileNotFoundError))
        if state["device"] == "cpu" or bad_request:
            raise
        print(f"   ! {state['device']} 에서 실패했습니다({type(exc).__name__}: {str(exc)[:160]}).")
        print("     CPU 로 바꿔 이어서 만듭니다. 느려집니다.")
        state["fallback"] = f"{type(exc).__name__}: {str(exc)[:300]}"
        state["rt"] = None
        gc.collect()
        state["rt"] = make_runtime(state["ckpt"], "cpu")
        state["device"] = "cpu"
        return state["rt"].synthesize(req)


# ------------------------------------------------------------------ 본문
def main() -> int:
    ap = argparse.ArgumentParser(description="Irodori-TTS v5 일본어 연기 견본")
    ap.add_argument("--plan", required=True, type=Path)
    ap.add_argument("--out", required=True, type=Path)
    ap.add_argument("--only", default=None, help="목소리 키. 쉼표로 여러 개")
    ap.add_argument("--seed", type=int, default=None)
    ap.add_argument("--device", default=None)
    ap.add_argument("--force", action="store_true")
    ap.add_argument("--dry", action="store_true")
    args = ap.parse_args()

    plan = load_plan(args.plan)
    out: Path = args.out
    only = [s.strip() for s in args.only.split(",")] if args.only else None
    if only:
        unknown = [k for k in only if k not in plan["voices"]]
        if unknown:
            raise SystemExit(f"--only 에 없는 목소리가 있습니다: {', '.join(unknown)}")
    seed = args.seed if args.seed is not None else int(plan.get("seed", 0))
    # 씨앗을 바꾸면 목소리가 바뀐다. 그 목소리의 파일은 전부 새로 만들어야 서로 맞는다.
    force = args.force or args.seed is not None
    jobs = build_jobs(plan, out, only, seed)

    print(f"만들 파일 {len(jobs)}개 → {out}")
    if args.dry:
        for i, j in enumerate(jobs, 1):
            print(f"  {i:2d}. {j['voice']} {j['label']}: {j['path'].name}")
            print(f"      {j['fields']['text'][:70]}")
        return 0

    todo = [j for j in jobs if force or not j["path"].is_file()]
    print(f"새로 만들 것 {len(todo)}개, 이미 있는 것 {len(jobs) - len(todo)}개")

    report_path = out / "report.json"
    report = {"clips": {}}
    if report_path.is_file():
        try:
            report = json.loads(report_path.read_text(encoding="utf-8"))
            report.setdefault("clips", {})
        except ValueError:
            report = {"clips": {}}

    state: dict = {"rt": None, "device": None, "ckpt": None, "fallback": None}
    if todo:
        t0 = time.time()
        repo = use_repo()
        print(f"저장소: {repo}")
        print("모델을 준비합니다. 처음에는 약 4.8 GB 를 내려받습니다.")
        import torch
        from irodori_tts.devices import default_runtime_device
        from irodori_tts.inference_runtime import download_hf_checkpoint

        state["ckpt"] = download_hf_checkpoint(plan["checkpoint"])
        state["device"] = args.device or default_runtime_device()
        try:
            state["rt"] = make_runtime(state["ckpt"], state["device"])
        except Exception as exc:
            if state["device"] == "cpu":
                raise
            print(f"   ! {state['device']} 로 모델을 올리지 못했습니다({type(exc).__name__}). CPU 로 합니다.")
            state["fallback"] = f"load: {type(exc).__name__}: {str(exc)[:300]}"
            state["device"] = "cpu"
            state["rt"] = make_runtime(state["ckpt"], "cpu")
        reader = ensure_audio_reader(out)
        print(f"준비 끝: 장치 {state['device']}, torch {torch.__version__}, "
              f"참조 읽기 {reader}, {time.time() - t0:.0f}초")
        report.update({
            "engine": plan.get("engine"), "checkpoint": plan["checkpoint"], "seed": seed,
            "torch": torch.__version__, "python": platform.python_version(),
            "os": platform.platform(), "audio_reader": reader,
        })

    failed = []
    for n, job in enumerate(todo, 1):
        name = job["path"].name
        if job["kind"] != "ref" and not Path(job["fields"].get("ref_wav", job["path"])).exists() \
                and "ref_wav" in job["fields"]:
            print(f"[{n}/{len(todo)}] {name}: 참조 음성이 없어 건너뜁니다")
            failed.append(name)
            continue
        t1 = time.time()
        try:
            result = synthesize(state, job["fields"])
            samples = to_numpy(result.audio)
            info = write_wav(job["path"], samples, int(result.sample_rate))
        except Exception as exc:
            print(f"[{n}/{len(todo)}] {name}: 실패 — {type(exc).__name__}: {str(exc)[:200]}")
            failed.append(name)
            report["clips"][name] = {"error": f"{type(exc).__name__}: {str(exc)[:300]}"}
            continue
        took = time.time() - t1
        info.update({
            "voice": job["voice"], "kind": job["kind"], "line": job.get("line"),
            "rate": int(result.sample_rate), "took": round(took, 1),
            "seed": int(getattr(result, "used_seed", job["fields"]["seed"])),
            "device": state["device"],
            "messages": [str(m)[:200] for m in (getattr(result, "messages", None) or [])],
        })
        odd = []
        if info["seconds"] < 0.5:
            odd.append("너무 짧음")
        if info["peak_db"] < -30:
            odd.append("거의 무음")
        if info["clipped"]:
            odd.append("소리가 넘침")
        info["odd"] = odd
        report["clips"][name] = info
        mark = f"  ※ {', '.join(odd)}" if odd else ""
        print(f"[{n}/{len(todo)}] {job['voice']} {job['label']}: {info['seconds']}초 "
              f"(만드는 데 {took:.0f}초){mark}")
        for m in info["messages"]:
            print(f"      알림: {m}")

    report["device"] = state["device"] or report.get("device")
    report["fallback"] = state["fallback"] or report.get("fallback")
    report["failed"] = failed
    out.mkdir(parents=True, exist_ok=True)
    report_path.write_text(json.dumps(report, ensure_ascii=False, indent=1), encoding="utf-8")

    # 듣기용 파일: 목소리마다 참조 앞부분 대신 대사만 순서대로 잇는다.
    made = []
    for key, voice in plan["voices"].items():
        if only and key not in only:
            continue
        files = [j["path"] for j in jobs if j["voice"] == key and j["kind"] == "line" and j["path"].is_file()]
        if files:
            dest = out / f"듣기_{key}.wav"
            secs = montage(files, dest)
            made.append((dest.name, voice.get("name", key), secs))
        free = [j["path"] for j in jobs if j["voice"] == key and j["kind"] == "free" and j["path"].is_file()]
        if free:
            dest = out / f"듣기_비교_{key}_참조없이.wav"
            secs = montage(free, dest)
            made.append((dest.name, voice.get("name", key) + " · 참조 없이 만든 것", secs))

    # 한국어 자막 대본
    lines = ["Irodori-TTS v5 일본어 연기 견본 — 듣는 순서와 한국어 자막", ""]
    for i, ln in enumerate(plan["lines"], 1):
        lines.append(f"{i}. [{ln.get('label', ln['id'])}] {ln['ko']}")
        lines.append(f"   {ln['ja']}")
    lines += ["", "목소리"]
    for key, voice in plan["voices"].items():
        lines.append(f"- {key}: {voice.get('name', key)} — {voice['caption']}")
    cmp_ = plan.get("compare")
    if cmp_:
        order = [ln.get("label", ln["id"]) for ln in plan["lines"] if ln["id"] in cmp_["lines"]]
        lines += ["", f"비교 파일(참조 없이)에 든 대사: {', '.join(order)}"]
    (out / "대본.txt").write_text("\n".join(lines) + "\n", encoding="utf-8")

    print("")
    print("듣기용 파일")
    for name, label, secs in made:
        print(f"  {name}  ({label}, {secs:.0f}초)")
    print(f"자막 대본: {out / '대본.txt'}")
    if state["fallback"]:
        print(f"참고: 가속 장치에서 한 번 실패해 CPU 로 만들었습니다 — {state['fallback'][:120]}")
    if failed:
        print(f"실패 {len(failed)}개: {', '.join(failed)}")
        print("Claude 에게 '이로도리 실패했어'라고 알려 주세요. report.json 을 보고 고치겠습니다.")
        return 1
    print("다 만들었습니다. Claude 에게 '이로도리 만들었어'라고 알려 주세요.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
