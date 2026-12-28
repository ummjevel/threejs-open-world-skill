// air.js — 공기와 색 마무리: 해 쪽으로 밝아지는 안개, 화면 전체의 옅은 색 보정.
//   1) 방향이 있는 안개. three.js 의 안개는 어느 쪽을 봐도 같은 색이라, 해가 낮을 때 해 쪽의 먼 건물이 뒤의 하늘과 따로 논다.
//      공기 속 빛은 해 쪽으로 볼 때 밝고 따뜻하다(앞으로 치우친 산란). 안개 색에 "해와 시선 사이 각"의 함수를 더하고, 하늘의 지평선(sky.js 의 cHazeS)에도 같은 값을 더해 둘을 잇는다.
//   2) 마무리. 톤 매핑을 하는 출력 패스의 셰이더에 몇 줄을 더한다(패스를 새로 만들지 않으므로 화면을 한 번 더 그리지 않는다).
//      밝은 곳은 조금 따뜻하게 · 어두운 곳은 조금 차갑게 · 채도 조금 · 가장자리 조금 어둡게 · 띠 무늬를 막는 아주 약한 잡음.
//   생각은 Zambrini/squirrel-view-opus-5-6 (MIT)의 air.py · post.py 에서 얻었고, 코드는 실시간용으로 새로 썼다.
import * as THREE from 'three';
import { csm, composer, HOOKS, ctx, TEST } from './core.js';
import { sunSeen } from './lighting.js';

export const AIR = {
  k: 0.62,                   // 해 쪽 안개가 밝아지는 세기(해의 색에 곱한다). 0 = 예전과 같다
  wide: 0.34, tight: 0.85,   // 넓은 번짐(4제곱) · 해 둘레의 좁은 번짐(40제곱)의 비율
  high: [0.22, 0.95],        // 해 높이(사인): 앞 값까지는 온전히, 뒤 값에서 0. 해가 높으면 지평선의 공기는 해를 등지지도 마주 보지도 않는다
  night: 0.12,               // 달빛일 때의 비율
  veil: 0.0052, shade: 0.12, // 해가 바로 보일 때 가까운 공기도 뿌옇게 빛난다: 1 m 마다 쌓이는 정도 · 해가 건물에 가렸을 때 남는 비율(그늘 속 공기는 빛나지 않는다)
};
export const GRADE = {
  sat: 1.06,                 // 채도 배율
  split: 1,                  // 밝은 곳 따뜻하게 · 어두운 곳 차갑게(1 = 화면 값으로 약 ±3/255)
  vig: 0.2, vigIn: 0.14,     // 화면 모서리가 어두워지는 정도: 실외 · 실내
  dither: 1,                 // 띠 무늬를 막는 잡음(화면 값 1/255 단위)
};

// ── 안개 ───────────────────────────────────────────────────────────────
// 유니폼은 빛을 받는 재질(csm 이 설정하는 재질)에만 건다. 그 밖의 재질은 LAMBERT 같은 이름표가 없으므로 예전 안개 그대로다.
const U = { uAirD: { value: new THREE.Vector3(0, 1, 0) }, uAirC: { value: new THREE.Color(0, 0, 0) }, uAirV: { value: 0 } }, LIT = 'defined( LAMBERT ) || defined( STANDARD ) || defined( PHONG ) || defined( TOON )';
{
  const C = THREE.ShaderChunk, mixLine = 'gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );';
  if (C.fog_fragment.includes(mixLine)) {
    C.fog_pars_fragment += `\n#if defined( USE_FOG ) && ( ${LIT} )\nuniform vec3 uAirD, uAirC; uniform float uAirV;\n#endif\n`;
    C.fog_fragment = C.fog_fragment.replace(mixLine, `gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );
	#if ${LIT}
		if ( uAirC.x > 0.0005 ) {   // 한낮과 실내에서는 0 이므로 계산을 건너뛴다(내장 그래픽에서 0.9 ms)
		float airM = max( dot( normalize( - vViewPosition ), ( viewMatrix * vec4( uAirD, 0.0 ) ).xyz ), 0.0 ), airM4 = airM * airM * airM * airM;
		gl_FragColor.rgb += uAirC * ( ${AIR.wide.toFixed(2)} * airM4 + ${AIR.tight.toFixed(2)} * pow( airM, 40.0 ) ) * max( fogFactor, uAirV * ( 1.0 - exp( - ${AIR.veil.toFixed(4)} * vFogDepth ) ) );
		}
	#endif`);
  } else console.warn('air.js: 안개 자리를 찾지 못함');
  const prev = csm.shaders.set; csm.shaders.set = function (m, sh) { if (sh) Object.assign(sh.uniforms, U); return prev.call(this, m, sh); };
}
let inside = null; const put = () => { if (inside) U.uAirC.value.setRGB(0, 0, 0); else U.uAirC.value.copy(_c); };   // 실내에서는 끈다(창밖 건물은 가까워서 안개가 거의 없다)
const clamp = (v, a, b) => Math.min(b, Math.max(a, v)), ss = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }, _c = new THREE.Color();
// 조명 값이 바뀔 때마다 부른다(lighting.js 와 weather.js 가 고친 뒤의 값을 쓴다)
(HOOKS.light = HOOKS.light || []).push((L, dir) => {
  U.uAirD.value.copy(dir).normalize(); const n = clamp((L.pool - 0.5) * 2, 0, 1), y = U.uAirD.value.y, low = 1 - ss(AIR.high[0], AIR.high[1], y);
  const k = AIR.k * low * (1 - n + n * AIR.night) * clamp(L.sunA ?? 1, 0, 1) * clamp(1 - (L.fogSky ?? 0), 0, 1) * clamp(1.25 - (L.cover ?? 0) * 1.1, 0, 1);   // 흐리거나 안개가 짙으면 해가 공기를 비추지 않는다
  _c.set(L.sun).multiplyScalar(k); put(); L.hazeS = [_c.r * AIR.wide, _c.g * AIR.wide, _c.b * AIR.wide, _c.r * AIR.tight, _c.g * AIR.tight, _c.b * AIR.tight];
});

// ── 색 마무리 ──────────────────────────────────────────────────────────
const G = { value: new THREE.Vector4(GRADE.sat, GRADE.split, GRADE.vig, GRADE.dither) }, out = composer.passes.find(p => p.isOutputPass);
if (out && out.material.fragmentShader.includes('gl_FragColor = texture2D( tDiffuse, vUv );')) {
  const f = out.material.fragmentShader, end = f.lastIndexOf('}'); out.uniforms.uGrade = out.material.uniforms.uGrade = G;
  out.material.fragmentShader = (f.slice(0, end) + `
			{
				float gl = dot( gl_FragColor.rgb, vec3( 0.2627, 0.678, 0.0593 ) ); vec3 gc = gl + ( gl_FragColor.rgb - gl ) * uGrade.x;
				gc += uGrade.y * ( vec3( 0.010, 0.002, - 0.012 ) * smoothstep( 0.35, 0.95, gl ) + vec3( - 0.003, 0.0, 0.006 ) * ( 1.0 - smoothstep( 0.0, 0.4, gl ) ) );
				float gn = fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) ) - 0.5;
				gl_FragColor.rgb = clamp( gc + gn * uGrade.w / 255.0, 0.0, 1.0 );
			}
		}`)
    .replace('uniform sampler2D tDiffuse;', 'uniform sampler2D tDiffuse;\n		uniform vec4 uGrade;')
    .replace('gl_FragColor = texture2D( tDiffuse, vUv );', `gl_FragColor = texture2D( tDiffuse, vUv );
			{ vec2 gq = vUv - 0.5; float gr = length( gq ) * 1.41421356, gv = smoothstep( 0.35, 1.12, gr ); gl_FragColor.rgb *= 1.0 - uGrade.z * gv * 1.12; }`);
  out.material.needsUpdate = true;
} else console.warn('air.js: 출력 패스를 찾지 못함');
HOOKS.update.push(() => { const i = !!(ctx.cur && ctx.cur.indoor); if (i !== inside) { inside = i; G.value.z = i ? GRADE.vigIn : GRADE.vig; put(); } });
HOOKS.late.push(() => { U.uAirV.value = AIR.shade + (1 - AIR.shade) * sunSeen(); });

if (TEST) window.__air = { AIR, GRADE, U, G };
