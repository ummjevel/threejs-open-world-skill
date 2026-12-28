// FBX → 파이썬이 읽을 원시 덤프(geo/<코드>.json + .bin). 재질 종류별로 정점을 합치고(중복 제거) 뼈 번호를 공통 순서로 바꾼다.
import fs from 'fs';
const img = () => ({ addEventListener() {}, removeEventListener() {}, set src(v) {} }); globalThis.document = { createElementNS: img, createElement: img }; globalThis.window = globalThis; globalThis.self = globalThis;
const T = await import('./test/node_modules/three/build/three.module.js'); const { FBXLoader } = await import('./test/node_modules/three/examples/jsm/loaders/FBXLoader.js');
const kindOf = n => { n = n.toLowerCase(); return n.includes('glasses') ? 'glasses' : n.includes('opacity') ? 'hair' : n.includes('head') ? 'head' : n.includes('body') ? 'body' : 'x_' + n.split('_').slice(1).join('_'); };
const files = process.argv.slice(2).length ? process.argv.slice(2) : fs.readdirSync('fbx').map(f => f.slice(0, -4)); let names = null; const skel = {}; const rep = [];
const load = f => { const b = fs.readFileSync('fbx/' + f + '.fbx'), o = new FBXLoader().parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.length), ''); o.children.filter(c => c.isLight).forEach(c => o.remove(c)); let m; o.traverse(x => { if (x.isSkinnedMesh) m = x; }); return [o, m]; };
for (const f of files) {
  const [o, m] = load(f), g = m.geometry, mats = [].concat(m.material).map(x => x.name), code = mats[0].split('_')[0], fem = m.skeleton.bones.find(b => b.name === 'Bip01_L_UpperArm').position.x < 12, sex = fem ? 'f' : 'm';
  o.updateMatrixWorld(true);
  if (!names) { names = []; o.traverse(b => { if (b.isBone) names.push(b.name); }); }
  // 표준 뼈대: 성별마다 처음 읽은 것. 나머지는 차이를 잰다.
  const inv = {}; m.skeleton.bones.forEach((b, i) => { inv[b.name] = m.skeleton.boneInverses[i].toArray(); });
  if (!skel[sex]) { const nodes = []; o.traverse(b => { if (b.isBone) nodes.push([b.name, b.parent.isBone ? b.parent.name : null, b.position.toArray(), b.quaternion.toArray(), b.scale.toArray(), inv[b.name] || null]); });
    skel[sex] = { from: f, nodes, mesh: { pos: m.position.toArray(), quat: m.quaternion.toArray(), scale: m.scale.toArray(), bind: m.bindMatrix.toArray(), parent: m.parent === o ? null : m.parent.name }, order: m.skeleton.bones.map(b => b.name), root: [o.position.toArray(), o.quaternion.toArray(), o.scale.toArray()] }; }
  const S = skel[sex], by = Object.fromEntries(S.nodes.map(n => [n[0], n])); let dp = 0, dq = 0, di = 0, miss = [];
  o.traverse(b => { if (!b.isBone) return; const n = by[b.name]; if (!n) { miss.push(b.name); return; } dp = Math.max(dp, ...b.position.toArray().map((v, i) => Math.abs(v - n[2][i]))); const q = b.quaternion.toArray(), s = Math.sign(q.reduce((a, v, i) => a + v * n[3][i], 0)); dq = Math.max(dq, ...q.map((v, i) => Math.abs(v * s - n[3][i]))); if (inv[b.name] && n[5]) di = Math.max(di, ...inv[b.name].map((v, i) => Math.abs(v - n[5][i]))); });
  const dm = Math.max(...m.bindMatrix.toArray().map((v, i) => Math.abs(v - S.mesh.bind[i])), ...m.quaternion.toArray().map((v, i) => Math.abs(v - S.mesh.quat[i])), ...m.position.toArray().map((v, i) => Math.abs(v - S.mesh.pos[i])));
  const kinds = [...new Set(mats.map(kindOf))], parts = [], P = g.attributes.position, N = g.attributes.normal, U = g.attributes.uv, SI = g.attributes.skinIndex, SW = g.attributes.skinWeight, bufs = []; let off = 0;
  const bi = m.skeleton.bones.map(b => S.order.indexOf(b.name)); const add = a => { const b = Buffer.from(a.buffer, a.byteOffset, a.byteLength), r = off; bufs.push(b); off += b.length; return r; };
  for (const k of kinds) { const map = new Map(), idx = [], p = [], n = [], u = [], si = [], sw = [];
    for (const gr of g.groups) if (kindOf(mats[gr.materialIndex]) === k) for (let i = gr.start; i < gr.start + gr.count; i++) {
      const a = [P.getX(i), P.getY(i), P.getZ(i), N.getX(i), N.getY(i), N.getZ(i), U.getX(i), U.getY(i)], key = a.map(v => v.toFixed(4)).join(); let j = map.get(key);
      if (j === undefined) { j = map.size; map.set(key, j); p.push(a[0], a[1], a[2]); n.push(a[3], a[4], a[5]); u.push(a[6], a[7]); for (const c of ['X', 'Y', 'Z', 'W']) { const w = SW['get' + c](i), b = bi[SI['get' + c](i)]; si.push(w > 0 ? Math.max(b, 0) : 0); sw.push(w); if (w > 0 && b < 0) rep.push(code + ' 표준에 없는 뼈 사용'); } } idx.push(j); }
    parts.push({ k, nv: map.size, ni: idx.length, p: add(new Float32Array(p)), n: add(new Float32Array(n)), u: add(new Float32Array(u)), si: add(new Uint32Array(si)), sw: add(new Float32Array(sw)), idx: add(new Uint32Array(idx)) }); }
  fs.writeFileSync(`geo/${code}.bin`, Buffer.concat(bufs)); fs.writeFileSync(`geo/${code}.json`, JSON.stringify({ file: f, code, sex, parts, mats }));
  console.log(f.padEnd(24), code, sex, parts.map(q => `${q.k}:${q.nv}/${q.ni / 3}`).join(' '), `dpos ${dp.toFixed(4)} dquat ${dq.toFixed(5)} dinv ${di.toFixed(4)} dmesh ${dm.toFixed(5)}`, miss.join(','));
}
fs.writeFileSync('geo/skel.json', JSON.stringify(skel)); console.log([...new Set(rep)].join('\n'), 'order', skel.m.order.length, skel.f.order.length, JSON.stringify(skel.m.order) === JSON.stringify(skel.f.order));
