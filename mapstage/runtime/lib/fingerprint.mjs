import { sceneFingerprint } from '../../site/assets/story-fingerprint.mjs';
export { fingerprint } from '../../site/assets/story-fingerprint.mjs';

/** 取 story 与 preset 原文并算指纹；story 是相对站点根的路径（或完整 URL / data: URL）。 */
export async function storyFingerprint(base, story) {
  const root = String(base).replace(/\/$/, '');
  const storyUrl = /^(https?|data):/.test(story) ? story : root + '/' + story.replace(/^\//, '');
  const storyText = await (await fetch(storyUrl)).text();
  const parsed = JSON.parse(storyText);
  let presetText = '{}';
  if (parsed.preset) presetText = await (await fetch(new URL(parsed.preset, storyUrl))).text();
  return { hash: await sceneFingerprint(storyUrl, storyText, presetText), duration: parsed.duration, fps: parsed.fps || 30 };
}
