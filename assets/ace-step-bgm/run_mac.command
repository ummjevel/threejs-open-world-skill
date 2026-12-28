#!/bin/bash
# 게임 배경음 만들기 - 애플 실리콘 맥 전용
#
#   bash ~/Music/ace-step-bgm/run_mac.command
#
# 하는 일: 맥 확인 → git 확인 → uv 확인 → ACE-Step 1.5 받기(고정 커밋) → 파이썬 환경 → MLX 로 곡 만들기
# 내려받는 것은 전부 이 폴더 안에 둔다. 다시 실행하면 끝난 단계와 이미 만든 곡은 건너뛴다.
# 뒤에 붙인 선택 사항은 generate_bgm.py 로 넘어간다. 예) --only street_a --force
#
# 맥 기본 bash 는 3.2 라서 연관 배열, ${x,,} 같은 bash 4 문법은 쓰지 않는다.
# 변수 뒤에 한글이 바로 오면 bash 3.2 가 이름을 잘못 읽으므로 항상 ${이름} 으로 적는다.

set -u
set -o pipefail
export GIT_TERMINAL_PROMPT=0   # git 이 로그인을 물으며 멈추지 않게 한다(공개 저장소라 로그인이 필요 없다)

unset CDPATH   # 설정돼 있으면 아래 cd 가 경로를 출력해 버린다
HERE="$(cd "$(dirname "$0")" && pwd)"
REPO="${HERE}/ACE-Step-1.5"
OUT="${HERE}/out"
LOG="${OUT}/log.txt"
PY="${REPO}/.venv/bin/python"

REPO_URL="https://github.com/ACE-Step/ACE-Step-1.5"
COMMIT="2e59c9d00d62c86ddb3d3b779203a20663f001f7"   # 2026-12-14, 이 꾸러미가 확인한 버전
PYTHON_REQUEST="cpython-3.11-macos-aarch64-none"     # 인텔용 파이썬이 잡히지 않게 arm64 로 못 박는다

STEP="시작"

step() {
  STEP="$1"
  echo
  echo "== ${STEP}"
}

die() {
  echo
  echo "✗ 멈춘 단계: ${STEP}"
  echo "  이유: $1"
  if [ -n "${2:-}" ]; then echo "  할 일: $2"; fi
  echo "  기록: ${LOG}"
  exit 1
}

# 네트워크가 잠깐 끊겨도 넘어가도록 세 번까지 해 본다
retry() {
  local n=1
  while true; do
    "$@" && return 0
    [ "${n}" -ge 3 ] && return 1
    n=$((n + 1))
    echo "  실패해서 5초 뒤 다시 해 봅니다(${n}/3)."
    sleep 5
  done
}

# ---------------------------------------------------------------- 1. 맥 확인

check_mac() {
  step "1/6 맥 확인"
  [ "$(uname -s)" = "Darwin" ] || die "맥이 아닙니다." "애플 실리콘 맥에서 실행해 주세요."
  [ "$(uname -m)" = "arm64" ] || die "애플 실리콘(M1 이상)이 아닙니다. MLX 는 인텔 맥에서 돌지 않습니다."

  local ver major mem free
  ver="$(sw_vers -productVersion)"
  major="${ver%%.*}"
  case "${major}" in
    ''|*[!0-9]*) die "macOS 버전을 읽지 못했습니다(${ver})." ;;
  esac
  # 저장소가 고정한 mlx 0.30.6 은 macOS 14 이상용 설치 파일만 있다
  [ "${major}" -ge 14 ] || die "macOS ${ver} 입니다. 여기서 쓰는 MLX 는 macOS 14 이상에서만 설치됩니다." \
    "시스템 설정 > 일반 > 소프트웨어 업데이트에서 올린 뒤 다시 실행해 주세요."

  mem=$(( $(sysctl -n hw.memsize) / 1073741824 ))
  free="$(df -Pk "${HERE}" | awk 'NR==2 {print int($4 / 1048576)}')"
  echo "  macOS ${ver}, 메모리 ${mem}GB, 여유 공간 ${free}GB"
  if [ ! -f "${REPO}/checkpoints/.bgm_ok_main" ] && [ "${free}" -lt 25 ]; then
    die "처음 실행에는 여유 공간이 25GB 이상 있어야 합니다(지금 ${free}GB)." "공간을 비운 뒤 다시 실행해 주세요."
  fi
}

# ---------------------------------------------------------------- 2. git 확인

GIT_OK=0
check_git() {
  step "2/6 git 확인"
  # /usr/bin/git 은 명령줄 도구가 없으면 설치 창만 띄운다. 그래서 도구가 있는지 먼저 본다.
  if command -v git >/dev/null 2>&1; then
    if [ "$(command -v git)" != "/usr/bin/git" ] || xcode-select -p >/dev/null 2>&1; then
      git --version >/dev/null 2>&1 && GIT_OK=1
    fi
  fi
  if [ "${GIT_OK}" -eq 1 ]; then
    echo "  $(git --version)"
  else
    echo "  git 이 없습니다. 같은 커밋을 압축 파일로 받으므로 그대로 진행합니다."
  fi
}

# ---------------------------------------------------------------- 3. uv 확인

UV=""
uv_ok() {   # 실행되고 0.8 이상이면 참(0.8.0 에서 잠금 파일을 읽는 것을 확인했다)
  [ -x "$1" ] || return 1
  local v major minor
  v="$("$1" --version 2>/dev/null | awk '{print $2}')"
  major="${v%%.*}"
  minor="${v#*.}"
  minor="${minor%%.*}"
  case "${major}" in ''|*[!0-9]*) return 1 ;; esac
  case "${minor}" in ''|*[!0-9]*) return 1 ;; esac
  [ "${major}" -gt 0 ] || [ "${minor}" -ge 8 ]
}

check_uv() {
  step "3/6 uv 확인(파이썬 환경을 만드는 도구)"
  local c answer
  for c in "${HERE}/.tools/uv/uv" "$(command -v uv 2>/dev/null)" "${HOME}/.local/bin/uv" \
           "${HOME}/.cargo/bin/uv" "/opt/homebrew/bin/uv"; do
    if [ -n "${c}" ] && uv_ok "${c}"; then UV="${c}"; break; fi
  done

  if [ -z "${UV}" ]; then
    echo "  uv 가 없거나 0.8 보다 오래된 버전입니다."
    echo "  아래 공식 설치 명령으로 이 폴더 안(.tools/uv)에만 설치합니다. 셸 설정은 바꾸지 않습니다."
    echo "    curl -LsSf https://astral.sh/uv/install.sh | env UV_UNMANAGED_INSTALL=\"${HERE}/.tools/uv\" sh"
    printf "  설치할까요? [y/N] "
    answer=""
    read -r answer || true
    case "${answer}" in
      y|Y|yes|YES|Yes|ㅛ) ;;   # ㅛ: 한글 입력 상태에서 y 를 누른 경우
      *) die "uv 설치를 건너뛰어 더 진행할 수 없습니다." "다시 실행해 y 를 누르거나, uv 를 직접 설치한 뒤 실행해 주세요." ;;
    esac
    mkdir -p "${HERE}/.tools"
    retry curl -LsSf https://astral.sh/uv/install.sh -o "${HERE}/.tools/uv-install.sh" \
      || die "uv 설치 파일을 받지 못했습니다." "인터넷 연결을 확인한 뒤 다시 실행해 주세요."
    env UV_UNMANAGED_INSTALL="${HERE}/.tools/uv" sh "${HERE}/.tools/uv-install.sh" \
      || die "uv 를 설치하지 못했습니다."
    UV="${HERE}/.tools/uv/uv"
    uv_ok "${UV}" || die "설치한 uv 가 실행되지 않습니다."
  fi
  echo "  $("${UV}" --version)  ${UV}"
}

# ---------------------------------------------------------------- 4. 저장소 받기

repo_commit() {
  if [ -f "${REPO}/.bgm_commit" ]; then
    cat "${REPO}/.bgm_commit"
  elif [ "${GIT_OK}" -eq 1 ] && [ -d "${REPO}/.git" ]; then
    git -C "${REPO}" rev-parse HEAD 2>/dev/null
  fi
}

fetch_with_git() {   # 고정 커밋 하나만 얕게 받는다
  rm -rf "$1"
  git init -q "$1" \
    && git -C "$1" fetch -q --depth 1 "${REPO_URL}.git" "${COMMIT}" \
    && git -C "$1" -c advice.detachedHead=false checkout -q --detach FETCH_HEAD \
    && [ "$(git -C "$1" rev-parse HEAD)" = "${COMMIT}" ]
}

fetch_with_curl() {
  rm -rf "$1" "$1.tar.gz"
  mkdir -p "$1" \
    && curl -fL -sS "${REPO_URL}/archive/${COMMIT}.tar.gz" -o "$1.tar.gz" \
    && tar -xzf "$1.tar.gz" -C "$1" --strip-components 1 \
    && rm -f "$1.tar.gz"
}

get_repo() {
  step "4/6 ACE-Step 1.5 받기(커밋 ${COMMIT:0:7})"
  if [ -f "${REPO}/uv.lock" ] && [ "$(repo_commit)" = "${COMMIT}" ]; then
    echo "  이미 있어서 건너뜁니다."
    return 0
  fi
  if [ -e "${REPO}" ]; then
    die "${REPO} 폴더가 이미 있는데 고정한 커밋이 아닙니다." "그 폴더의 이름을 바꾸거나 다른 곳으로 옮긴 뒤 다시 실행해 주세요."
  fi
  # 임시 폴더에 다 받은 뒤 이름을 바꾼다. 도중에 끊겨도 반쪽짜리 폴더가 남지 않는다.
  local tmp="${HERE}/.repo-download"
  if [ "${GIT_OK}" -eq 1 ] && retry fetch_with_git "${tmp}"; then
    :
  else
    retry fetch_with_curl "${tmp}" \
      || die "저장소를 받지 못했습니다." "인터넷 연결(github.com)을 확인한 뒤 다시 실행해 주세요."
  fi
  [ -f "${tmp}/uv.lock" ] || die "받은 저장소에 필요한 파일이 없습니다."
  echo "${COMMIT}" > "${tmp}/.bgm_commit"
  mv "${tmp}" "${REPO}" || die "저장소 폴더를 제자리에 옮기지 못했습니다."
  echo "  받았습니다: ${REPO}"
}

# ---------------------------------------------------------------- 5. 파이썬 환경

env_works() {   # 꼭 필요한 것들이 불러와지고 MLX 가 실제로 계산하는지 본다
  "${PY}" -c 'import torch, soundfile, transformers, mlx_lm, mlx.core as mx; mx.eval(mx.array([1.0]))' >/dev/null 2>&1
}

uv_sync() {
  # --frozen: 저장소의 uv.lock 에 적힌 버전을 그대로 설치한다
  ( cd "${REPO}" && "${UV}" sync --frozen --python "${PYTHON_REQUEST}" )
}

make_env() {
  step "5/6 파이썬 환경 준비"
  if [ "$(cat "${REPO}/.venv/.bgm_ok" 2>/dev/null)" = "${COMMIT}" ] && env_works; then
    echo "  이미 있어서 건너뜁니다."
    return 0
  fi
  echo "  파이썬 3.11 과 패키지 125개(약 330MB)를 받아 설치합니다."
  retry uv_sync || die "파이썬 패키지를 설치하지 못했습니다." "바로 위에 나온 오류를 보고, 인터넷 문제면 다시 실행해 주세요."
  if ! env_works; then
    "${PY}" -c 'import torch, soundfile, transformers, mlx_lm, mlx.core as mx; mx.eval(mx.array([1.0]))'
    die "설치는 됐지만 MLX 나 필요한 패키지가 실행되지 않습니다." "바로 위 오류를 알려 주세요."
  fi
  echo "${COMMIT}" > "${REPO}/.venv/.bgm_ok"
  "${PY}" -c 'import mlx.core as mx, importlib.metadata as m; print("  MLX", m.version("mlx"), "준비됨,", mx.default_device())' || true
}

# ---------------------------------------------------------------- 6. 곡 만들기

make_music() {
  step "6/6 곡 만들기"
  local code=0
  export BGM_RUN_STARTED="$(date +%s)"
  # 저장소 코드는 현재 폴더를 기준으로 작업 파일을 만들기 때문에 저장소 안에서 실행한다
  ( cd "${REPO}" && "${PY}" "${HERE}/generate_bgm.py" ${1+"$@"} ) || code=$?
  # 134, 137: MLX 나 macOS 가 메모리 부족으로 프로그램을 끝낸 경우. 가벼운 설정으로 한 번 더 한다.
  if [ "${code}" -eq 134 ] || [ "${code}" -eq 137 ]; then
    echo
    echo "  ! 메모리가 모자라 중단된 것 같습니다(코드 ${code}). LM 없이 가벼운 설정으로 남은 곡을 이어 만듭니다."
    code=0
    ( cd "${REPO}" && ACESTEP_MLX_VAE_CHUNK=192 "${PY}" "${HERE}/generate_bgm.py" ${1+"$@"} --lm none ) || code=$?
  fi
  echo
  echo "결과 폴더: ${OUT}"
  find "${OUT}" -type f \( -name '*.flac' -o -name '*.wav' \) ! -name '*.old-*' ! -path '*/.making/*' | sort | sed 's/^/  /'
  case "${code}" in
    0)   echo; echo "다 됐습니다. 폴더 열기: open \"${OUT}\"" ;;
    2)   die "뒤에 붙인 선택 사항을 알아보지 못했습니다." "--only, --force, --lm 만 쓸 수 있습니다." ;;
    3)   die "일부 곡을 만들지 못했습니다(위의 결과 표 참고)." "같은 명령을 다시 실행하면 실패한 곡만 다시 만듭니다." ;;
    4)   die "tracks.json 이나 선택 사항에 고칠 곳이 있습니다(바로 위 내용)." "고친 뒤 같은 명령을 다시 실행해 주세요." ;;
    130) exit 130 ;;
    134|137) die "가벼운 설정으로도 메모리가 모자랍니다." "다른 앱을 모두 닫고 다시 실행하거나, tracks.json 의 duration 을 60 으로 줄여 보세요." ;;
    *)   die "곡 만들기를 마치지 못했습니다(코드 ${code})." "같은 명령을 다시 실행해 보고, 또 멈추면 기록 파일을 보내 주세요." ;;
  esac
}

main() {
  echo "게임 배경음 만들기  $(date '+%Y-%m-%d %H:%M:%S')"
  check_mac
  check_git
  check_uv
  get_repo
  make_env
  make_music ${1+"$@"}
}

# ---------------------------------------------------------------- 실행

# 로제타(인텔 호환) 터미널에서 실행했으면 애플 실리콘 방식으로 다시 시작한다
if [ "$(uname -s)" = "Darwin" ] && [ "$(uname -m)" != "arm64" ] && [ -z "${BGM_REEXEC:-}" ] \
   && [ "$(sysctl -n hw.optional.arm64 2>/dev/null)" = "1" ]; then
  export BGM_REEXEC=1
  exec arch -arm64 /bin/bash "$0" ${1+"$@"}
fi

# 저장소의 맥용 실행 스크립트(start_gradio_ui_macos.sh)와 같은 MLX 설정
export ACESTEP_LM_BACKEND="mlx"
export TOKENIZERS_PARALLELISM="false"
export ACESTEP_PROJECT_ROOT="${REPO}"
export ACESTEP_SAVE_MEMORY=1

# 받는 파일과 임시 파일을 모두 이 폴더 안에 둔다
export UV_CACHE_DIR="${HERE}/.cache/uv"
export UV_PYTHON_INSTALL_DIR="${HERE}/.tools/python"
export UV_PYTHON_PREFERENCE="only-managed"
export XDG_CACHE_HOME="${HERE}/.cache"
export HF_HOME="${HERE}/.cache/huggingface"
export MODELSCOPE_CACHE="${HERE}/.cache/modelscope"
export MPLCONFIGDIR="${HERE}/.cache/matplotlib"
export NUMBA_CACHE_DIR="${HERE}/.cache/numba"

# 모델은 익명으로 받는다. 맥에 저장된 토큰이 만료됐을 때 생기는 401 오류도 막는다.
export HF_HUB_DISABLE_IMPLICIT_TOKEN=1
export HF_HUB_DOWNLOAD_TIMEOUT=60 HF_HUB_ETAG_TIMEOUT=60   # 느린 회선에서 너무 빨리 포기하지 않게
unset HF_TOKEN HUGGING_FACE_HUB_TOKEN

# 다른 파이썬 환경(콘다 등)의 설정이 섞이지 않게 한다
export PYTHONUNBUFFERED=1 PYTHONNOUSERSITE=1
unset PYTHONPATH PYTHONHOME VIRTUAL_ENV UV_PROJECT_ENVIRONMENT UV_PYTHON UV_PYTHON_DOWNLOADS UV_OFFLINE
unset ACESTEP_CHECKPOINTS_DIR ACESTEP_VAE_CHECKPOINT

mkdir -p "${OUT}" || { echo "✗ ${OUT} 폴더를 만들지 못했습니다."; exit 1; }

# 받는 동안 맥이 잠들지 않게 한다. 이 스크립트가 끝나면 함께 끝난다.
# (아래 tee 파이프 안에서 켜면 서로 끝나기를 기다리며 멈추므로 여기서 켠다)
if command -v caffeinate >/dev/null 2>&1; then
  caffeinate -i -w $$ >/dev/null 2>&1 &
fi

# 화면에 나오는 내용을 log.txt 에도 남긴다(이어쓰기)
main ${1+"$@"} 2>&1 | tee -i -a "${LOG}"
exit "${PIPESTATUS[0]}"
