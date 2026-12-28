#!/bin/bash
# 인물 자산 다시 굽기: 원본 내려받기(약 4.5GB) → 형상 덤프 → 얼굴 섞기 → 몸 → 묶어서 game/rb/p 로. 전체 약 6~8분
# 얼굴 목록·비율은 headspec.py, 옷마다 피부 구역은 bodies.py 의 표, 해상도·품질은 encode.py 의 SPEC
cd "$(dirname "$0")"; B=https://raw.githubusercontent.com/microsoft/Microsoft-Rocketbox/master/; mkdir -p tga fbx geo raw out
get() { (cd "$1" && xargs -P 8 -I{} sh -c 'f=$(basename "$1"); [ -s "$f" ] || curl -sfL --retry 3 -o "$f" "$2$1" || echo FAIL $1' _ {} "$B" < "../$2"); }
get fbx fbx.txt; get tga t1.txt; get tga t2.txt
node dump.mjs > /dev/null 2>&1; python3 bake_heads.py; python3 bodies.py; python3 finish.py
