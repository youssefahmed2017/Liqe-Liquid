// Inlines liqe.css and liqe.js into umake-design.html between the liqe markers.
// Run: node liqe-liquid/build.js
const fs = require('fs');
const path = require('path');
const dir = __dirname;
const pages = [path.join(dir, '..', 'umake-design.html'), path.join(dir, '..', 'liqe-app', 'index.html'), path.join(dir, '..', 'liqe-app', 'compare.html')];
const css = fs.readFileSync(path.join(dir, 'liqe.css'), 'utf8');
const js = fs.readFileSync(path.join(dir, 'liqe.js'), 'utf8');
function inject(src, tag, body) {
  const re = new RegExp(`/\\* liqe:${tag}:start \\*/[\\s\\S]*?/\\* liqe:${tag}:end \\*/`);
  if (!re.test(src)) throw new Error(`marker liqe:${tag} not found`);
  return src.replace(re, () => `/* liqe:${tag}:start */\n${body}\n/* liqe:${tag}:end */`);
}
for (const page of pages) {
  if (!fs.existsSync(page)) continue;
  let html = fs.readFileSync(page, 'utf8');
  html = inject(html, 'css', css);
  html = inject(html, 'js', js);
  fs.writeFileSync(page, html);
  console.log('Inlined Liqe-Liquid into', path.relative(path.join(dir, '..'), page));
}
