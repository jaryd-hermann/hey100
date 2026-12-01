// Writes web/landing/template.html back into the Claude Design bundle at web/public/landing.html.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const bundlePath = join(here, '../public/landing.html');
const template = readFileSync(join(here, 'template.html'), 'utf8');
const bundle = readFileSync(bundlePath, 'utf8');

const re = /(<script type="__bundler\/template"[^>]*>)[\s\S]*?(<\/script>)/;
if (!re.test(bundle)) throw new Error('template script not found in landing.html');
const encoded = JSON.stringify(template).replace(/<\//g, '<\\/');
writeFileSync(bundlePath, bundle.replace(re, (_, open, close) => open + encoded + close));
console.log(`landing.html updated (${Math.round(template.length / 1024)} KB template)`);
