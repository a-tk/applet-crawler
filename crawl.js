#!/usr/bin/env node
// BFS-crawl the SkiStuntSim applet: download each .class, decompile it with
// Fernflower, then inspect its bytecode constant pool (via javap) to find
// referenced classes that are still in the default package (i.e. part of
// this same application, not the JDK), and queue those up too.

const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const BASE_URL = 'https://www.cs.ubc.ca/~van/sssjava/';
const FERNFLOWER = '/Users/andrekeys/git/fernflower/build/libs/fernflower.jar';
const DIR = __dirname;

const seed = ['GlshApplet', 'World', 'Artfig'];

const queued = new Set(seed);
const queue = [...seed];
const done = new Set();
const notFound = [];
const decompileErrors = [];

function fetchClass(name) {
  const url = BASE_URL + name + '.class';
  const dest = path.join(DIR, name + '.class');
  const res = spawnSync('curl', ['-sf', url], { encoding: 'buffer', maxBuffer: 1024 * 1024 * 50 });
  if (res.status !== 0) {
    return false;
  }
  fs.writeFileSync(dest, res.stdout);
  return true;
}

function decompile(name) {
  const classFile = path.join(DIR, name + '.class');
  const res = spawnSync('java', ['-jar', FERNFLOWER, classFile, DIR], { encoding: 'utf8' });
  if (res.status !== 0) {
    decompileErrors.push({ name, stderr: res.stderr, stdout: res.stdout });
  }
}

function referencedClasses(name) {
  const classFile = path.join(DIR, name + '.class');
  const res = spawnSync('javap', ['-v', '-p', classFile], { encoding: 'utf8', maxBuffer: 1024 * 1024 * 50 });
  if (res.status !== 0) {
    return [];
  }
  const out = res.stdout;
  const found = new Set();
  const re = /=\s*Class\s+#\d+\s*\/\/\s*(\S+)/g;
  let m;
  while ((m = re.exec(out)) !== null) {
    const token = m[1].replace(/^"|"$/g, ''); // javap quotes some tokens, e.g. "[F"
    if (token.includes('/')) continue; // has a package (java/*, javax/*, etc) -> not ours
    if (token.startsWith('[')) continue; // array descriptor
    if (token === name) continue;
    found.add(token);
  }
  return [...found];
}

while (queue.length > 0) {
  const name = queue.shift();
  if (done.has(name)) continue;
  done.add(name);

  process.stdout.write(`[${done.size}] ${name} ... `);

  const classFile = path.join(DIR, name + '.class');
  let haveClass = fs.existsSync(classFile);
  if (!haveClass) {
    haveClass = fetchClass(name);
  }
  if (!haveClass) {
    notFound.push(name);
    console.log('NOT FOUND');
    continue;
  }

  decompile(name);
  const refs = referencedClasses(name);
  let newCount = 0;
  for (const ref of refs) {
    if (!queued.has(ref)) {
      queued.add(ref);
      queue.push(ref);
      newCount++;
    }
  }
  console.log(`ok (${refs.length} refs, ${newCount} new)`);
}

fs.writeFileSync(path.join(DIR, 'not_found.txt'), notFound.join('\n') + (notFound.length ? '\n' : ''));

console.log('\n=== Summary ===');
console.log(`Classes processed: ${done.size}`);
console.log(`Not found (see not_found.txt): ${notFound.length}${notFound.length ? ' -> ' + notFound.join(', ') : ''}`);
if (decompileErrors.length) {
  console.log(`Decompile errors: ${decompileErrors.length} -> ${decompileErrors.map(e => e.name).join(', ')}`);
}
