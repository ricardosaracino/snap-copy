import {JSDOM} from 'jsdom';
import {createHash} from 'node:crypto';
import {readFile, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

const htmlFiles = ['index.html', 'index.csr.html'];
const javascriptTypes = new Set([
  '',
  'module',
  'application/ecmascript',
  'application/javascript',
  'application/x-ecmascript',
  'application/x-javascript',
  'text/ecmascript',
  'text/javascript',
  'text/javascript1.0',
  'text/javascript1.1',
  'text/javascript1.2',
  'text/javascript1.3',
  'text/javascript1.4',
  'text/javascript1.5',
  'text/jscript',
  'text/livescript',
  'text/x-ecmascript',
  'text/x-javascript',
]);

function elementsIn(root) {
  return [...root.querySelectorAll('*')].flatMap((element) =>
    element.localName === 'template' ? [element, ...elementsIn(element.content)] : [element],
  );
}

function inlineScripts(document, filename) {
  const scripts = [];

  for (const element of elementsIn(document)) {
    for (const attribute of element.attributes) {
      if (/^on/i.test(attribute.name)) {
        throw new Error(
          `${filename}: inline event handler ${attribute.name} is not CSP-compatible.`,
        );
      }
      // HTML parsing decodes entities; URL parsing also removes embedded tabs and newlines.
      if (/^[\u0000-\u0020]*javascript:/i.test(attribute.value.replace(/[\t\n\r]/g, ''))) {
        throw new Error(`${filename}: javascript: URL in ${attribute.name} is not CSP-compatible.`);
      }
    }

    if (element.localName !== 'script') {
      continue;
    }

    const type = (element.getAttribute('type') ?? '').trim().toLowerCase();
    if (type === 'importmap' || type === 'speculationrules') {
      throw new Error(`${filename}: ${type} scripts require a separate CSP strategy.`);
    }
    if (javascriptTypes.has(type) && !element.hasAttribute('src')) {
      if (element.namespaceURI !== 'http://www.w3.org/1999/xhtml') {
        throw new Error(`${filename}: only HTML script elements can be externalized.`);
      }
      if (element.hasAttribute('integrity')) {
        throw new Error(`${filename}: an inline script has an integrity attribute.`);
      }
      if (type !== 'module' && (element.hasAttribute('async') || element.hasAttribute('defer'))) {
        throw new Error(
          `${filename}: externalizing an async/defer inline script changes its timing.`,
        );
      }
      scripts.push(element);
    }
  }

  return scripts;
}

function externalizeHtml(html, filename, assets) {
  const dom = new JSDOM(html, {includeNodeLocations: true});
  let replacements;

  try {
    replacements = inlineScripts(dom.window.document, filename).map((script) => {
      const location = dom.nodeLocation(script);
      if (!location?.startTag || !location.endTag) {
        throw new Error(`${filename}: an inline script is missing its opening or closing tag.`);
      }

      const {startTag, endTag} = location;
      const contents = html.slice(startTag.endOffset, endTag.startOffset);
      const hash = createHash('sha256').update(contents, 'utf8').digest('hex');
      const assetName = `inline-${hash}.js`;
      assets.set(assetName, contents);

      // Patch only this script's source range. Reserializing the document can alter hydration HTML.
      const openingTag = html.slice(startTag.startOffset, startTag.endOffset - 1);
      const closingTag = html.slice(endTag.startOffset, endTag.endOffset);
      return {
        start: startTag.startOffset,
        end: endTag.endOffset,
        replacement: `${openingTag} src="${assetName}">${closingTag}`,
      };
    });
  } finally {
    dom.window.close();
  }

  let output = html;
  for (const {start, end, replacement} of replacements.sort((a, b) => b.start - a.start)) {
    output = output.slice(0, start) + replacement + output.slice(end);
  }

  const result = new JSDOM(output);
  try {
    if (inlineScripts(result.window.document, filename).length > 0) {
      throw new Error(`${filename}: executable inline scripts remain after extraction.`);
    }
  } finally {
    result.window.close();
  }

  return {filename, html: output, scriptCount: replacements.length};
}

export async function externalizeInlineScripts(browserDirectory) {
  const assets = new Map();
  const inputs = await Promise.all(
    htmlFiles.map(async (filename) => ({
      filename,
      html: await readFile(join(browserDirectory, filename), 'utf8'),
    })),
  );
  // Validate both entry points before writing anything, and write assets before their references.
  const outputs = inputs.map(({filename, html}) => externalizeHtml(html, filename, assets));
  await Promise.all(
    [...assets].map(([filename, contents]) =>
      writeFile(join(browserDirectory, filename), contents, 'utf8'),
    ),
  );
  await Promise.all(
    outputs.map(({filename, html}) => writeFile(join(browserDirectory, filename), html, 'utf8')),
  );

  return {
    scriptCount: outputs.reduce((count, output) => count + output.scriptCount, 0),
    assetCount: assets.size,
  };
}

if (import.meta.main) {
  const browserDirectory = fileURLToPath(new URL('../dist/snap-copy/browser/', import.meta.url));
  const {scriptCount, assetCount} = await externalizeInlineScripts(browserDirectory);
  console.log(
    `CSP: externalized ${scriptCount} inline scripts into ${assetCount} JavaScript files.`,
  );
}
