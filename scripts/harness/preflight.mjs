// preflight.mjs — 브라우저 시험을 돌릴 수 있는 환경인지 본다(크롬, TEST_HOME 의 playwright-core). 크롬을 띄우지는 않는다.
//   쓰는 법: TEST_HOME=<시험 폴더> node preflight.mjs      끝 코드 0 = 돌릴 수 있다(찾은 크롬을 찍는다) · 3 = 돌릴 수 없다(까닭을 한 줄로 찍는다)
import { chromePath, envProblem } from './lib.mjs';
const why = envProblem(); if (why) { console.log(why); process.exit(3); }
console.log(`크롬 ${chromePath()}`);
