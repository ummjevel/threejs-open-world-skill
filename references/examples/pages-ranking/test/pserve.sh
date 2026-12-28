#!/bin/bash
# pserve.sh start|stop  — 로컬 Pages 서버(내가 켠 것만 끈다)
export WRANGLER_SEND_METRICS=false CI=1 HTTPS_PROXY= HTTP_PROXY= https_proxy= http_proxy=; W=./cf/node_modules/.bin/wrangler; P=/tmp/d1state
stop() { [ -f /tmp/pserve.pid ] && kill -- -$(cat /tmp/pserve.pid) 2>/dev/null; rm -f /tmp/pserve.pid; sleep 1; }
case $1 in stop) stop;; start) stop; cd ./cf/dist; setsid $W pages dev --port 8788 --ip 127.0.0.1 --d1 DB=00000000-0000-0000-0000-000000000000 --persist-to $P > /tmp/pd.log 2>&1 & echo $! > /tmp/pserve.pid; for i in $(seq 40); do sleep 1; [ "$(curl -s --noproxy '*' -o /dev/null -w '%{http_code}' 'http://127.0.0.1:8788/api/scores?course=rush')" = 200 ] && { echo up; exit 0; }; done; echo "안 켜짐"; tail -5 /tmp/pd.log; exit 1;;
 sql) cd ./cf/dist; shift; $W d1 execute my-game-scores --local --yes --persist-to $P "$@" 2>&1 | grep -v '^$';; esac
