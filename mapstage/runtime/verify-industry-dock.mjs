// Local browser regression. Uses the production renderer with synthetic data only.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { mkdirSync } from 'node:fs';
import { chromium } from './lib/pw.mjs';
import Pack from '../tuner/assets/mapstage-pack.js';

const sides = {
  left: { head: '陆路', value: '18 天', bullets: ['口岸换装', '班次固定'] },
  right: { head: '海路', value: '32 天', bullets: ['港口装卸', '批量运输'] },
};
const items = [{ label: '北部港区', value: 72 }, { label: '东部港区', value: 42 }, { label: '南部港区', value: 29 }];
const cases = {
  note: { title: '转运条件', bullets: ['核对装卸能力', '比较班次和运输时间'] },
  'bar-chart': { title: '各港吞吐量（万吨）', items },
  compare: { title: '转运方式', ...sides },
  fact: { title: '新线试运行', stat: '18 天', text: '首批货物运抵目的地' },
  quote: { text: '关键环节是港口的装卸能力。', source: '模拟访谈' },
  treaty: { title: '试点安排', bullets: ['扩建仓库', '增加班次', '分流货物'] },
  versus: { title: '单程用时', ...sides },
  chain: { title: '三次交接', steps: ['矿山','选矿厂','码头','冶炼厂'].map(label => ({ label })) },
  verdict: { title: '交付提速', stat: '少用 14 天', text: '两条路线到达同一目的地' },
  newspile: { items: ['港区扩建启动','新航线开通','首批货物抵港'].map((head,i) => ({ head, source: '样报', date: '第' + (i+1) + '周' })) },
  share: { title: '水路运输占比', value: 68.5, segments: [{ label: '水路', value: 68.5 }, { label: '其他', value: 31.5 }] },
  rank: { title: '港区吞吐量排名', items },
  line: { title: '月度运量（万吨）', data: [30,44,46,37,52].map((value,i) => ({ label: (i+1)+'月', value })) },
  ask: { lines: ['新产线建在哪里？', '货物如何送达？'] },
  voices: { items: [{ who: '港口', text: '需要更多泊位' }, { who: '货主', text: '需要稳定的班次' }] },
  graph: { title: '供货关系', nodes: ['仓库','北港','南港'].map((label,i) => ({ id: 'n'+i, label, x: i ? 78 : 20, y: [50,25,75][i] })),
    edges: [{ from: 'n0', to: 'n1' }, { from: 'n0', to: 'n2' }] },
  wall: { cards: ['运费','产能','关税','交期'].map(word => ({ word })) },
  tree: { title: '生产网络', root: { label: '集团', children: [{ label: '材料公司' }, { label: '制造公司' }] } },
};
assert.deepEqual(Object.keys(cases).sort(), Pack.OVERLAY_KINDS.slice().sort());
const overlays = Object.entries(cases).map(([kind,spec],i) => ({ id: kind, kind, t0: i*4, t1: (i+1)*4, slot: 'dock', ...spec }));
const doc = '<svg xmlns="http://www.w3.org/2000/svg" width="720" height="360"><rect width="720" height="360" fill="#fff9ea"/><text x="80" y="100" font-size="34">运输季报 · 测试样张</text><text x="80" y="194" font-size="30">本季度水路运输占比为 68.5%</text></svg>';
const t0 = overlays.length * 4;
const media = [{ id: 'report', kind: 'doc', label: '模拟季报', credit: '测试样张', license: 'original', layout: 'dock',
  src: 'data:image/svg+xml,' + encodeURIComponent(doc), t0, t1: t0+4, imgSize: [720,360],
  highlights: [{ rect: [74,162,430,41], t0: t0+.3, t1: t0+3.9 }] }];
const pack = { id: 'dock', version: 1, layout: 'split', duration: t0+4, overlays, media, pip: { enabled: false } };
Pack.validatePack(pack);
const dir = fileURLToPath(new URL('../../out/industry-review/cards/', import.meta.url));
mkdirSync(dir, { recursive: true });
const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 720, height: 1280 } });
  await page.setContent('<body style="margin:0;background:#211e1a"><div id="stage" style="width:720px;height:1280px"></div></body>');
  await page.addScriptTag({ path: fileURLToPath(new URL('../tuner/assets/mapstage-pack.js', import.meta.url)) });
  await page.evaluate(pack => { window.player = window.MapStagePack.mount('stage', { pack }); }, pack);
  const errors = [];
  for (const [i, spec] of [...overlays,...media].entries()) {
    const checks = await page.evaluate(async spec => {
      const issues = [];
      await player.seek(spec.t0 + .15);
      const num = () => document.querySelector('.mp-sh-num').textContent;
      if (spec.kind === 'share' && num() !== '68.5%') issues.push('early share ' + num());
      await player.seek(spec.t0 + 3);
      const doc = spec.kind === 'doc';
      const el = [...document.querySelectorAll(doc ? '.mp-media-hl' : '.mp-ov')].find(e => e.getBoundingClientRect().height > 0);
      if (!el) return ['invisible'];
      const r = el.getBoundingClientRect();
      if (r.left < -1 || r.right > 721 || r.top < 793 || r.bottom > 1281 || r.width < 50) issues.push(JSON.stringify(r));
      if (!doc && !(Number(el.dataset.fit) >= .7)) issues.push('fit ' + el.dataset.fit);
      if (spec.kind === 'fact' && !el.innerText.includes(spec.text)) issues.push('missing fact text');
      if (spec.kind === 'chain' && !el.innerText.includes('→')) issues.push('wrong chain direction');
      if (spec.kind === 'newspile') {
        const cards = Array.from(el.querySelectorAll('.mp-np-card'), item => item.getBoundingClientRect());
        if (cards.some((card, i) => i && card.top < cards[i - 1].bottom)) issues.push('overlapping news');
      }
      if (doc) {
        const img = el.closest('.mp-media').querySelector('img');
        const stage = el.closest('.mp-media-stage').getBoundingClientRect();
        const scale = Math.min(stage.width / 720, stage.height / 360);
        const x = stage.left + (stage.width - 720 * scale) / 2 + 74 * scale;
        const y = stage.top + (stage.height - 360 * scale) / 2 + 162 * scale;
        if (Math.abs(r.left - x) > 2 || Math.abs(r.top - y) > 2 || Math.abs(r.width - 430 * scale) > 2)
          issues.push('misaligned highlighter ' + JSON.stringify({ r, stage }));
        if (!img.naturalWidth || getComputedStyle(el).opacity === '0') issues.push('missing image or pen');
      }
      if (spec.kind === 'share' && num() !== '68.5%') issues.push('final share ' + num());
      return issues;
    }, spec);
    errors.push(...checks.map(m => spec.kind + ' ' + m));
    await page.screenshot({ path: dir + String(i+1).padStart(2,'0') + '.jpg', quality: 94,
      clip: { x: 0, y: 794, width: 720, height: 486 } });
  }
  assert.deepEqual(errors, []);
  console.log('dock ok (' + overlays.length + ' kinds + doc)');
} finally {
  await browser.close();
}
