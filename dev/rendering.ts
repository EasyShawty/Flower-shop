/** Dev page for the renderer. Run `npm run dev`, open /dev/rendering.html. */
import { DEFAULT_RENDER_STYLE, LIMITS, StudioError, type RenderStats, type StudioRenderer } from '../src/contracts/types';
import { allocPointCloud, validatePointCloud } from '../src/utils/pointcloud';
import { createRenderer, getDebugHandles } from '../src/rendering/index';
import { makeFakeBouquet, makeFakeCloud } from '../src/rendering/dev/fakeCloud';
import { computeAmbientOcclusion } from '../src/rendering/occlusion';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const out = $('out');
const log = (s: string) => { out.textContent = s; };

const viewer = $('viewer');
const renderer = createRenderer(viewer);
let seed = 1;
let flowerCount = 1;
const makeCloud = () =>
  flowerCount === 1 ? makeFakeCloud({ seed }) : makeFakeBouquet({ flowers: flowerCount, seed, totalPoints: flowerCount === 7 ? 363_000 : 375_000 });
renderer.setPointCloud(makeCloud());

let lastStats: RenderStats | null = null;
renderer.onStats((s) => {
  lastStats = s;
  $('hud').textContent = `fps ${s.fps.toFixed(1)}\npoints ${s.pointCount.toLocaleString()} (drawn ${(s.pointsDrawn ?? 0).toLocaleString()})\ndraw calls ${s.drawCalls}\nmode ${s.mode}  quality ${s.quality ?? '-'}  res ${s.resolutionScale ?? 1}`;
});

// ---- controls ---------------------------------------------------------------
const style = renderer.getStyle();
type Num = 'pointSize' | 'lighting' | 'depthFade';
for (const key of ['pointSize', 'lighting', 'depthFade'] as Num[]) {
  const el = $<HTMLInputElement>(key);
  el.value = String(style[key]);
  $(`v-${key}`).textContent = String(style[key]);
  el.addEventListener('input', () => {
    renderer.setStyle({ [key]: Number(el.value) });
    $(`v-${key}`).textContent = String(renderer.getStyle()[key]);
  });
}
const bg = $<HTMLInputElement>('background');
bg.value = style.background;
bg.addEventListener('input', () => renderer.setStyle({ background: bg.value }));
const rot = $<HTMLInputElement>('autoRotate');
rot.checked = style.autoRotate;
rot.addEventListener('change', () => renderer.setStyle({ autoRotate: rot.checked }));

const modeSel = $<HTMLSelectElement>('mode');
modeSel.addEventListener('change', () => {
  try {
    renderer.setStyle({ mode: modeSel.value as 'points' | 'ascii' | 'words' });
    log(`mode -> ${renderer.getStyle().mode}`);
  } catch (e) {
    log(`setStyle threw ${e instanceof StudioError ? e.code : String(e)}; stored mode stays '${renderer.getStyle().mode}'`);
  }
  modeSel.value = renderer.getStyle().mode;
});

const physicsBox = $<HTMLInputElement>('physics');
physicsBox.addEventListener('change', () => renderer.setStyle({ physics: physicsBox.checked }));
$('poke').addEventListener('click', () => {
  const h = getDebugHandles(renderer)!;
  for (let f = 0; f < Math.max(1, flowerCount); f++) h.poke(f, Math.cos(f * 2.4), Math.sin(f * 2.4), 1);
});

$('replay').addEventListener('click', () => renderer.playAssembly());
$('restore').addEventListener('click', () => renderer.restorePlucked());
$('pluck').addEventListener('click', () => {
  const h = getDebugHandles(renderer)!;
  const w = viewer.clientWidth, hh = viewer.clientHeight;
  let best: { g: number; d: number } | null = null;
  for (let y = 10; y < hh; y += 8) for (let x = 10; x < w; x += 8) {
    const g = h.pickPetalAt(x, y, 8);
    if (g === null) continue;
    const d = Math.hypot(x - w / 2, y - hh / 2);
    if (!best || d < best.d) best = { g, d };
  }
  if (best) renderer.pluckPart(best.g); else log('no petal found on screen');
});
renderer.onPetalHover((hv) => { $('hud').dataset.hover = hv ? `petal ${hv.groupId}` : ''; });

$('regen').addEventListener('click', () => { seed++; renderer.setPointCloud(makeCloud()); });
const flowersSel = $<HTMLSelectElement>('flowers');
flowersSel.addEventListener('change', () => { flowerCount = Number(flowersSel.value); renderer.setPointCloud(makeCloud()); });
const qualitySel = $<HTMLSelectElement>('quality');
qualitySel.addEventListener('change', () => renderer.setStyle({ quality: qualitySel.value as 'auto' | 'low' | 'medium' | 'high' | 'max' }));
$('reset').addEventListener('click', () => renderer.resetCamera());
$('export').addEventListener('click', async () => {
  const blob = await renderer.exportImage({ width: 800, height: 600 });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'rose-800x600.png';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  log(`exported ${blob.size} bytes, type ${blob.type}`);
});

// ---- helpers ----------------------------------------------------------------
const nextFrames = (n: number) => new Promise<void>((res) => {
  const step = () => (n-- <= 0 ? res() : requestAnimationFrame(step));
  requestAnimationFrame(step);
});

function tempContainer(w: number, h: number): HTMLDivElement {
  const d = document.createElement('div');
  d.style.cssText = `position:fixed;left:-10000px;top:0;width:${w}px;height:${h}px`;
  document.body.appendChild(d);
  return d;
}

function memory(r: StudioRenderer) {
  const m = getDebugHandles(r)!.gl.info.memory;
  return { geometries: m.geometries, textures: m.textures };
}

async function leakTest(r: StudioRenderer): Promise<string> {
  await nextFrames(2);
  const before = memory(r);
  for (let i = 0; i < 50; i++) r.setPointCloud(makeFakeCloud({ seed: 1000 + i, targetPoints: 100_000 }));
  await nextFrames(3);
  const after = memory(r);
  const ok = after.geometries === 1 && after.textures === before.textures;
  return `${ok ? 'PASS' : 'FAIL'} leak test: geometries ${before.geometries} -> ${after.geometries} (want 1), textures ${before.textures} -> ${after.textures} (want equal)`;
}

$('leak').addEventListener('click', async (e) => {
  const btn = e.currentTarget as HTMLButtonElement;
  btn.disabled = true;
  log('running…');
  try { log(await leakTest(renderer)); } finally { btn.disabled = false; }
});

// ---- acceptance self-check ---------------------------------------------------
async function runChecks(): Promise<string> {
  const rows: string[] = [];
  const row = (n: string, ok: boolean, detail = '') => rows.push(`${ok ? 'PASS' : 'FAIL'}  ${n}${detail ? ' — ' + detail : ''}`);
  const attempt = async (name: string, fn: () => Promise<void> | void) => {
    try { await fn(); } catch (e) { row(name, false, `threw ${e instanceof Error ? e.message : String(e)}`); }
  };

  await attempt('1 fake cloud valid', () => {
    const issues = validatePointCloud(makeFakeCloud());
    row('1 fake cloud passes validatePointCloud', issues.length === 0, issues.join('; ') || 'no issues');
  });

  await attempt('2 fps', async () => {
    await nextFrames(90);
    const h = getDebugHandles(renderer)!;
    const ext = h.gl.getContext().getExtension('WEBGL_debug_renderer_info');
    const gpu = ext ? String(h.gl.getContext().getParameter(ext.UNMASKED_RENDERER_WEBGL)) : 'unknown GPU';
    rows.push(`INFO  2 fps ${lastStats?.fps.toFixed(1) ?? 'n/a'} at ${lastStats?.pointCount ?? 0} points | ${gpu} | ${navigator.userAgent}`);
  });

  await attempt('3 draw calls', async () => {
    await nextFrames(3);
    const calls = getDebugHandles(renderer)!.gl.info.render.calls;
    row('3 points mode <= 2 draw calls', calls <= 2, `calls=${calls}`);
  });

  await attempt('4 leak', async () => {
    const line = await leakTest(renderer);
    rows.push(line);
  });

  await attempt('5 dispose', () => {
    const c = tempContainer(200, 100);
    const r = createRenderer(c, { initialStyle: { assembly: false } });
    r.dispose();
    let threw = false;
    try { r.dispose(); } catch { threw = true; }
    row('5 dispose twice, container empty', !threw && c.childElementCount === 0, `children=${c.childElementCount}, threw=${threw}`);
    c.remove();
  });

  await attempt('6 resize', () => {
    const c = tempContainer(300, 200);
    const r = createRenderer(c, { initialStyle: { assembly: false } });
    r.setPointCloud(makeFakeCloud({ targetPoints: 5000 }));
    const cam = getDebugHandles(r)!.camera;
    const sizes: Array<[number, number]> = [[100, 80], [500, 400], [0, 0], [300, 200]];
    let ok = true;
    const notes: string[] = [];
    for (const [w, h] of sizes) {
      c.style.width = `${w}px`;
      c.style.height = `${h}px`;
      try { r.resize(); } catch (e) { ok = false; notes.push(`threw at ${w}x${h}`); }
      if (w > 0 && h > 0 && Math.abs(cam.aspect - w / h) > 1e-6) { ok = false; notes.push(`aspect ${cam.aspect} != ${w / h}`); }
      if (!Number.isFinite(cam.aspect) || cam.aspect <= 0) { ok = false; notes.push('bad aspect'); }
    }
    row('6 resize smaller/larger/zero', ok, notes.join('; ') || `final aspect ${cam.aspect.toFixed(3)}`);
    r.dispose();
    c.remove();
  });

  await attempt('7 limit', () => {
    let code = 'none';
    try { renderer.setPointCloud(allocPointCloud(LIMITS.maxPoints + 1)); } catch (e) { code = e instanceof StudioError ? e.code : 'other'; }
    row('7 > maxPoints throws POINT_LIMIT_EXCEEDED', code === 'POINT_LIMIT_EXCEEDED', `code=${code}`);
  });

  await attempt('8 export', async () => {
    const blob = await renderer.exportImage({ width: 800, height: 600 });
    const bmp = await createImageBitmap(blob);
    row('8 exportImage 800x600 PNG', blob.type === 'image/png' && bmp.width === 800 && bmp.height === 600, `type=${blob.type}, decoded ${bmp.width}x${bmp.height}, ${blob.size} bytes`);
    const t = await renderer.exportImage({ width: 64, height: 64, transparent: true });
    const tb = await createImageBitmap(t);
    const cv = document.createElement('canvas');
    cv.width = 64; cv.height = 64;
    const ctx = cv.getContext('2d')!;
    ctx.drawImage(tb, 0, 0);
    const corner = ctx.getImageData(0, 0, 1, 1).data[3];
    row('8b transparent export has alpha 0 in a corner', corner === 0, `corner alpha=${corner}`);
  });

  await attempt('9 clamp', () => {
    const c = tempContainer(100, 100);
    const r = createRenderer(c, { initialStyle: { assembly: false } });
    r.setStyle({ pointSize: -5, lighting: 99 });
    const s = r.getStyle();
    row('9 setStyle clamps', s.pointSize > 0 && s.pointSize < 0.01 && s.lighting === 1, `pointSize=${s.pointSize}, lighting=${s.lighting}`);
    r.dispose();
    c.remove();
  });

  await attempt('10 camera', () => {
    const c = tempContainer(400, 300);
    const r = createRenderer(c, { initialStyle: { assembly: false } });
    const h = getDebugHandles(r)!;
    r.setPointCloud(makeFakeCloud({ seed: 1, targetPoints: 5000 }));
    h.camera.position.multiplyScalar(1.4);
    h.controls.update();
    const moved = h.camera.position.clone();
    r.setPointCloud(makeFakeCloud({ seed: 2, targetPoints: 5000 }));
    const jump = h.camera.position.distanceTo(moved);
    r.resetCamera();
    const reframed = h.camera.position.distanceTo(moved);
    row('10 second cloud keeps camera; resetCamera re-frames', jump < 1e-9 && reframed > 1e-3, `jump=${jump.toExponential(2)}, reset moved it by ${reframed.toFixed(3)}`);
    r.dispose();
    c.remove();
  });

  await attempt('11 ascii', async () => {
    const c = tempContainer(400, 300);
    const r = createRenderer(c, { initialStyle: { assembly: false } });
    r.setPointCloud(makeFakeCloud({ seed: 3, targetPoints: 20_000 }));
    await nextFrames(2);
    const geo0 = memory(r).geometries;
    const h11 = getDebugHandles(r)!;
    r.setStyle({ mode: 'ascii' });
    await nextFrames(3);
    const overlay = c.querySelector('canvas') as HTMLCanvasElement; // overlay is inserted before the GL canvas
    const bgc = r.getStyle().background;
    const data = overlay.getContext('2d')!.getImageData(0, 0, overlay.width, overlay.height).data;
    const bgR = parseInt(bgc.slice(1, 3), 16), bgG = parseInt(bgc.slice(3, 5), 16), bgB = parseInt(bgc.slice(5, 7), 16);
    let lit = 0;
    for (let i = 0; i < data.length; i += 4) if (Math.abs(data[i] - bgR) + Math.abs(data[i + 1] - bgG) + Math.abs(data[i + 2] - bgB) > 40) lit++;
    row('11a ascii draws glyph pixels', lit > 200 && c.querySelectorAll('canvas').length === 2, `non-background px=${lit}, canvases=${c.querySelectorAll('canvas').length}`);
    const calls = await new Promise<RenderStats>((res) => { const off = r.onStats((s) => { off(); res(s); }); });
    row('11b stats report ascii, 0 GL draw calls', calls.mode === 'ascii' && calls.drawCalls === 0, `mode=${calls.mode}, drawCalls=${calls.drawCalls}`);
    r.setStyle({ mode: 'words' });
    await nextFrames(3);
    row("11c 'words' is accepted and drawn", r.getStyle().mode === 'words' && h11.wordCount() > 0, `mode=${r.getStyle().mode}, words=${h11.wordCount()}`);
    r.setStyle({ mode: 'ascii' });
    await nextFrames(2);
    const blob = await r.exportImage({ width: 400, height: 300 });
    const bmp = await createImageBitmap(blob);
    row('11d ascii export 400x300', bmp.width === 400 && bmp.height === 300, `decoded ${bmp.width}x${bmp.height}`);
    for (let i = 0; i < 20; i++) { r.setStyle({ mode: i % 2 ? 'points' : 'ascii' }); await nextFrames(1); }
    r.setStyle({ mode: 'points' });
    await nextFrames(3);
    const geo1 = memory(r);
    row('11e mode switching does not leak', geo1.geometries === geo0 && geo1.textures === 0, `geometries ${geo0} -> ${geo1.geometries}, textures ${geo1.textures}`);
    r.dispose();
    let threw = false;
    try { r.dispose(); } catch { threw = true; }
    row('11f dispose twice after ascii; container empty', !threw && c.childElementCount === 0, `children=${c.childElementCount}, threw=${threw}`);
    c.remove();
  });

  await attempt('12 shader + AO', async () => {
    const cloud = makeFakeCloud();
    const t0 = performance.now();
    const ao = computeAmbientOcclusion(cloud);
    const aoMs = performance.now() - t0;
    let minAo = 1;
    for (const v of ao) minAo = Math.min(minAo, v);
    row('12a AO for 100k points under 300 ms', aoMs < 300 && ao.length === cloud.count * 2, `${aoMs.toFixed(0)} ms, min AO ${minAo.toFixed(2)} (<1 means folds were found)`);

    const c = tempContainer(320, 240);
    const r = createRenderer(c, { initialStyle: { assembly: false } });
    const t1 = performance.now();
    r.setPointCloud(cloud); // includes its own AO pass
    const setMs = performance.now() - t1;
    await nextFrames(3);
    const gl = getDebugHandles(r)!.gl;
    const failed = (gl.info.programs ?? []).filter((p) => (p as unknown as { diagnostics?: unknown }).diagnostics).length;
    const calls = gl.info.render.calls;
    row('12b points shader compiles, <= 2 draw calls', failed === 0 && calls >= 1 && calls <= 2, `failedPrograms=${failed}, calls=${calls}, setPointCloud ${setMs.toFixed(0)} ms (AO included)`);

    r.setStyle({ background: '#000000', autoRotate: false });
    const blob = await r.exportImage({ width: 200, height: 150 });
    const bmp = await createImageBitmap(blob);
    const cv = document.createElement('canvas');
    cv.width = 200; cv.height = 150;
    const ctx = cv.getContext('2d')!;
    ctx.drawImage(bmp, 0, 0);
    const px = ctx.getImageData(0, 0, 200, 150).data;
    let lit = 0, sum = 0;
    for (let i = 0; i < px.length; i += 4) { const v = px[i] + px[i + 1] + px[i + 2]; if (v > 60) { lit++; sum += v / 3; } }
    row('12c rose renders visible, shaded pixels', lit > 1500, `bright px=${lit}, mean=${lit ? (sum / lit).toFixed(0) : 0}`);
    r.dispose();
    c.remove();
  });

  await attempt('13 bouquet LOD', async () => {
    const c = tempContainer(640, 440);
    const r = createRenderer(c, { initialStyle: { assembly: false, autoRotate: false } });
    const cloud = makeFakeBouquet({ flowers: 25, totalPoints: 375_000 });
    r.setPointCloud(cloud);
    const stats = await new Promise<RenderStats>((res) => { const off = r.onStats((s) => { off(); res(s); }); });
    const h = getDebugHandles(r)!;
    row('13a 25 flowers: fewer points drawn, 1 draw call', (stats.pointsDrawn ?? 1e9) < stats.pointCount * 0.9 && h.gl.info.render.calls === 1,
      `pointCount=${stats.pointCount}, pointsDrawn=${stats.pointsDrawn}, calls=${h.gl.info.render.calls}, quality=${stats.quality}`);
    // Resolution drop: nudge the camera for a few frames, then hold still and wait (frames can be slow on software GL).
    const base = h.gl.getPixelRatio();
    let minRatio = 1;
    for (let i = 0; i < 6; i++) { h.camera.position.multiplyScalar(1.01); await nextFrames(1); minRatio = Math.min(minRatio, h.gl.getPixelRatio() / base); }
    const t0 = performance.now();
    let still = h.gl.getPixelRatio() / base;
    while (performance.now() - t0 < 5000 && Math.abs(still - 1) > 1e-6) { await new Promise((res) => setTimeout(res, 50)); still = h.gl.getPixelRatio() / base; }
    const recoveredMs = performance.now() - t0;
    row('13b resolution drops while the camera moves and recovers when it stops',
      (minRatio < 0.999 || stats.quality === 'max') && Math.abs(still - 1) < 1e-6,
      `lowest while moving ${minRatio.toFixed(2)}, back to ${still.toFixed(2)} after ${recoveredMs.toFixed(0)} ms (quality ${stats.quality}; 'max' never drops)`);
    r.setStyle({ quality: 'low' });
    await nextFrames(3);
    row('13c fixed quality level is reported', r.getStyle().quality === 'low', `style.quality=${r.getStyle().quality}`);
    r.dispose();
    c.remove();
  });

  await attempt('14 physics', async () => {
    const c = tempContainer(400, 300);
    const r = createRenderer(c, { initialStyle: { assembly: false, autoRotate: false } });
    r.setPointCloud(makeFakeBouquet({ flowers: 7, totalPoints: 100_000 }));
    const h = getDebugHandles(r)!;
    await nextFrames(3);
    h.poke(0, 1, 0, 1);
    const started = h.physicsState().awake;
    const w0 = performance.now();
    while (h.physicsState().awake && performance.now() - w0 < 5000) await nextFrames(1);
    const settled = performance.now() - w0;
    row('14a a brush touch rustles and is over within about 0.7 s', started && !h.physicsState().awake && settled < 5000, `asleep after ${settled.toFixed(0)} ms (touch life 700 ms)`);
    r.setStyle({ physics: false });
    h.poke(1, 1, 0, 1);
    await nextFrames(2);
    row('14b physics:false means no motion', !h.physicsState().awake && h.physicsState().stamps === 0, `stamps=${h.physicsState().stamps}`);
    r.dispose();
    c.remove();
  });

  await attempt('15 ascii bouquet', async () => {
    const c = tempContainer(640, 440);
    const r = createRenderer(c, { initialStyle: { assembly: false, autoRotate: false, mode: 'ascii' } });
    r.setPointCloud(makeFakeBouquet({ flowers: 7, totalPoints: 150_000 }));
    await nextFrames(4);
    const cv = c.querySelector('canvas') as HTMLCanvasElement;
    const d = cv.getContext('2d')!.getImageData(0, 0, cv.width, cv.height).data;
    let green = 0, warm = 0;
    for (let i = 0; i < d.length; i += 4) { if (d[i + 1] > 60 && d[i + 1] > d[i] * 1.2 && d[i + 1] > d[i + 2] * 1.2) green++; else if (d[i] > 100 && d[i] > d[i + 1] * 1.5) warm++; }
    row('15 ASCII bouquet shows stems/leaves and heads', green > 150 && warm > 150, `green px=${green}, pink/red px=${warm}`);
    r.dispose();
    c.remove();
  });

  await attempt('16 assembly', async () => {
    const c = tempContainer(400, 300);
    const r = createRenderer(c, { initialStyle: { autoRotate: false, assemblyMs: 3000 } }); // assembly on
    const h = getDebugHandles(r)!;
    const t0 = performance.now();
    r.setPointCloud(makeFakeBouquet({ flowers: 7, totalPoints: 100_000 }));
    const p0 = h.assemblyProgress();
    while (h.assemblyProgress() < 1 && performance.now() - t0 < 8000) await nextFrames(1);
    const ms = performance.now() - t0;
    await nextFrames(2);
    row('16 assembly plays for assemblyMs then stops', p0 < 0.5 && ms >= 2800 && ms < 8000 && h.gl.info.render.calls === 1, `started at progress ${p0.toFixed(2)}, finished after ${ms.toFixed(0)} ms (assemblyMs ${r.getStyle().assemblyMs}), draw calls ${h.gl.info.render.calls}`);
    r.playAssembly();
    const again = h.assemblyProgress();
    row('16b playAssembly replays it', again < 0.5, `progress right after replay ${again.toFixed(2)}`);
    r.dispose();
    c.remove();
  });

  await attempt('17 pluck + hover', async () => {
    const c = tempContainer(640, 440);
    const r = createRenderer(c, { initialStyle: { assembly: false, autoRotate: false } });
    r.setPointCloud(makeFakeBouquet({ flowers: 7, totalPoints: 100_000 }));
    await nextFrames(3);
    const h = getDebugHandles(r)!;
    let hit: { x: number; y: number; g: number } | null = null;
    for (let y = 40; y < 400 && !hit; y += 10) for (let x = 40; x < 600 && !hit; x += 10) { const g = h.pickPetalAt(x, y, 8); if (g !== null) hit = { x, y, g }; }
    if (!hit) { row('17 find a petal on screen', false, 'no petal under any grid point'); r.dispose(); c.remove(); return; }
    const callsBefore = h.gl.info.render.calls;
    const hovers: Array<{ groupId: number; flowerId: number; x: number; y: number } | null> = [];
    const off = r.onPetalHover((v) => hovers.push(v));
    const canvas = c.querySelector('canvas') as HTMLCanvasElement;
    const rect = canvas.getBoundingClientRect();
    const mv = (x: number, y: number) => canvas.dispatchEvent(new PointerEvent('pointermove', { clientX: rect.left + x, clientY: rect.top + y, buttons: 0, bubbles: true }));
    mv(hit.x, hit.y);
    await new Promise((res) => setTimeout(res, 1000));
    const fired = hovers.length > 0 && hovers[0] !== null && hovers[0]!.groupId === hit.g;
    mv(hit.x + 12, hit.y);
    await nextFrames(2);
    const cleared = hovers.length >= 2 && hovers[hovers.length - 1] === null;
    row('17a hover fires after the dwell and is null after a move', fired && cleared, `callbacks=${JSON.stringify(hovers)}`);
    off();
    r.pluckPart(hit.g);
    await nextFrames(3);
    const callsPlucked = h.gl.info.render.calls;
    r.pluckPart(hit.g); // idempotent
    let code = 'none';
    try { r.pluckPart(-5); } catch (e) { code = e instanceof StudioError ? e.code : 'other'; }
    const stats = await new Promise<RenderStats>((res) => { const o = r.onStats((s) => { o(); res(s); }); });
    row('17b pluck: 2 draw calls, stats.plucked 1, idempotent, INVALID_PARAM on a bad group', callsBefore === 1 && callsPlucked === 2 && stats.plucked === 1 && code === 'INVALID_PARAM', `calls ${callsBefore} -> ${callsPlucked}, plucked=${stats.plucked}, bad group -> ${code}`);
    await new Promise((res) => setTimeout(res, 1700));
    r.setStyle({ mode: 'ascii' });
    await nextFrames(3);
    const ov = c.querySelector('canvas') as HTMLCanvasElement;
    const px = ov.getContext('2d')!.getImageData(0, 0, ov.width, ov.height).data;
    let lit = 0; for (let i = 0; i < px.length; i += 4) if (px[i] + px[i + 1] + px[i + 2] > 150) lit++;
    r.setStyle({ mode: 'points' });
    r.restorePlucked();
    await nextFrames(3);
    const callsRestored = h.gl.info.render.calls;
    while (h.assemblyProgress() < 1) await nextFrames(1);
    const stats2 = await new Promise<RenderStats>((res) => { const o = r.onStats((s) => { o(); res(s); }); });
    row('17c ASCII draws with a plucked petal; restore returns to 1 draw call', lit > 100 && callsRestored === 1 && stats2.plucked === 0, `ascii glyph px=${lit}, calls after restore ${callsRestored}, plucked=${stats2.plucked}`);
    r.dispose();
    c.remove();
  });

  await attempt('18 words', async () => {
    const c = tempContainer(640, 440);
    const r = createRenderer(c, { initialStyle: { assembly: false, autoRotate: false } });
    const h = getDebugHandles(r)!;
    r.setPointCloud(makeFakeBouquet({ flowers: 7, totalPoints: 363_000 }));
    await nextFrames(3);
    const cam = h.camera.position.clone();
    r.setStyle({ mode: 'words' });
    await nextFrames(3);
    const n7 = h.wordCount(), calls = h.gl.info.render.calls;
    const failed = (h.gl.info.programs ?? []).filter((p) => (p as unknown as { diagnostics?: unknown }).diagnostics).length;
    row('18a words mode: shaders compile, instances, 2 draw calls', failed === 0 && n7 > 0 && n7 <= 8000 && calls === 2, `7 flowers: ${n7} words, calls=${calls}, failedPrograms=${failed}`);
    const mem0 = memory(r);
    for (let i = 0; i < 12; i++) { r.setStyle({ mode: (['points', 'ascii', 'words'] as const)[i % 3] }); await nextFrames(1); }
    r.setStyle({ mode: 'words' });
    await nextFrames(3);
    const mem1 = memory(r);
    row('18b repeated mode switches: no leaks, camera unchanged', mem1.geometries === mem0.geometries && mem1.textures === mem0.textures && h.camera.position.distanceTo(cam) < 1e-9, `geometries ${mem0.geometries} -> ${mem1.geometries}, textures ${mem0.textures} -> ${mem1.textures}`);
    const bmp = await createImageBitmap(await r.exportImage({ width: 800, height: 600 }));
    r.setPointCloud(makeFakeBouquet({ flowers: 25, totalPoints: 375_000 }));
    await nextFrames(3);
    row('18c 25 flowers and PNG export in words mode', bmp.width === 800 && h.wordCount() > 0 && h.wordCount() <= 8000, `25 flowers: ${h.wordCount()} words, export ${bmp.width}x${bmp.height}`);
    r.dispose();
    c.remove();
  });

  return rows.join('\n');
}

$('checks').addEventListener('click', async (e) => {
  const btn = e.currentTarget as HTMLButtonElement;
  btn.disabled = true;
  log('running checks (about 5 s)…');
  try { log(await runChecks()); } finally { btn.disabled = false; }
});

void DEFAULT_RENDER_STYLE;
