// Shared by authored Papercraft scenes. The host passes the effective camera on every seek.
// MapLibre measures pitch from vertical, bearing clockwise from north. World +Z is south.
export function mapPixelsPerUnit(zoom, lat, scale) {
  return (512 * 2 ** zoom / 360) / (scale * Math.cos(lat * Math.PI / 180));
}

export function matchDistance(frame, zoom, lat, scale) {
  return (frame.h / 2) / (Math.tan(frame.fovY * Math.PI / 360) * mapPixelsPerUnit(zoom, lat, scale));
}

// groundPrint feathers the outer 12% of its bitmap. Keep that band outside
// all four viewport corners, then ease in over another 2% of the page.
export function shoreCoverage(bounds, points) {
  const {x0,x1,z0,z1}=bounds;
  if (!(x1>x0&&z1>z0)||points.length!==4) return 0;
  let margin=Infinity;
  for(const [x,z] of points) {
    if(!Number.isFinite(x)||!Number.isFinite(z))return 0;
    margin=Math.min(margin,(x-x0)/(x1-x0),(x1-x)/(x1-x0),(z-z0)/(z1-z0),(z1-z)/(z1-z0));
  }
  const k=Math.max(0,Math.min(1,(margin-.12)/.02));
  return k*k*(3-2*k);
}

export function transitionAt(t, view, duration) {
  if (!view || !view.fade) return { time: t, mix: 0 };
  const span = view.duration - 2 * view.fade;
  const phase = Math.min(span, Math.max(0, t - view.fade));
  if (span <= 0) return { time: 0, mix: 1 };
  const u = Math.min(1, Math.min(phase, span - phase) / Math.min(0.6, span / 2));
  return { time: phase * duration / span, mix: 1 - u * u * (3 - 2 * u) };
}

// project([lng, lat]) -> [x, z], scale is world units per degree latitude.
// Keep the authored shot in the middle, lock projection and pose through both fades.
export function bindMapCamera(H, project, scale, duration) {
  const authored = H.cameraController;
  let view = null;
  H.setCameraController((time, dt, ctx) => {
    const { camera, target, frame } = ctx;
    const { time: local, mix } = transitionAt(time, view, duration);
    authored(local, dt, ctx);
    const fov = mix ? frame.fovY + (view.fov - frame.fovY) * mix : frame.fovY;
    if (camera.fov !== fov) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
    if (!mix) return;
    const [x, z] = project(view.center);
    const d = matchDistance({ h: view.height, fovY: view.fov }, view.zoom, view.center[1], scale);
    const pitch = view.pitch * Math.PI / 180;
    const yaw = -view.bearing * Math.PI / 180;
    const r = d * Math.sin(pitch);
    target.lerp({ x, y: 0, z }, mix);
    if (ctx.setFocus) ctx.setFocus(target.x, target.y, target.z);
    camera.position.lerp({ x: x + r * Math.sin(yaw), y: d * Math.cos(pitch), z: z + r * Math.cos(yaw) }, mix);
    // A vertical camera has no horizontal direction for lookAt to infer bearing from.
    if (view.pitch === 0 && mix === 1 && camera.up) {
      const up = camera.up.clone();
      camera.up.set(-Math.sin(yaw), 0, -Math.cos(yaw));
      camera.lookAt(target);
      camera.up.copy(up);
    } else camera.lookAt(target);
  });
  return (next) => { view = next; };
}
