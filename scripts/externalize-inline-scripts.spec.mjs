import {JSDOM, requestInterceptor} from 'jsdom';
import assert from 'node:assert/strict';
import {mkdtemp, readdir, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {basename, dirname, join, resolve} from 'node:path';
import {afterEach, beforeEach, test} from 'node:test';
import {externalizeInlineScripts} from './externalize-inline-scripts.mjs';

let browserDirectory;
const shell = '<!doctype html><html><head><base href="/"></head><body></body></html>';

beforeEach(async () => {
  browserDirectory = await mkdtemp(join(tmpdir(), 'snap-copy-csp-'));
  await writeFile(join(browserDirectory, 'index.html'), shell);
  await writeFile(join(browserDirectory, 'index.csr.html'), shell);
});

afterEach(async () => {
  assert.equal(dirname(resolve(browserDirectory)), resolve(tmpdir()));
  assert.ok(basename(browserDirectory).startsWith('snap-copy-csp-'));
  await rm(browserDirectory, {recursive: true, force: true});
});

async function readOutput(filename = 'index.html') {
  return readFile(join(browserDirectory, filename), 'utf8');
}

async function assetNames() {
  return (await readdir(browserDirectory)).filter((filename) => filename.endsWith('.js')).sort();
}

test('extracts exact script bytes while preserving all surrounding markup and data blocks', async () => {
  const contents = '\r\nwindow.message = "Hello, 世界";\r\n';
  const openingTag = '<script type="text/javascript" id="ng-event-dispatch-contract">';
  const prefix = '<!DOCTYPE html>\r\n<html><head><base href="/"></head><body><!--nghm-->';
  const suffix = `</script><app-root ngh="0"><!--container--></app-root>
<script id="ng-state" type="application/json">{"value":"<script>"}</script>
<script type="application/ld+json">{"@type":"WebApplication"}</script>
<script src="main.js" type="module"></script></body></html>`;
  const html = prefix + openingTag + contents + suffix;
  await writeFile(join(browserDirectory, 'index.html'), html);

  await externalizeInlineScripts(browserDirectory);

  const [asset] = await assetNames();
  assert.match(asset, /^inline-[a-f0-9]{64}\.js$/);
  assert.equal(await readOutput(asset), contents);
  assert.equal(await readOutput(), prefix + openingTag.slice(0, -1) + ` src="${asset}">` + suffix);
  assert.equal(await readOutput('index.csr.html'), shell);
});

test('deduplicates shared scripts across both entry points and keeps processing idempotent', async () => {
  const html = shell.replace('</body>', '<script>window.shared = true;</script></body>');
  await writeFile(join(browserDirectory, 'index.html'), html);
  await writeFile(join(browserDirectory, 'index.csr.html'), html);

  await externalizeInlineScripts(browserDirectory);

  const assets = await assetNames();
  assert.equal(assets.length, 1);
  const firstOutput = await readOutput();
  assert.equal(firstOutput, await readOutput('index.csr.html'));
  await externalizeInlineScripts(browserDirectory);
  assert.equal(await readOutput(), firstOutput);
  assert.equal(await readOutput('index.csr.html'), firstOutput);
  assert.deepEqual(await assetNames(), assets);
});

test('changes the asset URL when script contents change', async () => {
  await writeFile(join(browserDirectory, 'index.html'), '<script>window.version = 1;</script>');
  await externalizeInlineScripts(browserDirectory);
  const firstOutput = await readOutput();
  await writeFile(join(browserDirectory, 'index.html'), '<script>window.version = 2;</script>');
  await externalizeInlineScripts(browserDirectory);

  assert.notEqual(await readOutput(), firstOutput);
  const assets = await assetNames();
  assert.equal(assets.length, 2);
  assert.deepEqual((await Promise.all(assets.map(readOutput))).sort(), [
    'window.version = 1;',
    'window.version = 2;',
  ]);
});

test('preserves script order and stylesheet activation', async () => {
  const html = `<!doctype html><html><head><base href="/"></head><body>
<script id="bootstrap">window.steps = ['bootstrap'];</script>
<script>window.steps.push('listening');</script>
<app-root></app-root><link data-beasties-media="all" media="print">
<script>window.steps.push(!!document.querySelector('app-root'));
document.querySelectorAll('link[data-beasties-media]').forEach(function(l){
l.media=l.getAttribute('data-beasties-media');l.removeAttribute('data-beasties-media')});</script>
</body></html>`;
  await writeFile(join(browserDirectory, 'index.html'), html);
  await externalizeInlineScripts(browserDirectory);

  const dom = new JSDOM(await readOutput(), {
    url: 'https://snap-copy.test/',
    runScripts: 'dangerously',
    resources: {
      interceptors: [
        requestInterceptor(
          async (request) =>
            new Response(
              await readFile(join(browserDirectory, basename(new URL(request.url).pathname))),
              {
                headers: {'Content-Type': 'text/javascript'},
              },
            ),
        ),
      ],
    },
  });
  try {
    await new Promise((resolve) => dom.window.addEventListener('load', resolve, {once: true}));
    assert.deepEqual([...dom.window.steps], ['bootstrap', 'listening', true]);
    assert.equal(dom.window.document.querySelector('link').media, 'all');
    assert.equal(dom.window.document.querySelector('[data-beasties-media]'), null);
    assert.equal(dom.window.document.querySelector('script').id, 'bootstrap');
    assert.equal(dom.window.document.querySelector('script[async], script[defer]'), null);
  } finally {
    dom.window.close();
  }
});

test('preserves executable script types and extracts scripts inside templates', async () => {
  const html = `<script type="application/javascript">window.classic = true;</script>
<script type="module">export const value = 1;</script>
<template><script>window.template = true;</script></template>`;
  await writeFile(join(browserDirectory, 'index.html'), html);
  await externalizeInlineScripts(browserDirectory);

  const dom = new JSDOM(await readOutput());
  try {
    const scripts = [...dom.window.document.scripts];
    assert.deepEqual(
      scripts.map((script) => script.type),
      ['application/javascript', 'module'],
    );
    scripts.push(dom.window.document.querySelector('template').content.querySelector('script'));
    for (const script of scripts) {
      assert.equal(script.textContent, '');
      assert.match(script.getAttribute('src'), /^inline-[a-f0-9]{64}\.js$/);
    }
    assert.equal((await assetNames()).length, 3);
  } finally {
    dom.window.close();
  }
});

for (const filename of ['index.html', 'index.csr.html']) {
  test(`fails without writing output when ${filename} is missing`, async () => {
    await rm(join(browserDirectory, filename));
    await assert.rejects(externalizeInlineScripts(browserDirectory), {code: 'ENOENT'});
    assert.deepEqual(await assetNames(), []);
  });
}

for (const [description, html, error] of [
  ['event handlers', '<link onload="this.media=\'all\'">', /inline event handler onload/],
  [
    'handlers inside templates',
    '<template><button ONCLICK="alert(1)"></button></template>',
    /onclick/,
  ],
  ['JavaScript URLs', '<a href="javascript:alert(1)">Link</a>', /javascript: URL/],
  [
    'encoded JavaScript URLs',
    '<a href="&#32;java&#9;script&#58;alert(1)">Link</a>',
    /javascript: URL/,
  ],
  ['import maps', '<script type="importmap">{"imports":{}}</script>', /importmap scripts/],
  ['speculation rules', '<script type="speculationrules">{}</script>', /speculationrules scripts/],
  ['async inline classics', '<script async>window.value = 1;</script>', /changes its timing/],
  ['defer inline classics', '<script defer>window.value = 1;</script>', /changes its timing/],
  ['inline integrity', '<script integrity="sha256-old">window.value = 1;</script>', /integrity/],
  ['unclosed scripts', '<script>window.value = 1;', /missing its opening or closing tag/],
]) {
  test(`rejects ${description} before changing either entry point`, async () => {
    const homepage = '<script>window.unchanged = true;</script>';
    await writeFile(join(browserDirectory, 'index.html'), homepage);
    await writeFile(join(browserDirectory, 'index.csr.html'), html);

    await assert.rejects(externalizeInlineScripts(browserDirectory), error);

    assert.equal(await readOutput(), homepage);
    assert.equal(await readOutput('index.csr.html'), html);
    assert.deepEqual(await assetNames(), []);
  });
}
