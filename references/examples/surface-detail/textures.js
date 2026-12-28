// 미리 굽는 그림 두 장. memo(이름, 만들기) 는 한 번만 만드는 함수, prng(씨앗) 은 0~1 난수, mk(크기) 는 [canvas, 2d] 를 준다.
// 얼룩 그림(256², 네 채널, 상하좌우가 이어진다): 바닥과 벽의 때를 화소마다 계산하지 않고 이 그림에서 읽는다. r 큰 얼룩(한 장에 4칸 + 24칸) · g 잔 때(15칸 + 58칸). 밉맵이 있어 먼 곳이 지글거리지 않는다
export const dirtMap = memo('dirt', () => { const N = 256, d = new Uint8Array(N * N * 4), R = prng(307), lat = n => Float32Array.from({ length: n * n }, () => R()), L = [4, 24, 15, 58].map(n => [n, lat(n)]), sm = t => t * t * (3 - 2 * t);
  const at = ([n, a], x, y) => { const u = x / N * n, v = y / N * n, i = Math.floor(u), j = Math.floor(v), f = sm(u - i), g = sm(v - j), q = (p, r) => a[(r % n) * n + p % n]; return (q(i, j) * (1 - f) + q(i + 1, j) * f) * (1 - g) + (q(i, j + 1) * (1 - f) + q(i + 1, j + 1) * f) * g; };
  for (let y = 0, p = 0; y < N; y++) for (let x = 0; x < N; x++, p += 4) { d[p] = (at(L[0], x, y) * 0.55 + at(L[1], x, y) * 0.45) * 255; d[p + 1] = (at(L[2], x, y) * 0.7 + at(L[3], x, y) * 0.3) * 255; d[p + 2] = d[p]; d[p + 3] = 255; }
  const t = new THREE.DataTexture(d, N, N); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true; return t; });

// 사무실 카펫 타일(50 cm, 결이 한 장씩 엇갈린다)
export const carpetMap = memo('carpet', () => { const N = 512, T = 4, R = prng(211), [c, g] = mk(N), q = N / T; for (let j = 0; j < T; j++) for (let i = 0; i < T; i++) { const v = 192 + R() * 30 | 0, h = (i + j) & 1; g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(i * q, j * q, q, q); for (let k = 0; k < 1500; k++) { const w = R() < 0.5, a = 0.03 + R() * 0.07, L = 4 + R() * 14, x = i * q + R() * q, y = j * q + R() * q; g.fillStyle = w ? `rgba(255,255,255,${a})` : `rgba(30,28,36,${a})`; g.fillRect(x, y, h ? Math.min(L, i * q + q - x) : 1.4, h ? 1.4 : Math.min(L, j * q + q - y)); } g.fillStyle = 'rgba(30,28,36,.20)'; g.fillRect(i * q, j * q, q, 1.6); g.fillRect(i * q, j * q, 1.6, q); } const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; });

// 가로등이 바닥에 만드는 빛 웅덩이. 실제 광원을 수백 개 두는 대신 밝은 무늬를 더해 그린다.
const POOLK = 22;   // 등불 자리의 밝기 배율
// 바닥에 떨어진 등불: 빛을 더하는 대신 바닥색에 (1 + 빛)을 곱한다 → 보도블록의 무늬와 젖어 어두워진 정도가 빛 속에서도 남는다(그냥 더하면 젖은 바닥이 납작한 노란 원이 된다)
export const poolMat = new THREE.MeshBasicMaterial({ map: radial, color: new THREE.Color(0xffd9a0).multiplyScalar(POOLK), transparent: true, opacity: 0, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.DstColorFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor, premultipliedAlpha: true, depthWrite: false, fog: false });
