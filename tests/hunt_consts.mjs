// data.js는 layout.js(지도)를 import하므로 Node 테스트용으로 튜닝 값만 다시 읽음
import fs from 'node:fs';
const src = fs.readFileSync(new URL('../js/hunt/data.js', import.meta.url), 'utf8');
const grab = name => { const m = new RegExp(`export const ${name} = (\\{[\\s\\S]*?\\n\\});`).exec(src); return Function('return ' + m[1])(); };
export const IT = grab('IT'), PLAYER_H = grab('PLAYER_H'), NOISE = grab('NOISE');
