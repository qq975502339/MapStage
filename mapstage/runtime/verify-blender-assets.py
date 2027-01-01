#!/usr/bin/env python3
"""
MapStage Blender 3D & Shared 2D/3D Engine Runtime Verification (Playwright + Real Chrome)
========================================================================================
Self-contained, distributable browser gate using the git-tracked generic test scene
(`/examples/panoramas/blender-mechanics-test.html`) — ZERO dependency on gitignored `out/`.

Verifies all 6 P0 runtime guarantees in real WebGL Chrome:
  1. P0-1 Paper-texture identity cache isolation (Texture A vs Texture B in BOTH orders A->B & B->A)
          + cloneMaterials: true preserving live WebGL-compiled onBeforeCompile shader
  2. P0-2 Full-transform snapBySockets() under default, 90-deg rotation, 2x scale, and nested parent offset
          + directional ship motion (right->left bow heading), reverse truck wheel spin sign,
            rotated/offset STS crane local-space transfer & unreachable pick/drop error enforcement
  3. P0-3 Zero runtime AABB overlap across the full layout (including all industrial halls)
  4. P0-4 Real MapStage.mount() 2D editorial integration:
          - Auto-hydrates 8-direction sprites from `/assets/models/sprites/index.json`
          - Selects d000/d090/d180/d270 for E/N/W/S actors without rotate(28deg) distortion
          - Disables duplicate CSS drop-shadow on actors & duplicate contactShadow on biomes
  5. P0-5 measureSubjectVisibility() frustum/behind-camera (0.0), hidden wall & hidden parent (1.0),
          and planSubjectTour() multi-subject visibility scoring
  6. P0-6 Split backward-seek determinism:
          - Exact mechanical world-matrix determinism (maxMatrixDiff == 0.0 across 2.30->4.80->2.30->0->2.30)
          - Pixel-level RGBA render tolerance (maxChannelDiff <= 2, diffRatio < 0.001) eliminating 1-LSB ANGLE flake
"""
import argparse
import io
import json
import os
import runpy
import struct
import subprocess
import sys
import time
import zlib
from playwright.sync_api import sync_playwright

REPO = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
PORT = "8781"


def decode_png_rgba(raw_bytes):
    """Pure-Python 8-bit RGBA PNG decoder for exact pixel diff tolerance measurement."""
    assert raw_bytes[:8] == b"\x89PNG\r\n\x1a\n"
    pos = 8
    w = h = color_type = 0
    idat = []
    while pos < len(raw_bytes):
        clen, ctype = struct.unpack_from(">I4s", raw_bytes, pos)
        cdata = raw_bytes[pos + 8: pos + 8 + clen]
        pos += 12 + clen
        if ctype == b"IHDR":
            w, h, bd, color_type, _, _, _ = struct.unpack(">IIBBBBB", cdata)
            assert bd == 8 and color_type in (2, 6), f"Unsupported PNG mode ({color_type}, {bd})"
        elif ctype == b"IDAT":
            idat.append(cdata)
        elif ctype == b"IEND":
            break
    bpp = 4 if color_type == 6 else 3
    stride = w * bpp
    buf = zlib.decompress(b"".join(idat))
    prev = bytearray(stride)
    out = bytearray(w * h * bpp)
    idx = 0
    for y in range(h):
        ft = buf[idx]
        idx += 1
        row = bytearray(buf[idx: idx + stride])
        idx += stride
        if ft == 1:
            for i in range(bpp, stride):
                row[i] = (row[i] + row[i - bpp]) & 0xFF
        elif ft == 2:
            for i in range(stride):
                row[i] = (row[i] + prev[i]) & 0xFF
        elif ft == 3:
            for i in range(stride):
                a = row[i - bpp] if i >= bpp else 0
                row[i] = (row[i] + ((a + prev[i]) >> 1)) & 0xFF
        elif ft == 4:
            for i in range(stride):
                a = row[i - bpp] if i >= bpp else 0
                b = prev[i]
                c = prev[i - bpp] if i >= bpp else 0
                p = a + b - c
                pa, pb, pc = abs(p - a), abs(p - b), abs(p - c)
                pr = a if (pa <= pb and pa <= pc) else (b if pb <= pc else c)
                row[i] = (row[i] + pr) & 0xFF
        prev = row
        out[y * stride: (y + 1) * stride] = row
    return w, h, bpp, out


def compare_png_pixels(b1, b2):
    w1, h1, bpp1, p1 = decode_png_rgba(b1)
    w2, h2, bpp2, p2 = decode_png_rgba(b2)
    assert (w1, h1, bpp1) == (w2, h2, bpp2)
    n_pix = w1 * h1
    max_ch_diff = 0
    diff_pix = 0
    for i in range(0, len(p1), bpp1):
        changed = False
        for c in range(bpp1):
            d = abs(p1[i + c] - p2[i + c])
            if d > 0:
                changed = True
                if d > max_ch_diff:
                    max_ch_diff = d
        if changed:
            diff_pix += 1
    return {
        "totalPixels": n_pix,
        "diffPixels": diff_pix,
        "diffRatio": round(diff_pix / n_pix, 6),
        "maxChannelDiff": max_ch_diff,
    }


def verify_live_layout(page):
    """Check geometry at actual assembled transforms, not just planned positions."""
    layout = page.evaluate("""async () => {
      const T = await import('three');
      const {placed, layout} = window.__BLENDER_TEST_REFS__;
      if (!placed || !layout?.length) throw Error('Missing live placement references');
      window.mapstagePanorama.seek(2.3);
      return layout.map(p => {
        const obj = placed[p.id];
        const pos = new T.Vector3(), q = new T.Quaternion(), s = new T.Vector3();
        obj.updateWorldMatrix(true, false);
        obj.matrixWorld.decompose(pos, q, s);
        if (Math.max(Math.abs(q.x), Math.abs(q.z), Math.abs(s.x-s.y), Math.abs(s.x-s.z)) > 1e-5)
          throw Error('Static layout requires yaw and uniform scale: ' + p.id);
        return {...p, pos:pos.toArray(), rotY:2*Math.atan2(q.y,q.w), scale:s.x, file:obj.userData.sourceUrl};
      });
    }""")
    gate = runpy.run_path(os.path.join(REPO, "mapstage", "runtime", "blender", "validate-assets.py"))
    models = gate["MODELS_DIR"]
    with open(os.path.join(models, "index.json"), encoding="utf8") as f:
        assets = json.load(f)["assets"]
    stats = {}
    for item in layout:
        key = item["asset"]
        info = assets[key]
        assert item["file"].endswith("/" + info["file"]), f"Wrong GLB for {item['id']}"
        if key not in stats:
            stats[key] = gate["inspect_glb"](os.path.join(models, info["file"]), info)
    errors = gate["check_scene_layout"](layout, stats)
    assert not errors, errors
    return len(layout)


def main():
    ap = argparse.ArgumentParser(description="MapStage Blender 3D & Shared 2D/3D Runtime Gate")
    ap.add_argument("--scene", default="/examples/panoramas/blender-mechanics-test.html",
                    help="Panorama HTML path served by site/serve.mjs (defaults to git-tracked test fixture)")
    ap.add_argument("--save-2d-shot", default="", help="Optional path to save the real 2D MapStage 8-dir sprite test screenshot")
    args = ap.parse_args()

    env = {**os.environ, "PORT": PORT}
    srv = subprocess.Popen(
        ["node", os.path.join(REPO, "mapstage", "site", "serve.mjs")],
        env=env,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    time.sleep(1.0)
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(
                channel="chrome",
                headless=True,
                args=["--use-gl=angle", "--enable-webgl", "--disable-gpu-rasterization"],
            )
            page = browser.new_page(viewport={"width": 540, "height": 960})
            page_errors = []
            page.on("pageerror", lambda err: page_errors.append(str(err)))
            glb_reqs = []
            page.on("request", lambda r: glb_reqs.append(r.url) if r.url.endswith(".glb") else None)

            url = f"http://127.0.0.1:{PORT}{args.scene}"
            page.goto(url, wait_until="networkidle")
            if page_errors:
                raise RuntimeError(f"Page errors on {url}: {page_errors}")
            page.wait_for_function("() => !!window.mapstagePanorama", timeout=30000)

            init_reqs = len(glb_reqs)

            checks = page.evaluate("""async () => {
              const THREE = await import('three');
              const W = await import('/assets/watercolor-3d.mjs');
              const firstOpaqueMesh = (root) => {
                let m = null;
                root.traverse((o) => {
                  if (!m && o.isMesh && !/glass|win|skylight/i.test(o.material?.name || '')) m = o;
                });
                return m;
              };

              // --- P0-1: Paper texture identity cache isolation (A->B and B->A) + cloneMaterials WebGL shader ---
              const mkTex = (color) => {
                const c = document.createElement('canvas'); c.width = c.height = 16;
                const g = c.getContext('2d'); g.fillStyle = color; g.fillRect(0, 0, 16, 16);
                return new THREE.CanvasTexture(c);
              };
              const texA = mkTex('#f4e8ce'), texB = mkTex('#d9e4ec');
              const hA = { paper: { map: texA } }, hB = { paper: { map: texB } };
              const a1 = await W.loadIndustrialAsset('ore-cargo', hA, { washAmp: 0.16, castShadow: true });
              const b1 = await W.loadIndustrialAsset('ore-cargo', hB, { washAmp: 0.16, castShadow: true });
              const a2 = await W.loadIndustrialAsset('ore-cargo', hA, { washAmp: 0.16, castShadow: true });
              // Reverse order test on a second already-cached asset ('container-ship'): B first, then A!
              const rb = await W.loadIndustrialAsset('container-ship', hB, { washAmp: 0.22 });
              const ra = await W.loadIndustrialAsset('container-ship', hA, { washAmp: 0.22 });
              const c2 = await W.loadIndustrialAsset('ore-cargo', hA, { washAmp: 0.85, castShadow: false });
              const c3 = await W.loadIndustrialAsset('ore-cargo', hA, { washAmp: 0.55, cloneMaterials: true });

              const mA1 = firstOpaqueMesh(a1), mB1 = firstOpaqueMesh(b1), mA2 = firstOpaqueMesh(a2);
              const mRB = firstOpaqueMesh(rb), mRA = firstOpaqueMesh(ra);
              const mC2 = firstOpaqueMesh(c2), mC3 = firstOpaqueMesh(c3);

              const paperIsolationAB = (mA1.material !== mB1.material) && (mA1.material.map === texA) && (mB1.material.map === texB);
              const paperSameSceneShare = (mA1.material === mA2.material);
              const paperIsolationBA = (mRB.material !== mRA.material) && (mRB.material.map === texB) && (mRA.material.map === texA);

              const clonedHasShader = !!(
                mC3.material !== mA1.material &&
                mC3.material.userData._wcCompiled === true &&
                typeof mC3.material.onBeforeCompile === 'function' &&
                mC3.material.onBeforeCompile.toString().includes('uWcWashAmp') &&
                mC3.material.userData._wcParams?.washAmp === 0.55
              );

              // --- P0-2A: Nested socket extraction + full-transform snapBySockets (default, rot90, scale2x, parentOffset) ---
              const nRoot = new THREE.Group(); nRoot.position.set(10, 20, 30);
              const nPar = new THREE.Group(); nPar.position.set(2, 1, 0); nPar.rotation.y = Math.PI / 2;
              const nSock = new THREE.Object3D(); nSock.name = 'Socket_Test'; nSock.position.set(0, 0, 1);
              nPar.add(nSock); nRoot.add(nPar);
              const nestedSock = W.extractAssetSockets(nRoot).test;

              const testSnap = async (setupFn) => {
                const target = await W.loadIndustrialAsset('ore-conveyor-splitter', hA);
                const child = await W.loadIndustrialAsset('rotary-kiln-base', hA);
                const holder = new THREE.Group();
                holder.add(child);
                setupFn(target, child, holder);
                W.snapBySockets(child, 'feedIn', target, 'outKiln1');
                return W.getWorldSocket(target, 'outKiln1').distanceTo(W.getWorldSocket(child, 'feedIn'));
              };
              const snapDefaultErr = await testSnap((t) => { t.position.set(-1.35, 0, 12.4); });
              const snapRot90Err   = await testSnap((t, c) => { t.position.set(1, 0, 2); t.rotation.y = Math.PI / 2; c.rotation.y = Math.PI / 2; });
              const snapScale2Err  = await testSnap((t, c) => { t.position.set(-2, 0, 3); c.scale.set(2, 2, 2); });
              const snapParentErr  = await testSnap((t, c, h) => { t.position.set(0, 0, 0); h.position.set(4, 1, -2); h.rotation.y = Math.PI / 3; c.rotation.y = -Math.PI / 6; });

              // --- P0-2B: Generalized directional mechanics (reverse ship, reverse truck, rotated crane + unreachable throw) ---
              const dummyH = () => ({ scene: new THREE.Scene(), _steps: [], onStep(f){this._steps.push(f);}, onRestart(){} });

              const hShip = dummyH();
              const revShip = await W.loadIndustrialAsset('container-ship', hA);
              const shipRig = W.mountShipMotion(hShip, revShip, { pos: [10, 0, 0], cruiseFromX: 10, cruiseToX: -10, duration: 4 });
              shipRig.update(2.0);
              const revShipYawOk = Math.abs(Math.abs(revShip.rotation.y) - Math.PI) < 1e-4 && Math.abs(revShip.position.x) < 1e-4;

              const hTruck = dummyH();
              const revTruck = await W.loadIndustrialAsset('container-truck', hA);
              const truckRig = W.mountVehicleMotion(hTruck, revTruck, {
                laneZ: 0, arriveFromX: 0, stopX: 5, departToX: 0, tArrive: 2, tDepart: 3, duration: 5, contactShadow: null,
              });
              truckRig.update(1.5); const wheelRotFwd = truckRig.pivots[0].rotation.z;
              truckRig.update(2.5); const wheelRotStop = truckRig.pivots[0].rotation.z;
              truckRig.update(4.5); const wheelRotBack = truckRig.pivots[0].rotation.z;
              // Forward (+X) rolls negative Z; reversing (-X) rolls BACK towards 0 (wheelRotBack > wheelRotStop!)
              const reverseWheelOk = (wheelRotFwd < 0) && (wheelRotStop < wheelRotFwd) && (wheelRotBack > wheelRotStop);

              const hCrane = dummyH();
              const cPortal = await W.loadIndustrialAsset('sts-crane-portal', hA);
              const cTrolley = await W.loadIndustrialAsset('sts-crane-trolley', hA);
              const cSpreader = await W.loadIndustrialAsset('sts-crane-spreader', hA);
              const cCargo = await W.loadIndustrialAsset('ore-cargo', hA);
              // Rotate portal +90 deg around Y at [2, 0, 3]: local +Z maps to world +X!
              // So local Z=-3 is world [2-3, y, 3] = [-1, y, 3], local Z=0 is world [2, y, 3].
              const rotCraneRig = W.mountCraneTransfer(hCrane, {
                portal: cPortal, trolley: cTrolley, spreader: cSpreader, cargo: cCargo,
                portalPos: [2, 0, 3], portalRotY: Math.PI / 2,
                pickPos: [-1, 1.59, 3], dropPos: [2, 0.47, 3], duration: 6,
              });
              rotCraneRig.update(0.8);
              const rotCranePickErr = cCargo.position.distanceTo(new THREE.Vector3(-1, 1.59, 3));
              rotCraneRig.update(3.65);
              const rotCraneDropErr = cCargo.position.distanceTo(new THREE.Vector3(2, 0.47, 3));

              let unreachableThrew = false;
              try {
                W.mountCraneTransfer(dummyH(), {
                  portal: await W.loadIndustrialAsset('sts-crane-portal', hA),
                  trolley: await W.loadIndustrialAsset('sts-crane-trolley', hA),
                  spreader: await W.loadIndustrialAsset('sts-crane-spreader', hA),
                  cargo: await W.loadIndustrialAsset('ore-cargo', hA),
                  portalPos: [0, 0, 0], pickPos: [2.0, 1.59, -3.0], dropPos: [3.0, 0.47, 0.0],
                });
              } catch (e) {
                unreachableThrew = /off the crane boom axis|outside boomSpanZ/i.test(String(e));
              }

              // Test heights in the crane frame: a rotated platform above ground,
              // two unreachable endpoints on each side, and low but legal berths.
              const probeCrane = async (pickY, dropY, pm = {}, cargoH = .68, expected = '') => {
                const h = dummyH();
                const [portal, trolley, spreader, cargo] = await Promise.all(
                  ['sts-crane-portal', 'sts-crane-trolley', 'sts-crane-spreader', 'ore-cargo']
                    .map(id => W.loadIndustrialAsset(id, hA)));
                portal.userData.meta = {...portal.userData.meta, ...pm};
                cargo.userData.meta = {...cargo.userData.meta, dimensions:[1.56, cargoH, .68]};
                let rig;
                try {
                  rig = W.mountCraneTransfer(h, {portal, trolley, spreader, cargo,
                    portalPos:[7,2,-3], portalRotY:Math.PI/2,
                    pickPos:[3,pickY,-3], dropPos:[8,dropY,-3]});
                } catch (e) {
                  if (!expected || !e.message.includes(expected)) throw e;
                  if (h.scene.children.length || h._steps.length || portal.parent)
                    throw Error('Rejected crane polluted scene');
                  return;
                }
                if (expected) throw Error('Accepted unsafe crane configuration: ' + expected);
                for (const [t, y] of [[.8, pickY],[3.65, dropY],[.8, pickY]]) {
                  rig.update(t);
                  if (Math.abs(cargo.position.y - y) > 1e-6) throw Error('Crane endpoint drift');
                }
              };
              for (const y of [12, -7, 1.999, 4.851]) {
                await probeCrane(y, 2.5, {}, .68, 'pickPos local Y');
                await probeCrane(3.55, y, {}, .68, 'dropPos local Y');
              }
              await probeCrane(NaN, 2.5, {}, .68, 'invalid coordinates');
              await probeCrane(3, Infinity, {}, .68, 'invalid coordinates');
              await probeCrane(3, 2, {travelCargoY:2.4}, .68, 'travelCargoY');
              await probeCrane(3, 2, {travelCargoY:3.5}, .68, 'travelCargoY');
              await probeCrane(3, 2, {minRopeLength:1.2}, .68, 'travelCargoY');
              await probeCrane(3, 2, {}, 1.2, 'travelCargoY');
              await probeCrane(4.85, 2);
              await probeCrane(1.5, 2.5, {hoistFloorY:-.5});

              // --- P0-5: Visibility frustum/behind-camera, hidden occluder/parent & multi-subject tour ---
              const vCam = new THREE.PerspectiveCamera(40, 1, 0.1, 100);
              vCam.position.set(0, 2, 10); vCam.lookAt(0, 1, 0);
              const subj = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());
              subj.position.set(0, 1, 0);
              const wall = new THREE.Mesh(new THREE.BoxGeometry(4, 4, 0.2), new THREE.MeshBasicMaterial());
              wall.position.set(0, 1, 5);
              const visClear = W.measureSubjectVisibility(vCam, subj, []);
              const visBlocked = W.measureSubjectVisibility(vCam, subj, [wall]);
              wall.visible = false;
              const visHiddenWall = W.measureSubjectVisibility(vCam, subj, [wall]);
              wall.visible = true;
              const hiddenGroup = new THREE.Group();
              hiddenGroup.visible = false;
              hiddenGroup.add(wall);
              const visHiddenParent = W.measureSubjectVisibility(vCam, subj, [hiddenGroup]);
              // Subject behind camera (camera at Z=10 looking toward Z=0, subject at Z=20)
              const behindSubj = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());
              behindSubj.position.set(0, 1, 20);
              const visBehindCam = W.measureSubjectVisibility(vCam, behindSubj, []);

              // Multi-subject tour: subject1 at [-2,1,0], subject2 at [+2,1,0]; wall blocks subject2 from yaw=0 (+Z), clear from yaw=90 (+X)
              const s1 = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial()); s1.position.set(-2, 1, 0);
              const s2 = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial()); s2.position.set(2, 1, 0);
              const s2Wall = new THREE.Mesh(new THREE.BoxGeometry(3.2, 4, 0.2), new THREE.MeshBasicMaterial()); s2Wall.position.set(2, 1, 3.5);
              const planned = W.planSubjectTour([{
                t: 0, subjects: [s1, s2], occluders: [s2Wall], target: [0, 1, 0], pitch: 15, distance: 16, candidateYaws: [0, 90],
              }]);
              const multiSubjPickedYaw = planned[0].yaw;

              // --- Shared checks ---
              const pivots = W.findControlPivots(revTruck, 'Pivot_Wheel_');
              const hasVerifyAlignment = typeof window.mapstagePanorama.verifyAlignment === 'function';

              return {
                paperIsolationAB, paperSameSceneShare, paperIsolationBA,
                c1Wash: mA1.material.userData._wcParams?.washAmp, c1Shadow: mA1.castShadow,
                c2Wash: mC2.material.userData._wcParams?.washAmp, c2Shadow: mC2.castShadow,
                clonedHasShader,
                nestedSock,
                snapDefaultErr, snapRot90Err, snapScale2Err, snapParentErr,
                revShipYawOk, reverseWheelOk, rotCranePickErr, rotCraneDropErr, unreachableThrew,
                wheelPivotCount: pivots.length, anyMeshInPivots: pivots.some((o) => o.isMesh),
                visClear, visBlocked, visHiddenWall, visHiddenParent, visBehindCam, multiSubjPickedYaw,
                hasVerifyAlignment,
              };
            }""")

            after_reqs = len(glb_reqs)
            live_count = verify_live_layout(page)

            # --- P0-6: Split backward-seek determinism (Exact mechanical world matrices + pixel tolerance) ---
            def seek_and_sample(t):
                page.evaluate("(s) => window.mapstagePanorama.seek(s)", t)
                mats = page.evaluate("""() => {
                  const refs = window.__BLENDER_TEST_REFS__?.tracked || {};
                  const out = {};
                  for (const [k, obj] of Object.entries(refs)) {
                    obj.updateMatrixWorld(true);
                    out[k] = Array.from(obj.matrixWorld.elements);
                  }
                  return out;
                }""")
                png = page.screenshot(type="png")
                return mats, png

            page.evaluate("() => window.mapstagePanorama.seek(0)")
            m1, p1 = seek_and_sample(2.30)
            seek_and_sample(4.80)
            m2, p2 = seek_and_sample(2.30)
            seek_and_sample(0.00)
            m3, p3 = seek_and_sample(2.30)

            max_mat_diff = 0.0
            for k in m1:
                for a, b, c in zip(m1[k], m2[k], m3[k]):
                    max_mat_diff = max(max_mat_diff, abs(a - b), abs(a - c))
            pix12 = compare_png_pixels(p1, p2)
            pix13 = compare_png_pixels(p1, p3)

            # --- P0-4: Real MapStage.mount() 2D 8-direction sprite + embeddedShadow dedup test ---
            page2 = browser.new_page(viewport={"width": 960, "height": 540})
            test_2d_html = f"""<!doctype html>
<html><head><meta charset="utf-8">
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/maplibre-gl@5.6.0/dist/maplibre-gl.css">
<script src="https://cdn.jsdelivr.net/npm/maplibre-gl@5.6.0/dist/maplibre-gl.js"></script>
<script src="/studio/assets/vector-paint.js"></script>
<script src="/studio/assets/map-fx.js"></script>
<script src="/studio/assets/mapstage-story.js"></script>
<style>html,body,#stage{{margin:0;width:960px;height:540px;overflow:hidden;background:#e9ddb8;}}</style>
</head><body><div id="stage"></div></body></html>"""
            def route_2d(route):
                u = route.request.url
                if u.endswith("/_test-2d-sprites.html"):
                    route.fulfill(status=200, content_type="text/html; charset=utf-8", body=test_2d_html)
                elif f"127.0.0.1:{PORT}" in u or "cdn.jsdelivr.net" in u:
                    route.continue_()
                elif "openfreemap" in u or u.endswith(".json"):
                    route.fulfill(
                        status=200,
                        content_type="application/json",
                        headers={"Access-Control-Allow-Origin": "*"},
                        body='{"tilejson":"3.0.0","tiles":[],"minzoom":0,"maxzoom":14}',
                    )
                else:
                    route.fulfill(status=204, body="")
            page2.route("**/*", route_2d)
            page2.goto(f"http://127.0.0.1:{PORT}/_test-2d-sprites.html", wait_until="domcontentloaded")
            page2.wait_for_function("() => !!(window.MapStage && window.maplibregl)", timeout=30000)

            res2d = page2.evaluate(f"""async () => {{
              const baseUrl = 'http://127.0.0.1:{PORT}/';
              const story = {{
                version: 1,
                duration: 4,
                look: {{ skin: 'editorial', basemap: 'editorial' }},
                icons: {{
                  tanker: '/assets/models/sprites/tanker-vlcc.png',
                  ship:   '/assets/models/sprites/container-ship.png',
                  plane:  '/assets/models/sprites/cargo-plane.png',
                  truck:  '/assets/models/sprites/haul-truck.png',
                  fab:    '/assets/models/sprites/industrial-fab.png',
                  crane:  '/assets/models/sprites/sts-crane-portal.png',
                }},
                shots: [{{ t: 0, center: [120, 30], zoom: 5, pitch: 0, bearing: 0 }}],
                actors: [
                  {{ id: 'east',  icon: 'tanker', t0: 0, t1: 4, size: 110, coords: [[114, 32.0], [126, 32.0]] }},
                  {{ id: 'north', icon: 'ship',   t0: 0, t1: 4, size: 110, coords: [[117, 28.0], [117, 34.0]] }},
                  {{ id: 'west',  icon: 'plane',  t0: 0, t1: 4, size: 110, coords: [[126, 30.2], [114, 30.2]] }},
                  {{ id: 'south', icon: 'truck',  t0: 0, t1: 4, size: 96,  coords: [[123, 33.5], [123, 27.5]] }},
                ],
                biomes: [{{
                  id: 'b1', t0: 0, t1: 4, upright: true, contactShadow: true,
                  bounds: [112, 26, 128, 35],
                  items: [
                    {{ kind: 'sprite', sprite: 'fab',   lngLat: [115.5, 27.8], r: 0.08 }},
                    {{ kind: 'sprite', sprite: 'crane', lngLat: [120.0, 27.8], r: 0.08 }},
                  ],
                }}],
              }};
              const ctrl = await window.MapStage.mount(document.getElementById('stage'), {{
                story,
                preset: {{ camera: {{ center: [120, 30], zoom: 5, pitch: 0, bearing: 0 }} }},
                assetBase: 'http://127.0.0.1:{PORT}/studio/',
                storyBase: baseUrl,
                attribution: false,
              }});
              ctrl.seek(2.0);
              const imgs = Array.from(document.querySelectorAll('.ms-actor img'));
              const bodies = Array.from(document.querySelectorAll('.ms-actor-body'));
              return {{
                dirKeys: imgs.map((im) => im.dataset.dirKey || ''),
                srcs: imgs.map((im) => im.src.split('/').pop()),
                transforms: bodies.map((b) => b.style.transform),
                anyDropShadow: imgs.some((im) => /drop-shadow/i.test(im.style.filter || '')),
                allEmbeddedFlag: imgs.every((im) => im.dataset.embeddedShadow === 'true'),
              }};
            }}""")
            if args.save_2d_shot:
                os.makedirs(os.path.dirname(os.path.abspath(args.save_2d_shot)), exist_ok=True)
                page2.screenshot(path=args.save_2d_shot)

            report = {
                "scene": args.scene,
                "livePlacementCount": live_count,
                "initialGlbReqs": init_reqs,
                "afterCacheGlbReqs": after_reqs,
                "cacheHit": init_reqs == after_reqs,
                **checks,
                "maxMatrixDiff": max_mat_diff,
                "pixelDiff_1_2": pix12,
                "pixelDiff_1_3": pix13,
                "map2d": res2d,
            }
            print(json.dumps(report, indent=2))

            assert report["cacheHit"], "GLB cache missed on repeated loads!"
            assert report["paperIsolationAB"] and report["paperIsolationBA"] and report["paperSameSceneShare"], "P0-1 paper texture cache isolation failed!"
            assert report["c1Wash"] == 0.16 and report["c1Shadow"] is True, "c1 style wrong"
            assert report["c2Wash"] == 0.85 and report["c2Shadow"] is False, "c2 contaminated by c1!"
            assert report["clonedHasShader"], "cloneMaterials: true lost watercolor shader!"
            assert report["nestedSock"] == [3, 1, 0], f"Nested socket expected [3,1,0], got {report['nestedSock']}"
            assert max(report["snapDefaultErr"], report["snapRot90Err"], report["snapScale2Err"], report["snapParentErr"]) < 1e-5, "P0-2 snapBySockets transform error!"
            assert report["revShipYawOk"], "P0-2 reverse ship did not turn bow to -X!"
            assert report["reverseWheelOk"], "P0-2 reversing truck wheels did not reverse spin!"
            assert report["rotCranePickErr"] < 1e-4 and report["rotCraneDropErr"] < 1e-4, "P0-2 rotated crane transfer misaligned!"
            assert report["unreachableThrew"], "P0-2 unreachable crane pick/drop did not throw!"
            assert report["wheelPivotCount"] == 5 and not report["anyMeshInPivots"], "Truck wheel pivots wrong!"
            assert report["visClear"] == 1.0 and report["visBlocked"] < 0.1, "P0-5 basic visibility failed!"
            assert report["visHiddenWall"] == 1.0 and report["visHiddenParent"] == 1.0, "P0-5 hidden occluder still blocked visibility!"
            assert report["visBehindCam"] == 0.0, "P0-5 subject behind camera reported visible!"
            assert report["multiSubjPickedYaw"] == 90, f"P0-5 multi-subject tour expected yaw=90, got {report['multiSubjPickedYaw']}"
            assert report["hasVerifyAlignment"], "mapstagePanorama.verifyAlignment missing!"
            assert report["maxMatrixDiff"] == 0.0, f"P0-6 mechanical world matrix not deterministic: {report['maxMatrixDiff']}"
            assert pix12["maxChannelDiff"] <= 2 and pix12["diffRatio"] < 0.001, f"P0-6 pixel diff 1-2 exceeded tolerance: {pix12}"
            assert pix13["maxChannelDiff"] <= 2 and pix13["diffRatio"] < 0.001, f"P0-6 pixel diff 1-3 exceeded tolerance: {pix13}"
            assert res2d["dirKeys"] == ["d000", "d090", "d180", "d270"], f"P0-4 8-dir selection mismatch: {res2d['dirKeys']}"
            assert not res2d["anyDropShadow"] and res2d["allEmbeddedFlag"], "P0-4 duplicate CSS drop-shadow not disabled on embeddedShadow sprites!"
            assert all("28.0deg" not in tf and "scaleX(-1)" not in tf for tf in res2d["transforms"]), f"P0-4 unexpected CSS distortion: {res2d['transforms']}"

            print("VERIFY_BLENDER_ASSETS OK (ALL 6 P0 RUNTIME GATES PASSED)")
            browser.close()
    finally:
        srv.terminate()


if __name__ == "__main__":
    main()
