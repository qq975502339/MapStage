// 新闻/报告原文截图 + 关键词位置（画荧光笔用）。
//   node mapstage/runtime/sourcing/snap_news.mjs jobs.json [只截的id…]
// jobs.json：[{"id":"burn","url":"https://…","find":["$280 billion by 2030","$278 billion"],"off":140}]
//   要截正文中段：加 "to":"正文里的一句话"，页面滚到那句话离顶 off 像素（不写 to = 滚到标题）
// 输出：<jobs 同目录>/docs/<id>.png（1600×1000 视口、2 倍像素）和 docs/news.json：
//   {id:{url,title,h1:[x,y,w,h],hits:[{k,tag,rects:[[x,y,w,h],…]}]}}，坐标是网页 CSS 像素，折行的词会有多个框。
// 做法：拦广告和同意弹窗的域名 → 去掉所有 fixed/sticky 的大浮层 → 标题滚到离顶 off 像素 → 等字体 → 量 → 截。
// 先量后截、都在字体加载完以后，不然荧光笔和字会对不齐。页面被验证码拦住就别硬截：用核实过的文字自己排版，不放真实网站的标志和名字。
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { loadPlaywright } from '../lib/pw.mjs';

if (!process.argv[2]) {
  console.error('用法：node mapstage/runtime/sourcing/snap_news.mjs jobs.json [id...]');
  process.exit(1);
}

let chromium = null;
try {
  chromium = loadPlaywright().chromium;
} catch (err) {
  // 本机若未装 Node 版 Playwright，自动回退到 Python Playwright（Chrome channel）
  const pyCode = `
import json, pathlib, re, sys
from playwright.sync_api import sync_playwright
jobs_path = pathlib.Path(sys.argv[1]).resolve()
only = set(sys.argv[2:])
jobs = json.loads(jobs_path.read_text(encoding='utf-8'))
out_dir = jobs_path.parent / 'docs'
out_dir.mkdir(parents=True, exist_ok=True)
meta_path = out_dir / 'news.json'
out = json.loads(meta_path.read_text(encoding='utf-8')) if meta_path.exists() else {}
AD = re.compile(r'doubleclick|googlesyndication|googletagservices|iclick|adservice|adsystem|taboola|outbrain|criteo|pubmatic|rubicon|teads|innity|adnxs|smartadserver|onesignal|survey|admanager|prebid|consent|cookielaw|onetrust|privacy-mgmt|sp-prod|piano|tinypass')
STRIP = """() => { for (const e of document.querySelectorAll('body *')) { const cs = getComputedStyle(e); if ((cs.position === 'fixed' || cs.position === 'sticky') && e.getBoundingClientRect().height > 40) e.remove(); } document.documentElement.style.overflow = 'auto'; document.body.style.overflow = 'auto'; document.body.style.filter = 'none'; }"""
MEASURE = """({words, full}) => {
  const h = document.querySelector('h1'); const hr = h ? h.getBoundingClientRect() : null; const hits = [];
  const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); let n;
  const terms = [...new Set(words.filter(k => typeof k === 'string' && k))];
  while ((n = w.nextNode())) for (const k of terms) {
    let i = n.textContent.indexOf(k);
    while (i >= 0) {
      const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + k.length); const bb = r.getBoundingClientRect();
      if (bb.width > 0 && bb.top >= 0 && (full || bb.bottom <= innerHeight)) hits.push({k, tag: n.parentElement.tagName, rects: [...r.getClientRects()].map(q => [q.left, q.top, q.width, q.height].map(v => Math.round(v * 10) / 10))});
      i = n.textContent.indexOf(k, i + k.length);
    }
  }
  return {cssW: full ? Math.max(innerWidth, document.documentElement.scrollWidth) : innerWidth, cssH: full ? Math.max(innerHeight, document.documentElement.scrollHeight) : innerHeight, coords: 'css', full, h1: hr ? [hr.left, hr.top, hr.width, hr.height].map(Math.round) : null, h1text: h ? h.innerText : '', hits};
}"""
with sync_playwright() as pw:
    b = pw.chromium.launch(channel='chrome', headless=True)
    ctx = b.new_context(viewport={'width': 1600, 'height': 1000}, device_scale_factor=2, locale='zh-CN')
    ctx.route('**/*', lambda r: r.abort() if AD.search(r.request.url) else r.continue_())
    for j in jobs:
        if only and j['id'] not in only: continue
        p = ctx.new_page()
        try: p.goto(j['url'], wait_until='domcontentloaded', timeout=45000)
        except Exception as e: print(j['id'], '打不开', str(e).splitlines()[0])
        p.wait_for_timeout(4000)
        for _ in range(3):
            try: p.evaluate(STRIP)
            except Exception: pass
            p.wait_for_timeout(600)
        p.evaluate("""([o, to]) => { let el = document.querySelector('h1'); if (to) { const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode())) if (n.textContent.includes(to)) { el = n.parentElement; break; } } if (el) window.scrollTo(0, Math.max(0, el.getBoundingClientRect().top + scrollY - o)); }""", [j.get('off', 140), j.get('to')])
        p.evaluate("() => document.fonts.ready"); p.wait_for_timeout(1000)
        if j.get('full'): p.evaluate("() => window.scrollTo({top:0,left:0,behavior:'instant'})")
        info = p.evaluate(MEASURE, {'words': j.get('find', []), 'full': bool(j.get('full'))})
        p.screenshot(full_page=bool(j.get('full')), path=str(out_dir / (j['id'] + '.png')))
        title = p.title(); out[j['id']] = {'url': j['url'], 'title': title, **info}
        (out_dir / (j['id'] + '.png.boxes.json')).write_text(json.dumps(out[j['id']], ensure_ascii=False, indent=2), encoding='utf-8')
        print(j['id'], '|', (info.get('h1text') or title)[:80], '| 命中', len(info.get('hits', [])))
        p.close()
    b.close()
meta_path.write_text(json.dumps(out, ensure_ascii=False, indent=1), encoding='utf-8')
`;
  const res = spawnSync('python', ['-c', pyCode, ...process.argv.slice(2)], { stdio: 'inherit' });
  if (res.error || res.status !== 0) {
    console.error(err.message);
    process.exit(res.status || 1);
  }
  process.exit(0);
}
const jobsPath = path.resolve(process.argv[2]); const ONLY = process.argv.slice(3);
const jobs = JSON.parse(fs.readFileSync(jobsPath, 'utf8')); const outDir = path.join(path.dirname(jobsPath), 'docs');
fs.mkdirSync(outDir, {recursive: true});
const metaPath = path.join(outDir, 'news.json'); const out = fs.existsSync(metaPath) ? JSON.parse(fs.readFileSync(metaPath, 'utf8')) : {};
const AD = /doubleclick|googlesyndication|googletagservices|iclick|adservice|adsystem|taboola|outbrain|criteo|pubmatic|rubicon|teads|innity|adnxs|smartadserver|onesignal|survey|admanager|prebid|consent|cookielaw|onetrust|privacy-mgmt|sp-prod|piano|tinypass/;
const b = await chromium.launch();
const ctx = await b.newContext({viewport: {width: 1600, height: 1000}, deviceScaleFactor: 2, locale: 'zh-CN',
  userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36'});
await ctx.route('**/*', r => AD.test(new URL(r.request().url()).hostname) ? r.abort() : r.continue());
const strip = () => { for (const e of document.querySelectorAll('body *')) { const cs = getComputedStyle(e); if ((cs.position === 'fixed' || cs.position === 'sticky') && e.getBoundingClientRect().height > 40) e.remove(); }
  document.documentElement.style.overflow = 'auto'; document.body.style.overflow = 'auto'; document.body.style.filter = 'none'; };
for (const j of jobs) {
  if (ONLY.length && !ONLY.includes(j.id)) continue;
  if (j.id == null || !String(j.id).trim() || /[\\/]/.test(j.id)) throw Error('截图 id 需要一个文件名');
  const p = await ctx.newPage();
  try { await p.goto(j.url, {waitUntil: 'domcontentloaded', timeout: 45000}); } catch (e) { console.log(j.id, '打不开', e.message.split('\n')[0]); }
  await p.waitForTimeout(5000);
  for (let k = 0; k < 3; k++) { try { await p.evaluate(strip); } catch {} await p.waitForTimeout(800); }
  // 默认把标题滚到离顶 off 像素；写了 to（正文里的一句话）就滚到那句话（要证据在正文中段时用）
  await p.evaluate(([o, to]) => { let el = document.querySelector('h1');
    if (to) { const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode())) if (n.textContent.includes(to)) { el = n.parentElement; break; } }
    if (el) window.scrollTo(0, Math.max(0, el.getBoundingClientRect().top + scrollY - o)); }, [j.off ?? 140, j.to ?? null]);
  await p.evaluate(() => document.fonts.ready); await p.waitForTimeout(1500); try { await p.evaluate(strip); } catch {}
  if (j.full) await p.evaluate(() => window.scrollTo({top: 0, left: 0, behavior: 'instant'}));
  const info = await p.evaluate(({words, full}) => {
    const h = document.querySelector('h1'); const hr = h ? h.getBoundingClientRect() : null; const hits = [];
    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); let n;
    const terms = [...new Set(words.filter(k => typeof k === 'string' && k))];
    while ((n = w.nextNode())) for (const k of terms) {
      for (let i = n.textContent.indexOf(k); i >= 0; i = n.textContent.indexOf(k, i + k.length)) {
        const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + k.length); const bb = r.getBoundingClientRect();
        if (bb.width > 0 && bb.top >= 0 && (full || bb.bottom <= innerHeight)) hits.push({k, tag: n.parentElement.tagName, rects: [...r.getClientRects()].map(q => [q.left, q.top, q.width, q.height].map(v => Math.round(v * 10) / 10))});
      }
    }
    return {cssW: full ? Math.max(innerWidth, document.documentElement.scrollWidth) : innerWidth, cssH: full ? Math.max(innerHeight, document.documentElement.scrollHeight) : innerHeight, coords: 'css', full, h1: hr ? [hr.left, hr.top, hr.width, hr.height].map(Math.round) : null, h1text: h ? h.innerText : '', hits};
  }, {words: j.find ?? [], full: !!j.full});
  await p.screenshot({fullPage: !!j.full, path: path.join(outDir, `${j.id}.png`)});
  const title = await p.title(); out[j.id] = {url: j.url, title, ...info};
  fs.writeFileSync(path.join(outDir, j.id + '.png.boxes.json'), JSON.stringify(out[j.id], null, 2));
  const blocked = /验证|captcha|apolog|blocked|access denied/i.test(title + info.h1text);
  console.log(j.id, blocked ? '【可能被拦了，看截图】' : '', '|', (info.h1text || title).slice(0, 80), '| 命中', info.hits.length);
  await p.close();
}
fs.writeFileSync(metaPath, JSON.stringify(out, null, 1)); await b.close();
