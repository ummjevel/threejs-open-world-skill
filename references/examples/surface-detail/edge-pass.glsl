// 출력 패스(OutputPass)에 끼우는 모서리 처리. 이미 있는 깊이 그림만 읽는다. 자바스크립트 쪽:
//   // 실제 물건의 모서리는 조금 둥글고 닳아서 밝고, 맞닿은 틈은 어둡다. 이미 있는 깊이 그림에서 이웃 네 점을 읽어 면이 꺾인 각(도)을 구하고, 35도보다 크게 꺾인 곳만 고친다(차체처럼 잘게 꺾인 면은 건드리지 않는다).
//   //   깊이 값은 1/거리에 비례하므로 평평한 면에서는 차이가 정확히 0 이다. 앞뒤 물건이 겹친 자리(깊이가 뚝 끊긴 곳)는 뺀다. '높음' 화질에서만 켠다(내장 그래픽에서 1 ms 남짓).
//   const ED = { tex: { value: null }, k: { value: new THREE.Vector4(1, 1, 0, 0.001) }, nf: { value: new THREE.Vector2(0.1, 1000) } }; export const EDGE = { up: 0.30, down: 0.22, r: 1.35, far: 26 };
//   HOOKS.late.push(() => { const rt = aoPass.enabled && getQuality().level > 1 && aoPass.beautyRenderTarget; ED.tex.value = rt ? rt.depthTexture : null; if (rt) ED.k.value.set(EDGE.r / rt.width, EDGE.r / rt.height, 1, 2 * Math.tan(camera.fov * Math.PI / 360) / rt.height * EDGE.r); else ED.k.value.z = 0; ED.nf.value.set(camera.near, camera.far); });
// 유니폼: tDepthE(깊이 그림, highp), uEd = (한 칸 u, 한 칸 v, 켜기, 한 칸의 실제 크기 ÷ 거리), uEdN = (near, far)
float edC( vec2 u, vec2 o, float c, float z ) { float a = texture2D( tDepthE, u + o ).x, b = texture2D( tDepthE, u - o ).x, k = z * z * ( uEdN.y - uEdN.x ) / ( uEdN.x * uEdN.y ), da = abs( a - c ) * k, db = abs( b - c ) * k, pz = z * uEd.w, sa = ( c - a ) * k / pz, sb = ( b - c ) * k / pz; return max( da, db ) > pz * 9.0 + 0.03 ? 0.0 : atan( sb - sa, 1.0 + sa * sb ); }
// main() 안, 색을 읽은 바로 뒤
if ( uEd.z > 0.5 ) { float dc = texture2D( tDepthE, vUv ).x, z = uEdN.x * uEdN.y / ( uEdN.y - dc * ( uEdN.y - uEdN.x ) ); if ( z < 26.0 ) { float ex = edC( vUv, vec2( uEd.x, 0.0 ), dc, z ), ey = edC( vUv, vec2( 0.0, uEd.y ), dc, z ), e = abs( ex ) > abs( ey ) ? ex : ey, f = 1.0 - smoothstep( 9.1, 26.0, z ); gl_FragColor.rgb *= 1.0 + f * ( 0.300 * smoothstep( 0.62, 1.35, e ) - 0.220 * smoothstep( 0.62, 1.35, - e ) ); } }
