// Regenerate only the embedded kernel: node examples/scripts/mobility-wasm.mjs
// Optional argument: temporary wabt package directory, for independent WAT compilation.
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const STRIDE = 65536 * 4 + 16;
const OUT = STRIDE * 6;
const load = (column) => `(v128.load (i32.add (local.get $p) (i32.const ${column * STRIDE})))`;
const splat = name => `(i32x4.splat (local.get $${name}))`;
const and = (a, b) => `(v128.and ${a} ${b})`;
const either = (a, b) => `(v128.or ${a} ${b})`;
const eq = (a, b) => `(i32x4.eq ${a} ${b})`;
const inc = (index, value = '(i32.const 1)') => `(call $add (i32.const ${index}) ${value})`;
const wat = `(module
 (memory (export "memory") 25 25)
 (func $add (param $index i32) (param $value i32) (local $addr i32)
  (local.set $addr (i32.add (i32.const ${OUT}) (i32.shl (local.get $index) (i32.const 2))))
  (i32.store (local.get $addr) (i32.add (i32.load (local.get $addr)) (local.get $value))))
 (func (export "run") (param $n i32) (param $zone i32) (param $from i32) (param $to i32)
  (param $period i32) (param $min i32) (param $max i32)
  (local $i i32) (local $p i32) (local $mask i32)
  (local $h v128) (local $o v128) (local $d v128) (local $f v128) (local $t v128) (local $m v128)
  (local $hour v128) (local $periods v128)
  (local $fare i32) (local $origin i32) (local $absolute i32)
  (memory.fill (i32.const ${OUT}) (i32.const 0) (i32.const ${458 * 4}))
  (i32.store (i32.const ${OUT + 16}) (i32.const -1))
  (block $done (loop $rows
   (br_if $done (i32.ge_u (local.get $i) (local.get $n)))
   (local.set $p (i32.shl (local.get $i) (i32.const 2)))
   ${['h', 'o', 'd', 'f', 't', 'm'].map((v, i) => `(local.set $${v} ${load(i)})`).join('\n')}
   ;; UTC hour modulo 24 using exact bounded integer-to-float division.
   (local.set $hour (i32x4.sub (local.get $h) (i32x4.mul
    (i32x4.trunc_sat_f32x4_u (f32x4.div (f32x4.convert_i32x4_u (local.get $h)) (f32x4.splat (f32.const 24))))
    (i32x4.splat (i32.const 24)))))
   (local.set $periods (v128.and (i32x4.ge_u (local.get $h) (i32x4.splat (i32.const 672))) (i32x4.splat (i32.const 1))))
   (local.set $mask (i32x4.bitmask
    ${[
      either(eq(splat('zone'), '(i32x4.splat (i32.const -1))'), eq('(local.get $o)', splat('zone'))),
      `(i32x4.ge_u (local.get $hour) ${splat('from')})`,
      `(i32x4.lt_u (local.get $hour) ${splat('to')})`,
      either(eq(splat('period'), '(i32x4.splat (i32.const -1))'), eq('(local.get $periods)', splat('period'))),
      `(i32x4.ge_u (local.get $m) ${splat('min')})`,
      `(i32x4.le_u (local.get $m) ${splat('max')})`,
    ].reduce(and)}))
   ${[0, 1, 2, 3].map(lane => {
     const extract = v => `(i32x4.extract_lane ${lane} (local.get $${v}))`;
     return `(if (i32.and (i32.lt_u (i32.add (local.get $i) (i32.const ${lane})) (local.get $n))
       (i32.ne (i32.and (local.get $mask) (i32.const ${1 << lane})) (i32.const 0))) (then
      (local.set $fare ${extract('f')}) (local.set $origin ${extract('o')}) (local.set $absolute ${extract('h')})
      ${inc(0)} ${inc(1, '(local.get $fare)')} ${inc(2, extract('t'))} ${inc(3, extract('m'))}
      (i32.store (i32.const ${OUT + 16}) (select (local.get $fare) (i32.load (i32.const ${OUT + 16}))
       (i32.lt_u (local.get $fare) (i32.load (i32.const ${OUT + 16})))))
      (i32.store (i32.const ${OUT + 20}) (select (local.get $fare) (i32.load (i32.const ${OUT + 20}))
       (i32.gt_u (local.get $fare) (i32.load (i32.const ${OUT + 20})))))
      (call $add (i32.add (i32.const 6) (local.get $origin)) (i32.const 1))
      (call $add (i32.add (i32.const 22) (i32.rem_u (local.get $absolute) (i32.const 168))) (i32.const 1))
      (call $add (i32.add (i32.const 190) (i32.add (i32.mul (local.get $origin) (i32.const 16)) ${extract('d')})) (i32.const 1))
      (call $add (i32.add (i32.const 446) (i32.div_u (local.get $fare) (i32.const 1000))) (i32.const 1))
      (call $add (i32.add (i32.const 456) ${extract('periods')}) (i32.const 1))
     ))`;
   }).join('\n')}
   (local.set $i (i32.add (local.get $i) (i32.const 4))) (br $rows)))))`;

// Small encoder for this module's folded WAT subset, avoiding a build dependency.
// WebAssembly.Module below validates the emitted instruction and section types.
function encode(source) {
  const uleb = n => { const out = []; do { const b = n & 127; n >>>= 7; out.push(b | (n ? 128 : 0)); } while (n); return out; };
  const sleb = n => { const out = []; let more; do { const b = n & 127; n >>= 7; more = !((n === 0 && !(b & 64)) || (n === -1 && (b & 64))); out.push(b | (more ? 128 : 0)); } while (more); return out; };
  const tokens = source.replace(/;;[^\n]*/g, '').match(/"[^"]*"|[^\s()]+|[()]/g);
  let cursor = 0;
  function parse() { const t = tokens[cursor++]; if (!t) throw new Error('Unclosed WAT expression'); if (t !== '(') return t; const a = []; while (tokens[cursor] !== ')') a.push(parse()); cursor++; return a; }
  const module = parse();
  const funcs = module.filter(n => Array.isArray(n) && n[0] === 'func');
  const names = new Map(funcs.map((f, i) => [f[1], i]));
  const types = { i32: 0x7f, v128: 0x7b };
  const scalar = { 'i32.add': 0x6a, 'i32.sub': 0x6b, 'i32.mul': 0x6c, 'i32.div_u': 0x6e,
    'i32.rem_u': 0x70, 'i32.and': 0x71, 'i32.shl': 0x74, 'i32.lt_u': 0x49,
    'i32.gt_u': 0x4b, 'i32.ge_u': 0x4f, 'i32.ne': 0x47, select: 0x1b };
  const simd = { 'i32x4.splat': 17, 'i32x4.extract_lane': 27, 'i32x4.eq': 55,
    'i32x4.lt_u': 58, 'i32x4.le_u': 62, 'i32x4.ge_u': 64, 'v128.and': 78,
    'v128.or': 80, 'i32x4.bitmask': 164, 'i32x4.sub': 177, 'i32x4.mul': 181,
    'f32x4.splat': 19, 'f32x4.div': 231, 'i32x4.trunc_sat_f32x4_u': 249,
    'f32x4.convert_i32x4_u': 251 };
  const signatures = [], bodies = [], exports = [];
  const str = s => [...uleb(s.length), ...Buffer.from(s)];
  funcs.forEach((f, fi) => {
    const params = f.filter(n => Array.isArray(n) && n[0] === 'param');
    const locals = f.filter(n => Array.isArray(n) && n[0] === 'local');
    const vars = new Map([...params, ...locals].map((n, i) => [n[1], i]));
    signatures.push([0x60, ...uleb(params.length), ...params.map(p => types[p[2]]), 0]);
    const exp = f.find(n => Array.isArray(n) && n[0] === 'export');
    if (exp) exports.push([...str(JSON.parse(exp[1])), 0, ...uleb(fi)]);
    function emit(node, labels = []) {
      const [op, ...args] = node;
      const children = () => args.filter(Array.isArray).flatMap(n => emit(n, labels));
      if (op === 'local.get') return [0x20, ...uleb(vars.get(args[0]))];
      if (op === 'local.set') return [...emit(args[1], labels), 0x21, ...uleb(vars.get(args[0]))];
      if (op === 'i32.const') return [0x41, ...sleb(Number(args[0]))];
      if (op === 'f32.const') { const b = Buffer.alloc(4); b.writeFloatLE(Number(args[0])); return [0x43, ...b]; }
      if (op === 'block' || op === 'loop') return [op === 'block' ? 2 : 3, 0x40,
        ...args.slice(1).flatMap(n => emit(n, [args[0], ...labels])), 0x0b];
      if (op === 'br' || op === 'br_if') return [...children(), op === 'br' ? 0x0c : 0x0d, ...uleb(labels.indexOf(args[0]))];
      if (op === 'if') return [...emit(args[0], labels), 4, 0x40,
        ...args[1].slice(1).flatMap(n => emit(n, [null, ...labels])), 0x0b];
      if (op === 'call') return [...children(), 0x10, ...uleb(names.get(args[0]))];
      if (op === 'memory.fill') return [...children(), 0xfc, 11, 0];
      if (op === 'i32.load' || op === 'i32.store') return [...children(), op === 'i32.load' ? 0x28 : 0x36, 2, 0];
      if (op === 'v128.load') return [...children(), 0xfd, 0, 4, 0];
      if (op in scalar) return [...children(), scalar[op]];
      if (op in simd) return [...children(), 0xfd, ...uleb(simd[op]), ...(op === 'i32x4.extract_lane' ? [Number(args[0])] : [])];
      throw new Error(`Unsupported WAT instruction: ${op}`);
    }
    const body = [...uleb(locals.length), ...locals.flatMap(l => [1, types[l[2]]]),
      ...f.filter(n => Array.isArray(n) && !['param', 'local', 'export'].includes(n[0])).flatMap(n => emit(n)), 0x0b];
    bodies.push([...uleb(body.length), ...body]);
  });
  const section = (id, content) => [id, ...uleb(content.length), ...content];
  return new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0,
    ...section(1, [...uleb(funcs.length), ...signatures.flat()]),
    ...section(3, [...uleb(funcs.length), ...funcs.flatMap((_, i) => uleb(i))]),
    ...section(5, [1, 1, 25, 25]),
    ...section(7, [exports.length + 1, ...str('memory'), 2, 0, ...exports.flat()]),
    ...section(10, [...uleb(bodies.length), ...bodies.flat()])]);
}
let buffer;
if (process.argv[2]) {
  const { default: factory } = await import(pathToFileURL(resolve(process.argv[2], 'index.js')).href);
  const wabt = await factory();
  const parsed = wabt.parseWat('mobility.wat', wat, { simd: true, bulk_memory: true });
  parsed.resolveNames(); parsed.validate();
  buffer = parsed.toBinary({ canonicalize_lebs: true }).buffer;
  parsed.destroy();
} else buffer = encode(wat);
new WebAssembly.Module(buffer);
const target = new URL('../mobility-wasm.ts', import.meta.url);
const source = await readFile(target, 'utf8');
await writeFile(target, source.replace(/const BINARY = new Uint8Array\(\[[\s\S]*?\]\);/, `const BINARY = new Uint8Array([${Array.from(buffer).join(',')}]);`));
console.log(`Embedded ${buffer.length} bytes; fixed memory 1638400 bytes.`);
