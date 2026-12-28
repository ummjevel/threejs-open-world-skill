// 건물 재질의 <color_fragment> 뒤에 끼우는 조각. 앞에서 준비할 것:
//   vRm = (color.a, 창 번호 난수, 법선 y) · color.a 는 유리면 그 창 안의 높이(0.06~0.94), 벽이면 비와 햇빛을 맞는 정도(0~1)
//   vBp = (금속성, 거칠기, 유리 표시) · vEm = 창의 발광색(불이 켜진 창만 > 0) · vWq.xy = 벽면의 (가로, 높이) m
//   uDirt = dirtMap() · uWet = 젖음 0~1 · wp = max(fwidth(vWq.x), fwidth(vWq.y)) · h21(vec2) = 0~1 난수
// 쓰는 곳: totalEmissiveRadiance += vEm * bRoom;  젖은 벽의 거칠기는 mix(거칠기, 0.28, bSpl * 0.7)
vec3 bRoom = vec3(1.0); float bWall = (1.0 - vBp.z) * step(abs(vRm.z), 0.5), bSpl = 0.0;
if (vBp.z > 0.5 && vBp.x > 0.3) {
  vec3 bWn = normalize((vec4(normalize(vNormal), 0.0) * viewMatrix).xyz), bRd = -normalize((vec4(vViewPosition, 0.0) * viewMatrix).xyz);
  // 유리: 맞은편 건물이 비친다(창마다 기울기가 조금 달라 윤곽이 어긋난다)
  vec2 tl = vec2(h21(vec2(vRm.y, 1.7)), h21(vec2(vRm.y, 5.3))) - 0.5; vec3 rr = reflect(bRd, normalize(bWn + vec3(bWn.z * tl.x, tl.y, -bWn.x * tl.x) * 0.05));
  float az = atan(rr.x, rr.z) * 5.0, sk = 0.16 + 0.34 * h21(vec2(floor(az), 2.0)), se = smoothstep(sk - 0.02, sk + 0.02, rr.y);
  diffuseColor.rgb *= mix(1.0, mix(0.52 + 0.16 * step(0.55, fract(rr.y * 16.0)) * step(0.25, fract(az * 5.0)), 1.0, se), smoothstep(0.3, 0.6, vBp.x));
  if (vEm.r > 0.01 && vRm.x < 0.99) {   // 불 켜진 방: 시선을 방 상자(깊이 4.2 m, 높이 2.9 m)까지 이어 천장·뒷벽·바닥 가운데 어디에 닿는지 구한다
    float dz = max(-dot(bRd, bWn), 0.1), dx = dot(bRd.xz, vec2(bWn.z, -bWn.x)), y = vRm.x * 2.9, tz = 4.2 / dz, ty = bRd.y > 0.0 ? (2.9 - y) / max(bRd.y, 1e-3) : y / max(-bRd.y, 1e-3), t = min(tz, ty), hx = vWq.x + dx * t, hd = dz * t, hy = y + bRd.y * t, rm = floor(vRm.y * 37.0), v = 0.0;
    if (tz <= ty) { float c = floor(hx / 1.35), q = h21(vec2(c, rm)); v = 0.5 + 0.12 * hy + (q > 0.55 && hy > 1.0 && hy < 1.9 && fract(hx / 1.35) > 0.2 ? (q - 0.75) * 0.9 : 0.0); v *= hy < 0.5 + 0.8 * h21(vec2(c, rm + 3.0)) ? 0.5 : 1.0; }
    else if (bRd.y > 0.0) { float lx = fract(hx / 2.4 + rm * 0.37), lz = fract(hd / 1.7); v = 0.62 + (lx > 0.12 && lx < 0.72 && lz > 0.35 && lz < 0.55 ? 1.55 : 0.0); } else v = 0.26;
    v *= 1.12 - 0.09 * hd; float x1 = vWq.x + dx * 0.9 / dz, y1 = y + bRd.y * 0.9 / dz, fq = h21(vec2(floor(x1 * 1.15), rm + 7.0)); if (y1 < 0.55 + 0.75 * fq * step(0.35, fq)) v *= 0.34;   // 창가의 책상·화분·의자 등받이
    float sh = h21(vec2(rm, 11.0)); if (sh < 0.34 && vRm.x > 0.25 + sh * 1.7) v = 0.62 + 0.16 * step(0.5, fract(vRm.x * 26.0)) * (1.0 - smoothstep(0.02, 0.07, wp));   // 내려온 블라인드
    bRoom = vec3(mix(v, 0.72, smoothstep(0.12, 0.45, wp)));
  }
} else if (bWall > 0.5) {
  // 벽: 밑동에 튄 흙물(높이 1 m 안팎, 위쪽 끝이 고르지 않다), 큰 얼룩, 젖으면 아래부터 어두워진다
  //   얼룩은 미리 구운 그림(textures.js dirtMap)에서 읽는다. 갈라지는 흐름 안이라 밉 단계를 직접 정한다(ld)
  float ld = log2(max(wp * 256.0, 1e-3)), big = textureLod(uDirt, vWq.xy * vec2(0.058, 0.043), ld - 4.2).r, lm = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11)), n = 0.5; diffuseColor.rgb *= 0.86 + 0.28 * smoothstep(0.25, 0.75, big);
  if (vWq.y < 3.4) {
  n = textureLod(uDirt, vWq.xy * vec2(0.113, 0.06), ld - 3.2).g; float opn = smoothstep(0.45, 0.9, vRm.x), he = 0.26 + 0.86 * textureLod(uDirt, vec2(vWq.x * 0.131, 0.37), ld - 3.0).r;
  bSpl = smoothstep(he, he * 0.12, vWq.y) * (0.72 + 0.5 * n); bSpl = clamp(bSpl + 0.55 * smoothstep(0.66, 0.74, textureLod(uDirt, vWq.xy * 1.27, ld + 0.3).g) * smoothstep(he * 1.7, he * 0.5, vWq.y) * (1.0 - smoothstep(0.012, 0.04, wp)), 0.0, 1.0) * step(-0.05, vWq.y) * opn;
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.40, 0.36, 0.31) * (0.20 + 0.74 * lm), bSpl * 0.6);
  float wt = uWet * opn * (0.35 + 0.65 * smoothstep(3.2, 0.2, vWq.y + (n - 0.5) * 2.4)); diffuseColor.rgb *= 1.0 - 0.42 * wt; bSpl = wt;
  } else { bSpl = uWet * 0.35; diffuseColor.rgb *= 1.0 - 0.42 * bSpl; }
  diffuseColor.rgb += vec3(0.020, 0.0195, 0.019) * (1.0 - smoothstep(0.0, 0.10, lm));   // 새까만 벽도 조금은 빛을 되돌린다
}
