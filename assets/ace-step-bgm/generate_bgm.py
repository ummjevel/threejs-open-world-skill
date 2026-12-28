#!/usr/bin/env python3
"""게임 배경음 생성기.

tracks.json 을 읽어 ACE-Step 1.5(MLX)로 연주곡을 차례로 만들고 out/<곡 id>/ 에 저장한다.
보통은 run_mac.command 가 이 파일을 실행한다. 직접 쓸 때의 선택 사항:

  --only street_a,office_b   고른 곡만
  --force                    이미 만든 곡도 다시(이전 파일은 이름을 바꿔 남긴다)
  --lm auto|none|0.6B|1.7B   곡 구성을 짜는 언어 모델 크기. auto 는 메모리에 맞춰 고른다
"""
from __future__ import annotations

import argparse
import gc
import json
import os
import re
import shutil
import subprocess
import sys
import threading
import time
import traceback
import wave
from datetime import datetime
from pathlib import Path

HERE = Path(__file__).resolve().parent
REPO = Path(os.environ.get("ACESTEP_PROJECT_ROOT") or HERE / "ACE-Step-1.5").resolve()
OUT = HERE / "out"
LOG = OUT / "log.txt"

# 저장소의 맥용 실행 스크립트(start_gradio_ui_macos.sh)와 같은 설정.
# acestep 을 불러오기 전에 정해 두어야 한다.
os.environ.setdefault("ACESTEP_LM_BACKEND", "mlx")
os.environ.setdefault("TOKENIZERS_PARALLELISM", "false")
os.environ.setdefault("ACESTEP_PROJECT_ROOT", str(REPO))
os.environ.setdefault("ACESTEP_SAVE_MEMORY", "1")  # 중간 텐서를 결과에 담지 않아 메모리를 아낀다
os.environ.setdefault("HF_HUB_DISABLE_IMPLICIT_TOKEN", "1")  # 저장된 토큰을 쓰지 않고 익명으로 받는다
if str(REPO) not in sys.path:
    sys.path.append(str(REPO))  # uv sync 가 이미 연결해 두지만, 빠졌을 때를 대비한다

DIT_MODEL = "acestep-v15-turbo"
DOWNLOAD_SOURCE = "huggingface"
AUDIO_FORMAT = "flac"  # soundfile 로 저장되는 무손실 형식이라 ffmpeg 가 없어도 된다
SUFFIXES = (".flac", ".wav")


def say(text: str = "") -> None:
    print(text, flush=True)


def stop(text: str) -> None:
    """tracks.json 이나 선택 사항을 사용자가 고쳐야 할 때 멈춘다(run_mac.command 가 4 로 구분한다)."""
    say(f"✗ {text}")
    sys.exit(4)


def log_traceback() -> None:
    """자세한 오류 내용은 화면을 어지럽히지 않게 log.txt 에만 남긴다."""
    with LOG.open("a", encoding="utf-8") as f:
        f.write(traceback.format_exc() + "\n")


def first_line(text) -> str:
    return (str(text).strip().splitlines() or ["이유를 알 수 없음"])[0]


def fmt_time(seconds: float) -> str:
    minutes, sec = divmod(int(round(seconds)), 60)
    return f"{minutes}분 {sec:02d}초" if minutes else f"{sec}초"


# ---------------------------------------------------------------- 곡 목록

def load_tracks(path: Path) -> list[dict]:
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        stop(f"tracks.json 을 읽지 못했습니다: {exc.lineno}번째 줄, {exc.colno}번째 글자 근처의 "
             f"따옴표나 쉼표를 확인해 주세요. ({exc.msg})")
    defaults = data.get("defaults", {})
    tracks = [{**defaults, **t} for t in data.get("tracks", [])]
    if not tracks:
        stop("tracks.json 에 곡이 없습니다.")
    ids = [str(t.get("id", "")) for t in tracks]
    if len(set(ids)) != len(ids):
        stop("tracks.json 에 같은 id 가 두 번 나옵니다.")
    return tracks


def check_track(t: dict) -> None:
    """모델에 넘기기 전에 값의 범위를 본다(범위는 저장소의 acestep/constants.py 와 같다)."""
    if not re.fullmatch(r"[A-Za-z0-9_-]+", str(t.get("id", ""))):
        raise ValueError("id 는 영문, 숫자, _, - 만 쓸 수 있습니다")
    caption = str(t.get("caption", "")).strip()
    if not caption or len(caption) > 512:
        raise ValueError(f"caption 은 1~512자여야 합니다(지금 {len(caption)}자)")
    if not 30 <= int(t["bpm"]) <= 300:
        raise ValueError("bpm 은 30~300 이어야 합니다")
    if not 10 <= float(t["duration"]) <= 600:
        raise ValueError("duration 은 10~600초여야 합니다")
    if not re.fullmatch(r"[A-G][#b]? (major|minor)", str(t["key"])):
        raise ValueError("key 는 'E minor', 'G major' 같은 형식이어야 합니다")
    if str(t["timesignature"]) not in {"2", "3", "4", "6"}:
        raise ValueError("timesignature 는 2, 3, 4, 6 중 하나여야 합니다")
    int(t["seed"])


def recipe(t: dict) -> dict:
    """소리에 영향을 주는 값만 모은다. 이 값이 그대로면 이미 만든 곡으로 본다."""
    return {
        "caption": str(t["caption"]).strip(),
        "bpm": int(t["bpm"]),
        "key": str(t["key"]),
        "timesignature": str(t["timesignature"]),
        "duration": float(t["duration"]),
        "steps": int(t.get("steps", 8)),
        "shift": float(t.get("shift", 3.0)),
        "seed": int(t["seed"]),
    }


def finished_file(track_id: str) -> Path | None:
    for suffix in SUFFIXES:
        path = OUT / track_id / f"{track_id}{suffix}"
        if path.is_file() and path.stat().st_size > 100_000:
            return path
    return None


def already_done(t: dict) -> Path | None:
    """파일이 있고, 그때 쓴 문구와 값이 지금 tracks.json 과 같을 때만 건너뛴다."""
    path = finished_file(t["id"])
    if path is None:
        return None
    try:
        saved = json.loads((path.parent / f"{t['id']}.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    return path if saved.get("recipe") == recipe(t) else None


# ---------------------------------------------------------------- 모델 고르기와 준비

def memory_gb() -> float:
    try:
        r = subprocess.run([shutil.which("sysctl") or "/usr/sbin/sysctl", "-n", "hw.memsize"],
                           capture_output=True, text=True, timeout=5)
        return int(r.stdout.strip()) / 1024**3
    except (OSError, ValueError, subprocess.SubprocessError):
        return 0.0


def pick_lm(mem_gb: float, choice: str = "auto") -> str | None:
    """언어 모델(LM)을 고른다. LM 은 곡의 구성을 먼저 짜고, DiT 가 그 구성대로 소리를 만든다.

    맥에서는 DiT 가 PyTorch 원본과 MLX 사본 두 벌로 올라가 메모리를 많이 쓴다.
    그래서 32GB 미만이면 저장소의 맥용 기본값인 0.6B 를, 12GB 미만이면 LM 없이 DiT 만 쓴다.
    1.7B 는 기본 모델 묶음에 들어 있어 더 내려받지 않는다.
    """
    if choice == "none":
        return None
    if choice != "auto":
        return f"acestep-5Hz-lm-{choice}"
    if 0 < mem_gb < 12:
        return None
    return "acestep-5Hz-lm-1.7B" if mem_gb >= 32 else "acestep-5Hz-lm-0.6B"


def folder_gb(path: Path) -> float:
    """폴더가 실제로 차지하는 용량(GB). 받는 중인 파일도 센다."""
    total = 0
    for root, _dirs, files in os.walk(path):
        for name in files:
            try:
                total += os.stat(os.path.join(root, name)).st_blocks * 512
            except OSError:
                pass
    return total / 1e9


def ensure_models(lm_name: str | None) -> Path:
    """모델을 내려받는다. 중간에 끊겨도 다시 실행하면 이어 받는다.

    저장소의 자동 내려받기는 가중치 파일이나 폴더가 있으면 다 받은 것으로 보기 때문에,
    끊긴 뒤 다시 실행하면 덜 받은 채로 넘어갈 수 있다. 그래서 끝까지 받았다는 표시 파일이
    없으면 force=True 로 확인한다(이미 받은 파일은 다시 받지 않는다).
    """
    from acestep.model_downloader import (
        check_main_model_exists,
        check_model_exists,
        download_main_model,
        download_submodel,
        get_checkpoints_dir,
    )

    ckpt = Path(get_checkpoints_dir())
    ckpt.mkdir(parents=True, exist_ok=True)

    def downloading() -> Beat:
        # 화면을 log.txt 로도 넘기면 허깅페이스 진행 막대가 꺼지므로 받은 용량을 직접 보여 준다
        return Beat("내려받는 중", every=20, note=lambda: f"모델 폴더 {folder_gb(ckpt):.1f}GB, ")

    mark = ckpt / ".bgm_ok_main"
    if mark.exists() and check_main_model_exists(ckpt):
        say("  기본 모델: 이미 있음")
    else:
        say("  기본 모델 내려받는 중(약 10.1GB). 회선에 따라 오래 걸릴 수 있습니다.")
        with downloading():
            ok, msg = download_main_model(ckpt, force=True, prefer_source=DOWNLOAD_SOURCE)
        if not ok or not check_main_model_exists(ckpt):
            raise RuntimeError(f"기본 모델을 받지 못했습니다: {msg}")
        mark.write_text(datetime.now().isoformat(), encoding="utf-8")

    if lm_name and lm_name != "acestep-5Hz-lm-1.7B":
        mark = ckpt / f".bgm_ok_{lm_name}"
        if mark.exists() and check_model_exists(lm_name, ckpt):
            say(f"  {lm_name}: 이미 있음")
        else:
            say(f"  {lm_name} 내려받는 중(0.6B 는 약 1.4GB).")
            with downloading():
                ok, msg = download_submodel(lm_name, ckpt, force=True,
                                            prefer_source=DOWNLOAD_SOURCE)
            if not ok or not check_model_exists(lm_name, ckpt):
                raise RuntimeError(f"{lm_name} 을 받지 못했습니다: {msg}")
            mark.write_text(datetime.now().isoformat(), encoding="utf-8")
    return ckpt


def load_models(lm_name: str | None, ckpt: Path):
    """DiT(소리를 만드는 모델)와 LM(구성을 짜는 모델)을 올린다."""
    from acestep.handler import AceStepHandler
    from acestep.llm_inference import LLMHandler

    dit = AceStepHandler()
    # 맥은 CPU 와 GPU 가 메모리를 함께 쓰므로 오프로드는 이득이 없다(저장소의 맥 기본값도 끔).
    status, ok = dit.initialize_service(
        project_root=str(REPO),
        config_path=DIT_MODEL,
        device="auto",
        use_flash_attention=False,
        compile_model=False,
        offload_to_cpu=False,
        offload_dit_to_cpu=False,
        quantization=None,
        prefer_source=DOWNLOAD_SOURCE,
        use_mlx_dit=True,
    )
    if not ok:
        raise RuntimeError(f"DiT 모델을 올리지 못했습니다: {first_line(status)}")

    llm = LLMHandler()
    if lm_name:
        status, ok = llm.initialize(
            checkpoint_dir=str(ckpt),
            lm_model_path=lm_name,
            backend=os.environ["ACESTEP_LM_BACKEND"],
            device="auto",
            offload_to_cpu=False,
            dtype=None,
        )
        if not ok:
            say(f"  ! LM 을 올리지 못해 LM 없이 계속합니다: {first_line(status)}")

    lm_on = bool(lm_name and llm.llm_initialized)
    engine = {
        "DiT": "MLX" if dit.use_mlx_dit else "PyTorch",
        "VAE": "MLX" if dit.use_mlx_vae else "PyTorch",
        "LM": f"{lm_name} ({llm.llm_backend})" if lm_on else "없음",
    }
    say("  실행 방식: " + ", ".join(f"{k} {v}" for k, v in engine.items()))
    if "PyTorch" in (engine["DiT"], engine["VAE"]):
        say("  ! 일부가 MLX 대신 PyTorch 로 돕니다. 결과는 나오지만 느릴 수 있습니다(이유는 log.txt).")
    return dit, llm, lm_on, engine


# ---------------------------------------------------------------- 진행 표시

class Beat:
    """오래 걸리는 일을 하는 동안, 단계가 바뀔 때와 일정한 간격마다 살아 있다는 표시를 낸다."""

    def __init__(self, stage: str = "준비", every: float = 30, note=None) -> None:
        self.stage = stage
        self.every = every
        self.note = note
        self.start = time.time()
        self._stop = threading.Event()
        self._thread = threading.Thread(target=self._run, daemon=True)

    def __enter__(self) -> "Beat":
        self._thread.start()
        return self

    def __exit__(self, *_exc) -> None:
        self._stop.set()
        self._thread.join(timeout=2)

    def _run(self) -> None:
        while not self._stop.wait(self.every):
            extra = self.note() if self.note else ""
            say(f"    … {self.stage} ({extra}{fmt_time(time.time() - self.start)} 지남)")

    def progress(self, value=0.0, desc=None, *_args, **_kwargs) -> None:
        """generate_music 이 부르는 콜백. 비율로 단계를 나눈다(0.51 부터 DiT, 0.8 부터 VAE)."""
        try:
            value = float(value)
        except (TypeError, ValueError):
            return
        if value < 0.51:
            stage = "구성 짜는 중(LM)"
        elif value < 0.8:
            stage = "소리 만드는 중(DiT)"
        elif value < 0.99:
            stage = "파형으로 바꾸는 중(VAE)"
        else:
            stage = "마무리"
        if stage != self.stage:
            self.stage = stage
            say(f"    … {stage}")


# ---------------------------------------------------------------- 곡 만들기

def to_numpy(tensor):
    import numpy as np

    if hasattr(tensor, "detach"):
        tensor = tensor.detach().cpu().float().numpy()
    return np.asarray(tensor, dtype="float32")


def save_wav16(path: Path, samples, sample_rate: int) -> None:
    """파이썬 기본 기능만으로 16비트 WAV 를 쓴다. 저장소의 저장이 실패했을 때만 쓴다."""
    import numpy as np

    pcm = (np.clip(samples, -1.0, 1.0) * 32767.0).astype("<i2").T
    with wave.open(str(path), "wb") as f:
        f.setnchannels(samples.shape[0])
        f.setsampwidth(2)
        f.setframerate(sample_rate)
        f.writeframes(pcm.tobytes())


def keep_old(track_dir: Path, track_id: str) -> None:
    """이전 결과는 지우지 않고 이름을 바꿔 남긴다."""
    stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
    for suffix in (*SUFFIXES, ".json"):
        old = track_dir / f"{track_id}{suffix}"
        if old.exists():
            old.rename(track_dir / f"{track_id}.old-{stamp}{suffix}")


def make_track(t: dict, dit, llm, lm_on: bool, engine: dict) -> tuple[Path, float]:
    import numpy as np
    from acestep.inference import GenerationConfig, GenerationParams, generate_music

    r = recipe(t)
    track_dir = OUT / t["id"]
    tmp_dir = track_dir / ".making"
    shutil.rmtree(tmp_dir, ignore_errors=True)  # 지난번에 끊긴 조각
    tmp_dir.mkdir(parents=True)

    # LM 은 한 곡씩 만들 때 seed 를 받지 않으므로 MLX 난수를 직접 고정한다.
    try:
        import mlx.core as mx

        mx.random.seed(r["seed"])
    except Exception:  # noqa: BLE001 - 고정하지 못해도 곡은 만들 수 있다
        pass

    params = GenerationParams(
        task_type="text2music",
        caption=r["caption"],
        lyrics="[Instrumental]",  # 저장소가 정한 연주곡 표시
        instrumental=True,
        vocal_language="unknown",
        bpm=r["bpm"],
        keyscale=r["key"],
        timesignature=r["timesignature"],
        duration=r["duration"],
        inference_steps=r["steps"],
        shift=r["shift"],  # turbo 는 3.0 을 직접 넣어야 한다(docs/en/INFERENCE.md)
        guidance_scale=1.0,  # turbo 는 CFG 를 쓰지 않는다
        seed=r["seed"],
        # 빠르기, 조성, 박자, 길이를 모두 주므로 LM 은 구성만 짜고 문구는 바꾸지 않는다.
        thinking=lm_on,
        use_cot_metas=lm_on,
        use_cot_caption=False,
        use_cot_language=False,
    )
    config = GenerationConfig(
        batch_size=1,
        use_random_seed=False,
        seeds=[r["seed"]],
        audio_format=AUDIO_FORMAT,
    )

    started = time.time()
    with Beat() as beat:
        result = generate_music(dit, llm, params, config,
                                save_dir=str(tmp_dir), progress=beat.progress)
    if not result.success or not result.audios:
        raise RuntimeError(result.error or result.status_message or "이유를 알 수 없는 실패")

    audio = result.audios[0]
    samples = to_numpy(audio["tensor"])
    sample_rate = int(audio["sample_rate"])
    if samples.ndim == 1:
        samples = samples[None, :]
    peak = float(np.abs(samples).max()) if samples.size else 0.0
    if not np.isfinite(samples).all() or peak < 1e-3:
        raise RuntimeError("소리가 비었거나 깨졌습니다. tracks.json 의 seed 를 바꿔 다시 실행해 보세요")

    # 저장이 실패하면 generate_music 은 오류 대신 빈 경로를 돌려준다. 그때는 WAV 로 직접 쓴다.
    made = Path(audio["path"]) if audio.get("path") else None
    if made is None or not made.is_file() or made.stat().st_size == 0:
        made = tmp_dir / f"{t['id']}.wav"
        save_wav16(made, samples, sample_rate)

    keep_old(track_dir, t["id"])
    final = track_dir / f"{t['id']}{made.suffix}"
    made.replace(final)
    shutil.rmtree(tmp_dir, ignore_errors=True)

    took = time.time() - started
    (track_dir / f"{t['id']}.json").write_text(json.dumps({
        "id": t["id"],
        "title": t.get("title", ""),
        "recipe": r,
        "file": final.name,
        "sample_rate": sample_rate,
        "seconds": round(samples.shape[1] / sample_rate, 2),
        "took_seconds": round(took, 1),
        "engine": engine,
        "made_at": datetime.now().isoformat(timespec="seconds"),
    }, ensure_ascii=False, indent=2), encoding="utf-8")
    return final, samples.shape[1] / sample_rate


def free_memory() -> None:
    gc.collect()
    try:
        import mlx.core as mx

        mx.clear_cache()
    except Exception:  # noqa: BLE001
        pass


def route_logs() -> None:
    """acestep 의 영어 로그는 log.txt 로 보내고 화면에는 경고만 남긴다."""
    try:
        from loguru import logger
    except ImportError:
        return
    logger.remove()
    logger.add(str(LOG), level="INFO", mode="a", encoding="utf-8")
    logger.add(sys.stderr, level="WARNING", format="    ! {message}")


# ---------------------------------------------------------------- 전체 흐름

def main() -> int:
    ap = argparse.ArgumentParser(description="게임 배경음 생성기")
    ap.add_argument("--only", default="", help="쉼표로 구분한 곡 id")
    ap.add_argument("--force", action="store_true", help="이미 만든 곡도 다시 만든다")
    ap.add_argument("--lm", choices=["auto", "none", "0.6B", "1.7B"], default="auto")
    args = ap.parse_args()

    run_started = float(os.environ.get("BGM_RUN_STARTED") or time.time())
    OUT.mkdir(parents=True, exist_ok=True)
    tracks = load_tracks(HERE / "tracks.json")
    if args.only:
        wanted = [x.strip() for x in args.only.split(",") if x.strip()]
        unknown = sorted(set(wanted) - {t["id"] for t in tracks})
        if unknown:
            stop(f"tracks.json 에 없는 곡입니다: {', '.join(unknown)}")
        tracks = [t for t in tracks if t["id"] in wanted]

    rows: list[tuple[str, str, str]] = []  # (곡, 상태, 설명)
    todo: list[dict] = []
    for t in tracks:
        try:
            check_track(t)
        except (KeyError, TypeError, ValueError) as exc:
            reason = f"'{exc.args[0]}' 값이 없습니다" if isinstance(exc, KeyError) else str(exc)
            rows.append((str(t.get("id", "?")), "실패", f"tracks.json 값 오류: {reason}"))
            continue
        done = already_done(t)
        # --force 라도 이번 실행에서 이미 만든 곡은 두 번 만들지 않는다(메모리 부족 뒤 자동 재시도 때)
        if done and args.force and done.stat().st_mtime < run_started:
            done = None
        if done:
            rows.append((t["id"], "이미 있음", str(done)))
        else:
            todo.append(t)

    if todo:
        mem = memory_gb()
        lm_name = pick_lm(mem, args.lm)
        say(f"메모리 {mem:.0f}GB → LM {lm_name or '없이 DiT 만'}" if mem
            else f"메모리를 읽지 못해 기본값으로 갑니다 → LM {lm_name or '없이 DiT 만'}")
        if 0 < mem < 24:
            say("  메모리가 넉넉하지 않습니다. 다른 앱을 닫아 두면 훨씬 수월합니다.")
        route_logs()
        try:
            say("모델 준비")
            ckpt = ensure_models(lm_name)
            say("모델 올리는 중(몇 분 걸릴 수 있습니다)")
            with Beat("모델 올리는 중"):
                dit, llm, lm_on, engine = load_models(lm_name, ckpt)
        except Exception as exc:  # noqa: BLE001
            log_traceback()
            say(f"✗ 모델 준비 단계에서 실패했습니다: {exc}")
            return 1

        for n, t in enumerate(todo, 1):
            say()
            say(f"[{n}/{len(todo)}] {t['id']} 시작 {datetime.now():%H:%M:%S} - {t.get('title', '')}")
            started = time.time()
            try:
                path, seconds = make_track(t, dit, llm, lm_on, engine)
                took = fmt_time(time.time() - started)
                say(f"    끝 {datetime.now():%H:%M:%S} / 걸린 시간 {took} / 곡 길이 {seconds:.0f}초")
                say(f"    저장: {path}")
                rows.append((t["id"], "완료", f"{took}  {path}"))
            except Exception as exc:  # noqa: BLE001 - 한 곡이 실패해도 다음 곡으로 간다
                log_traceback()
                say(f"    ✗ 실패: {exc}")
                rows.append((t["id"], "실패", str(exc)))
            free_memory()

    order = {t["id"]: i for i, t in enumerate(tracks)}
    rows.sort(key=lambda r: order.get(r[0], 0))
    say()
    say("===== 결과 =====")
    for track_id, state, note in rows:
        say(f"  {track_id}: {state}  {note}")
    return 3 if any(state == "실패" for _, state, _ in rows) else 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except KeyboardInterrupt:
        say("\n중단했습니다. 같은 명령을 다시 실행하면 남은 단계부터 이어집니다.")
        sys.exit(130)
