// node simplify.mjs <in.json> <out.bin> — meshoptimizer(MIT, npm i meshoptimizer)로 간략화. 입력: {pos:[...], idx:[...], attr:[...], stride, weights:[...], target, lock:[...]}
// 모듈 위치는 환경 변수 MESHOPT (예: /path/node_modules/meshoptimizer/index.js), 없으면 'meshoptimizer'
import { readFileSync, writeFileSync } from 'fs';
const { MeshoptSimplifier } = await import(process.env.MESHOPT || 'meshoptimizer');
await MeshoptSimplifier.ready;
const J = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const pos = new Float32Array(J.pos), idx = new Uint32Array(J.idx), attr = new Float32Array(J.attr);
const lock = J.lock ? new Uint8Array(J.lock) : null;
const [out, err] = MeshoptSimplifier.simplifyWithAttributes(idx, pos, 3, attr, J.stride, J.weights, lock, J.target, J.error || 1.0, J.flags || []);
writeFileSync(process.argv[3], Buffer.from(out.buffer, out.byteOffset, out.byteLength));
console.log('simplified', idx.length / 3, '->', out.length / 3, 'err', err.toFixed(5));
