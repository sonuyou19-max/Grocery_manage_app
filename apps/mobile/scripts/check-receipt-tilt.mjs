#!/usr/bin/env node
/**
 * Straightening a tilted receipt before it is read.
 *
 * On a tilted photo the price sits rows below its product, and the reader puts
 * real prices on the wrong products without anything looking wrong. This measures
 * drawn receipts whose tilt is known, and makes sure that a picture with nothing to
 * measure, or a tool that fails, leaves the shopper's own photo alone.
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import ts from 'typescript';

const LIB = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'lib');
const real = createRequire(import.meta.url);
const load = (file, stubs = {}) => {
  const { outputText } = ts.transpileModule(readFileSync(join(LIB, file), 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, esModuleInterop: true },
  });
  const module = { exports: {} };
  new Function('module', 'exports', 'require', outputText)(module, module.exports, (name) => {
    if (name in stubs) return stubs[name]();
    return real(name);
  });
  return module.exports;
};

let failures = 0;
const check = (what, ok, detail = '') => {
  if (!ok) failures += 1;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${ok || !detail ? '' : `\n  ${detail}`}`);
};

const tilt = load('receipt-tilt.ts');

/** A sheet of paper on a table, printed in rows, turned `degrees` clockwise. */
function receipt(degrees, { sideways = false, ink = 40, paper = 225, table = 70, rows = true, shade = false } = {}) {
  const [width, height] = [600, 800];
  const data = new Uint8Array(width * height);
  const turn = ((degrees + (sideways ? 90 : 0)) * Math.PI) / 180;
  const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
  let seed = 5;
  const noise = () => ((seed = (seed * 48271) % 2147483647) % 7) - 3;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const [dx, dy] = [x - width / 2, y - height / 2];
      const [u, v] = [dx * cos + dy * sin, dy * cos - dx * sin];
      let light = table;
      if (Math.abs(u) < 190 && Math.abs(v) < 280) {
        light = paper;
        const row = Math.floor((v + 280) / 16);
        const within = (v + 280) % 16;
        // A name on the left, a price on the right, letters with gaps between them.
        const name = u > -170 && u < -170 + 60 + ((row * 37) % 90);
        const price = u > 120 && u < 165;
        if (rows && within > 4 && within < 11 && (name || price) && Math.floor(u + 300) % 7 < 4) light = ink;
        if (shade) light *= 1 - (u + 190) / 700;
      }
      data[y * width + x] = Math.max(0, Math.min(255, light + noise()));
    }
  }
  return { data, width, height };
}

console.log('how far it leans');
for (const degrees of [-14, -7, -3, 4, 9, 13]) {
  const got = tilt.tiltOf(receipt(degrees));
  check(`${degrees} degrees is turned back`, Math.abs(got + degrees) <= 0.75, `turned by ${got}`);
}
check('level is left alone', tilt.tiltOf(receipt(0)) === 0);
check('...and so is almost level', tilt.tiltOf(receipt(0.75)) === 0);
for (const degrees of [-8, 6]) {
  const got = tilt.tiltOf(receipt(degrees, { sideways: true }));
  check(`lying on its side and ${degrees} degrees off`, Math.abs(got + degrees) <= 0.75, `turned by ${got}`);
}
check('faded print still counts', Math.abs(tilt.tiltOf(receipt(6, { ink: 200 })) + 6) <= 0.75);
check('...and print in a shadow', Math.abs(tilt.tiltOf(receipt(-6, { shade: true })) - 6) <= 0.75);

console.log('\nnothing to go by');
check('a blank sheet is not levelled by its edges', tilt.tiltOf(receipt(8, { rows: false })) === 0);
const speckle = { width: 600, height: 800, data: new Uint8Array(480_000) };
for (let i = 0, s = 9; i < speckle.data.length; i += 1) speckle.data[i] = 90 + ((s = (s * 48271) % 2147483647) % 120);
check('nor a photo of nothing', tilt.tiltOf(speckle) === 0);

console.log('\nthe photo that is sent');
const asked = [];
const tool = (small, level) => ({
  SaveFormat: { JPEG: 'jpeg' },
  manipulateAsync: async (uri, actions) => {
    asked.push([uri, actions[0] ? Object.keys(actions[0])[0] : 'none', actions[0]?.rotate]);
    if (actions[0]?.rotate != null) return level();
    if (uri === 'upright') return small();
    return { uri: 'upright', width: 1600, height: 2133, base64: 'UPRIGHT' };
  },
});
const send = async (small, level, turn = 5) => {
  asked.length = 0;
  const source = load('receipt-source.ts', {
    'expo-image-picker': () => ({}),
    'expo-image-manipulator': () => tool(small, level),
    '@/lib/receipt-capture': () => load('receipt-capture.ts'),
    '@/lib/receipt-tilt': () => ({
      MEASURED_EDGE: 800,
      tiltOfJpeg: (b) => { if (b !== 'SMALL') throw new Error('not a picture'); return turn; },
    }),
  });
  return source.fit('photo', 3000);
};
const small = () => ({ base64: 'SMALL' });
const level = () => ({ base64: 'LEVEL' });
check('a tilted one goes straightened', (await send(small, level)) === 'LEVEL');
check('...turned from the upright copy, not from the original', asked.some(([uri, what, by]) => uri === 'upright' && what === 'rotate' && by === 5));
check('a level one goes as it is', (await send(small, level, 0)) === 'UPRIGHT' && !asked.some(([, what]) => what === 'rotate'));
check('one that cannot be measured too', (await send(() => ({ base64: 'BROKEN' }), level)) === 'UPRIGHT');
check('...or cannot be turned', (await send(small, () => { throw new Error('no memory'); })) === 'UPRIGHT');
check('...or comes out too big to send', (await send(small, () => ({ base64: 'x'.repeat(1_900_001) }))) === 'UPRIGHT');

console.log(failures === 0 ? '\nALL PASS' : `\n${failures} FAILURE(S)`);
process.exit(failures === 0 ? 0 : 1);
