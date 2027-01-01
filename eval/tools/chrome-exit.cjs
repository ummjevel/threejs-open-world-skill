// chrome-exit.cjs — 크롬이 끝났는데도 종료 통지가 늦게 오는 컴퓨터에서, 브라우저를 닫는 호출이 멈추지 않게 한다. chrome-lock.sh 가 NODE_OPTIONS 로 넣는다.
//   겪은 것: CPU 가 100% 인 Windows 에서 크롬은 0.1초 만에 닫혔는데 node 의 exit 이벤트가 60초 넘게 오지 않았다. browser.close() 가 그동안 멈춘다.
//   하는 일: node 가 띄운 크롬의 프로세스 번호를 0.5초마다 보고, 사라졌는데 1초 안에 통지가 없으면 exit 과 close 이벤트를 대신 보낸다. 살아 있는 크롬은 건드리지 않는다.
'use strict';
const cp = require('node:child_process'), real = cp.spawn;
const gone = pid => { try { process.kill(pid, 0); return false; } catch (e) { return e.code === 'ESRCH'; } };
if (process.platform === 'win32') {
  cp.spawn = function (cmd, ...rest) {
    const c = real.call(this, cmd, ...rest); if (!c.pid || !/chrom|msedge/i.test(String(cmd))) return c;
    const sent = { exit: false, close: false }, emit = c.emit;
    c.emit = function (n, ...a) { if (n in sent) { if (sent[n]) return false; sent[n] = true; } return emit.call(this, n, ...a); };   // 진짜 통지가 뒤늦게 와도 한 번만 전한다
    const h = setInterval(() => {
      if (sent.exit && sent.close) return clearInterval(h); if (!gone(c.pid)) return; clearInterval(h);
      setTimeout(() => { if (!sent.exit) { if (c.exitCode === null) c.exitCode = 0; c.emit('exit', c.exitCode, null); } if (!sent.close) c.emit('close', c.exitCode, null); }, 1000);
    }, 500); h.unref(); return c;
  };
  require('node:module').syncBuiltinESMExports();
}
