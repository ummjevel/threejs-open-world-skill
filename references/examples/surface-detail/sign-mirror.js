// 젖은 바닥의 간판 거울상. 기대는 것: THREE, scene, 매 프레임 MU.uAmt(세기) · uHour(시각) · uTime.
// M 의 한 줄 = [가운데 x, y, z, 향한 각(ry), 너비, 높이, 켜는 시각, 끄는 시각, r, g, b, 세기]
// 간판과 가게 창의 거울상. 간판을 땅 아래로 뒤집은 네모를 카메라에서 바닥으로 되비춘 모양(= 바닥에 비친 자리)만 그린다. 앞을 가린 사람·차·화단은 깊이 검사가 가려 준다(그리기 호출 1번).
//   조각 셰이더는 바닥의 한 점에서 꺾인 시선이 간판 면의 어디에 닿는지 구한다: 바닥이 거칠수록 세로로 길게 번지고, 물웅덩이에서는 또렷하다. 비스듬히 볼수록 강하다(프레넬).
const MIR = { max: 160, y: 0.05, amt: 0.5, far: 60 };
const mA = new Float32Array(MIR.max * 4), mB = new Float32Array(MIR.max * 4), mC = new Float32Array(MIR.max * 4), mirGeo = new THREE.InstancedBufferGeometry(), MU = { uAmt: { value: 0 }, uHour: { value: 12 }, uTime: { value: 0 } };
{ const pl = new THREE.PlaneGeometry(2, 2); mirGeo.setIndex(pl.index); mirGeo.setAttribute('position', pl.attributes.position); for (const [k, a] of [['aA', mA], ['aB', mB], ['aC', mC]]) mirGeo.setAttribute(k, new THREE.InstancedBufferAttribute(a, 4).setUsage(THREE.DynamicDrawUsage)); mirGeo.instanceCount = 0; }
const mirror = new THREE.Mesh(mirGeo, new THREE.ShaderMaterial({ uniforms: MU, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6,
  vertexShader: `attribute vec4 aA, aB, aC; uniform float uAmt, uHour; varying vec3 vP; varying vec4 vS, vR; varying vec3 vK;
void main() {
  vec3 n = vec3(sin(aA.w), 0.0, cos(aA.w)); float ey = max(cameraPosition.y - ${MIR.y.toFixed(3)}, 0.2), D = length(aA.xz - cameraPosition.xz), on = min(1.0, step(aB.z, uHour) * step(uHour, aB.w) + step(aB.z, uHour + 24.0) * step(uHour + 24.0, aB.w));
  float bu = 0.22 + 0.07 * aA.y, bv = 0.40 + 0.28 * aA.y;                      // 번지는 폭: 높이 달린 간판일수록 바닥에서 멀어 더 흐리다. 세로로 더 길게 번진다
  vec3 C = vec3(aA.x, max(aA.y + position.y * (aB.y * 0.5 + bv), 0.02), aA.z) + vec3(n.z, 0.0, -n.x) * position.x * (aB.x * 0.5 + bu); float s = ey / (ey + C.y);
  vP = vec3(mix(cameraPosition.x, C.x, s), ${MIR.y.toFixed(3)}, mix(cameraPosition.z, C.z, s)); vS = vec4(aB.xy * 0.5, bu, bv); vR = aA;
  vK = aC.rgb * aC.a * uAmt * on * smoothstep(${MIR.far.toFixed(1)}, ${(MIR.far * 0.6).toFixed(1)}, D) * smoothstep(0.0, 1.5, dot(cameraPosition - aA.xyz, n));
  gl_Position = dot(vK, vec3(1.0)) < 0.01 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * viewMatrix * vec4(vP, 1.0);
}`,
  fragmentShader: `uniform float uTime; varying vec3 vP; varying vec4 vS, vR; varying vec3 vK;
float gH(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float gN(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(gH(i), gH(i + vec2(1.0, 0.0)), f.x), mix(gH(i + vec2(0.0, 1.0)), gH(i + vec2(1.0, 1.0)), f.x), f.y); }
void main() {
  vec3 V = vP - cameraPosition; float ey = -V.y, L = length(V), n1 = gN(vP.xz * 6.1), n2 = gN(vP.xz * 17.0 + uTime * 0.6);
  float pud = smoothstep(0.52, 0.62, gN(vP.xz * 0.13) * 0.65 + gN(vP.xz * 0.83 + 7.0) * 0.35);   // weather.js 바닥의 물웅덩이와 같은 무늬
  vec2 n = vec2(sin(vR.w), cos(vR.w)); float k0 = dot(vR.xz - cameraPosition.xz, n) / min(dot(V.xz, n), -1e-4); vec2 d = V.xz + vec2(-V.z, V.x) / L * ((n1 - 0.5) * 0.5 + (n2 - 0.5) * 0.35) * (1.0 - 0.8 * pud) / max(k0, 1.0);   // 바닥 요철이 시선을 옆으로 조금씩 흔든다
  float k = dot(vR.xz - cameraPosition.xz, n) / min(dot(d, n), -1e-4); if (k < 1.0) discard; vec2 H = cameraPosition.xz + d * k - vR.xz; float X = abs(dot(H, vec2(n.y, -n.x))), Y = ey * (k - 1.0) - vR.y;
  float sh = 1.0 - 0.4 * pud, bu = vS.z * sh, bv = vS.w * sh, a = (1.0 - smoothstep(vS.x - bu, vS.x + bu, X)) * (1.0 - smoothstep(vS.y - bv * 0.6, vS.y + bv, abs(Y)));
  float F = 0.05 + 0.95 * pow(1.0 - ey / L, 3.0), br = mix(0.55 + 0.45 * smoothstep(0.25, 0.8, n1 * 0.5 + n2 * 0.5), 1.0, pud); a *= F * br * (0.62 + 0.75 * pud) * vS.y / (vS.y + bv * 0.7);
  if (a < 0.003) discard; gl_FragColor = vec4(vK * a, 1.0);
}` })); mirror.name = 'signMirror'; mirror.frustumCulled = false; mirror.visible = false; mirror.renderOrder = 929; mirror.userData.noShadow = true; mirror.matrixAutoUpdate = false; scene.add(mirror);
function mirrorFill(M) { const n = Math.min(MIR.max, M.length); for (let i = 0; i < n; i++) { const m = M[i]; mA.set([m[0], m[1], m[2], m[3]], i * 4); mB.set([m[4], m[5], m[6], m[7]], i * 4); mC.set([m[8], m[9], m[10], m[11]], i * 4); } mirGeo.instanceCount = n; for (const k of ['aA', 'aB', 'aC']) mirGeo.attributes[k].needsUpdate = true; }
