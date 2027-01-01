// MapStage 通用 3D 机械动画、挂点自动装配与主体取景引擎
// 所有运动完全由绝对时间 t 确定性驱动（兼容倒拖、暂停、局部重拍与跨选题复用）
import * as THREE from 'three';
import { addContactShadow } from './watercolor-materials.mjs';

export function easeInOut(u) {
  const c = Math.max(0, Math.min(1, u));
  return c * c * (3 - 2 * c);
}

export function lerpEase(a, b, u) {
  return a + (b - a) * easeInOut(u);
}

// 严格按 Pivot_* 控制节点规范检索运动节点：绝不匹配子级 Mesh_*，避免双重旋转
export function findControlPivots(root, prefix = 'Pivot_') {
  const out = [];
  root.traverse((obj) => {
    if (!obj.name || !obj.name.startsWith(prefix)) return;
    if (obj.isMesh) return; // 硬保护：只驱动空控制节点，绝不驱动子网格
    out.push(obj);
  });
  return out;
}

// 读取资产相对根节点的挂点坐标（优先使用 GLB 内提取的实时 Socket_*，回退到 index.json 元数据）
export function getLocalSocket(obj, key) {
  const fromNode = obj?.userData?.sockets?.[key] || obj?.userData?.sockets?.[`Socket_${key}`];
  if (Array.isArray(fromNode)) return new THREE.Vector3(...fromNode);
  const fromMeta = obj?.userData?.meta?.sockets?.[key];
  if (Array.isArray(fromMeta)) return new THREE.Vector3(...fromMeta);
  throw new Error(`Missing socket "${key}" on asset ${obj?.name || obj?.userData?.sourceUrl || 'unknown'}`);
}

export function getWorldSocket(obj, key) {
  obj.updateWorldMatrix(true, true);
  return getLocalSocket(obj, key).applyMatrix4(obj.matrixWorld);
}

// 通用全变换挂点对齐装配：使用完整世界矩阵与父级逆矩阵（精确支持任意旋转、缩放与嵌套父节点）
export function snapBySockets(child, childSocket, target, targetSocket, offset = [0, 0, 0]) {
  const targetWorld = getWorldSocket(target, targetSocket).add(new THREE.Vector3(offset[0], offset[1], offset[2]));
  const childSockWorld = getWorldSocket(child, childSocket);
  const deltaWorld = targetWorld.sub(childSockWorld);

  const curChildWorldPos = new THREE.Vector3().setFromMatrixPosition(child.matrixWorld);
  const desiredWorldPos = curChildWorldPos.add(deltaWorld);
  if (child.parent) {
    child.parent.updateWorldMatrix(true, false);
    child.position.copy(child.parent.worldToLocal(desiredWorldPos));
  } else {
    child.position.copy(desiredWorldPos);
  }
  child.updateWorldMatrix(true, true);
  return child.position.clone();
}

// 1. 通用船舶运动（支持双向巡航/任意航向角/多点折线航道 + 靠泊转艏离泊 + 随航向尾迹）
export function mountShipMotion(H, ship, {
  pos = [0, 0, 0],
  yaw = null,
  duration = 6,
  departT = null,
  departDx = 4.4,
  departSwingZ = -0.65,
  departYaw = 0.09,
  cruiseFromX = null,
  cruiseToX = null,
  cruiseFromZ = null,
  cruiseToZ = null,
  waypoints = null,
  wake = true,
} = {}) {
  ship.position.set(pos[0], pos[1], pos[2]);
  const defaultYaw = yaw !== null ? yaw : (departT !== null && departDx < 0 ? Math.PI : 0);
  ship.rotation.y = defaultYaw;
  H.scene.add(ship);

  let wakeGrp = null;
  const wakeMats = [];
  if (wake) {
    wakeGrp = new THREE.Group();
    for (const s of [-1, 1]) {
      const mat = new THREE.MeshBasicMaterial({ color: '#e6f3ef', transparent: true, opacity: 0.0, depthWrite: false });
      const strip = new THREE.Mesh(new THREE.PlaneGeometry(3.6, 0.42), mat);
      strip.rotation.x = -Math.PI / 2;
      strip.rotation.z = s * 0.20;
      strip.position.set(-4.9, 0.03, s * 0.82); // 位于船尾局部 -X，自动跟随 ship.rotation.y 转向
      wakeGrp.add(strip);
      wakeMats.push(mat);
    }
    ship.add(wakeGrp);
  }

  // 预计算航道折线累计弧长
  let wpSegs = null;
  let wpTotalLen = 0;
  if (Array.isArray(waypoints) && waypoints.length >= 2) {
    wpSegs = [];
    for (let i = 0; i < waypoints.length - 1; i++) {
      const a = waypoints[i], b = waypoints[i + 1];
      const dx = b[0] - a[0], dz = b[1] - a[1];
      const len = Math.hypot(dx, dz);
      wpSegs.push({ ax: a[0], az: a[1], bx: b[0], bz: b[1], dx, dz, len, s0: wpTotalLen });
      wpTotalLen += len;
    }
  }

  function update(t) {
    const u = Math.max(0, Math.min(1, t / Math.max(0.001, duration)));
    if (wpSegs && wpTotalLen > 1e-6) {
      const targetS = u * wpTotalLen;
      let seg = wpSegs[wpSegs.length - 1];
      for (const s of wpSegs) {
        if (targetS <= s.s0 + s.len) { seg = s; break; }
      }
      const localU = seg.len > 1e-6 ? Math.max(0, Math.min(1, (targetS - seg.s0) / seg.len)) : 0;
      ship.position.set(seg.ax + seg.dx * localU, pos[1], seg.az + seg.dz * localU);
      ship.rotation.y = Math.atan2(-seg.dz, seg.dx);
      if (wakeGrp) wakeGrp.scale.set(1, 1, 1);
      for (const m of wakeMats) m.opacity = 0.48;
      return;
    }
    if (cruiseFromX !== null && cruiseToX !== null) {
      const z0 = cruiseFromZ !== null ? cruiseFromZ : pos[2];
      const z1 = cruiseToZ !== null ? cruiseToZ : pos[2];
      const dx = cruiseToX - cruiseFromX;
      const dz = z1 - z0;
      ship.position.set(cruiseFromX + dx * u, pos[1], z0 + dz * u);
      ship.rotation.y = (Math.hypot(dx, dz) > 1e-6) ? Math.atan2(-dz, dx) : defaultYaw;
      if (wakeGrp) wakeGrp.scale.set(1, 1, 1);
      for (const m of wakeMats) m.opacity = 0.48;
      return;
    }
    if (departT !== null) {
      const depU = easeInOut((t - departT) / Math.max(0.001, duration - departT));
      const fwdStep = (yaw === null && departDx < 0) ? Math.abs(departDx) : departDx;
      const lx = depU * fwdStep;
      const lz = Math.sin(depU * Math.PI * 0.5) * departSwingZ;
      const c = Math.cos(defaultYaw), s = Math.sin(defaultYaw);
      ship.position.set(
        pos[0] + lx * c + lz * s,
        pos[1],
        pos[2] - lx * s + lz * c,
      );
      ship.rotation.y = defaultYaw + Math.sin(depU * Math.PI) * departYaw;
      const spd = t > departT ? Math.min(1, (t - departT) * 1.15) : 0;
      if (wakeGrp) wakeGrp.scale.set(0.4 + spd * 0.75, 1, 0.7 + spd * 0.45);
      for (const m of wakeMats) m.opacity = spd * 0.50;
    }
  }

  H.onStep(update);
  H.onRestart(() => update(0));
  update(0);
  return { ship, update };
}

// 2. 通用地面车辆运动（驶入 → 停稳 → 驶离/倒车 + 严格 Pivot_Wheel_* 有符号真实里程转轮）
export function mountVehicleMotion(H, vehicle, {
  laneZ = 0,
  arriveFromX = -6.8,
  stopX = 0,
  departToX = 8.6,
  tArrive = 0.85,
  tDepart = 4.15,
  duration = 6,
  yaw = 0,
  contactShadow = [4.4, 1.35],
} = {}) {
  const meta = vehicle.userData.meta || {};
  const wheelRadius = meta.wheelRadius || 0.175;
  const wheelPrefix = meta.movingParts?.wheels?.prefix || 'Pivot_Wheel_';
  const wheelAxis = (meta.movingParts?.wheels?.axis || 'Z').toLowerCase();
  const pivots = findControlPivots(vehicle, wheelPrefix);

  if (contactShadow && typeof document !== 'undefined') {
    addContactShadow(vehicle, contactShadow[0], contactShadow[1], 0.022, 0.72);
  }
  const fwdX = Math.cos(yaw);
  const fwdZ = -Math.sin(yaw);
  const axisAlignedX = Math.abs(fwdZ) < 1e-6;
  vehicle.rotation.y = yaw;
  const initX = axisAlignedX ? arriveFromX : stopX + (arriveFromX - stopX) * fwdX;
  const initZ = axisAlignedX ? laneZ : laneZ + (arriveFromX - stopX) * fwdZ;
  vehicle.position.set(initX, 0, initZ);
  H.scene.add(vehicle);

  function stateAt(t) {
    const leg1 = stopX - arriveFromX;
    const leg2 = departToX - stopX;
    let x, z, signedDist;
    if (axisAlignedX) {
      // 东西向道路（yaw=0 或 PI）保持原有世界 X 坐标契约，前进为正、倒车为负
      const signedLeg1 = leg1 * fwdX;
      const signedLeg2 = leg2 * fwdX;
      x = stopX;
      z = laneZ;
      signedDist = signedLeg1;
      if (t < tArrive) {
        const u = easeInOut(t / Math.max(0.001, tArrive));
        x = arriveFromX + u * leg1;
        signedDist = u * signedLeg1;
      } else if (t > tDepart) {
        const u = easeInOut((t - tDepart) / Math.max(0.001, duration - tDepart));
        x = stopX + u * leg2;
        signedDist = signedLeg1 + u * signedLeg2;
      }
    } else {
      // 任意偏航角（南北向/斜向道路）：沿车头单位向量 (fwdX, fwdZ) 真实行驶并按实际里程转轮
      const s0 = arriveFromX - stopX;
      const s2 = departToX - stopX;
      let s = 0;
      if (t < tArrive) {
        const u = easeInOut(t / Math.max(0.001, tArrive));
        s = s0 * (1 - u);
      } else if (t > tDepart) {
        const u = easeInOut((t - tDepart) / Math.max(0.001, duration - tDepart));
        s = u * s2;
      }
      x = stopX + s * fwdX;
      z = laneZ + s * fwdZ;
      signedDist = s - s0;
    }
    return { x, z, dist: signedDist, fwdX, fwdZ };
  }

  function update(t) {
    const st = stateAt(t);
    vehicle.position.set(st.x, 0, st.z);
    vehicle.rotation.y = yaw;
    const rot = -st.dist / wheelRadius;
    for (const p of pivots) {
      p.rotation[wheelAxis] = rot;
    }
  }

  H.onStep(update);
  H.onRestart(() => update(0));
  update(0);
  return { vehicle, pivots, wheelRadius, stateAt, update };
}

// 3. 通用岸桥装卸联动（基于岸桥自身局部坐标系：支持任意位置与旋转，不可达取放位直接抛出明确错误）
export function mountCraneTransfer(H, {
  portal,
  trolley,
  spreader,
  cargo,
  portalPos,
  portalRotY = null,
  pickPos,
  dropPos,
  vehicleStateAt = null,
  xTolerance = 0.25,
  duration = 6,
  times = {
    lowerToPick: 0.65,
    lockHold: 0.95,
    liftDone: 1.70,
    traverseDone: 2.85,
    lowerToDrop: 3.60,
    unlockHold: 3.72,
    retractDone: 4.15,
  },
} = {}) {
  const pm = portal.userData.meta || {};
  const tm = trolley.userData.meta || {};
  const sm = spreader.userData.meta || {};
  const cm = cargo.userData.meta || {};

  const boomY = pm.boomTrolleyY ?? 4.94;
  const travelY = pm.travelCargoY ?? 2.85;
  const boomSpanZ = pm.boomSpanZ || [-5.85, 3.65];
  const cargoH = cm.dimensions?.[1] ?? 0.68;
  const ropeOffsets = pm.ropeOffsetsXZ || [[-0.66, -0.28], [0.66, -0.28], [-0.66, 0.28], [0.66, 0.28]];
  const topSheaveOff = tm.sheaveOffsetY ?? -0.32;
  const botSheaveOff = sm.sheaveOffsetY ?? 0.24;

  // All heights below are local to the portal. A low berth is a valid endpoint,
  // whereas minLiftCargoY is the clearance required only during traverse.
  const floorY = pm.hoistFloorY ?? 0;
  const ropeMin = pm.minRopeLength ?? 0.08;
  const gap = pm.minHeadroom ?? 0.01;
  const spreaderTop = Math.max(botSheaveOff, sm.pulleyTopY ?? 0, sm.height ?? 0);
  const validPoint = v => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite);
  const validScale = v => [v.x, v.y, v.z].every(c => Number.isFinite(c) && c > 0);
  const validSpan = Array.isArray(boomSpanZ) && boomSpanZ.length === 2 &&
    boomSpanZ.every(Number.isFinite) && boomSpanZ[0] < boomSpanZ[1];
  if (![portalPos, pickPos, dropPos].every(validPoint) || !validScale(portal.scale) || !validScale(cargo.scale) || !validSpan ||
      ![floorY, travelY, cargoH, ropeMin, gap, portalRotY ?? 0, xTolerance].every(Number.isFinite) ||
      cargoH <= 0 || ropeMin <= 0 || gap < 0 || xTolerance < 0) {
    throw new Error('mountCraneTransfer: invalid coordinates or hoist dimensions');
  }
  // Convert cargo vertical height into portal-local units so scaled cranes never penetrate unscaled cargo
  const cargoLocalH = (cargoH * cargo.scale.y) / portal.scale.y;
  const ceiling = Math.min(
    pm.maxLiftCargoY ?? travelY,
    boomY + topSheaveOff - ropeMin - botSheaveOff - cargoLocalH,
    boomY + (tm.cabBottomOffsetY ?? topSheaveOff) - gap - spreaderTop - cargoLocalH,
  );
  const minTravel = Math.max(floorY, pm.minLiftCargoY ?? floorY);
  const eps = 1e-6;
  if (!Number.isFinite(minTravel) || !Number.isFinite(ceiling) ||
      travelY < minTravel - eps || travelY > ceiling + eps) {
    throw new Error(`mountCraneTransfer: travelCargoY=${travelY} outside hoist clearance [${minTravel}, ${ceiling}]`);
  }
  // Validate before attaching any user objects. Rejected rigs must not leave
  // an orphan portal or detach an existing model from another scene.
  const rotation = portal.rotation.clone();
  if (portalRotY !== null) rotation.y = portalRotY;
  const inverse = new THREE.Matrix4().compose(new THREE.Vector3(...portalPos),
    new THREE.Quaternion().setFromEuler(rotation), portal.scale).invert();
  const localPick = new THREE.Vector3(...pickPos).applyMatrix4(inverse);
  const localDrop = new THREE.Vector3(...dropPos).applyMatrix4(inverse);

  for (const [label, lp] of [['pickPos', localPick], ['dropPos', localDrop]]) {
    if (![lp.x, lp.y, lp.z].every(Number.isFinite)) {
      throw new Error(`mountCraneTransfer: ${label} produced non-finite local coordinates`);
    }
    if (lp.y < floorY - eps || lp.y > travelY + eps) {
      throw new Error(`mountCraneTransfer: ${label} local Y=${lp.y.toFixed(3)} outside hoist range [${floorY}, ${travelY}]`);
    }
    if (Math.abs(lp.x) > xTolerance) {
      throw new Error(
        `mountCraneTransfer: ${label} is off the crane boom axis by local X=${lp.x.toFixed(3)} (tolerance ${xTolerance})`
      );
    }
    if (lp.z < boomSpanZ[0] - 0.05 || lp.z > boomSpanZ[1] + 0.05) {
      throw new Error(
        `mountCraneTransfer: ${label} local Z=${lp.z.toFixed(3)} is outside boomSpanZ [${boomSpanZ[0]}, ${boomSpanZ[1]}]`
      );
    }
  }

  // 台车、吊具与四根钢丝绳挂载在 portal 局部坐标系下，自动支持任意朝向与平移
  portal.position.fromArray(portalPos);
  portal.rotation.copy(rotation);
  H.scene.add(portal);
  portal.add(trolley);
  portal.add(spreader);
  H.scene.add(cargo);

  const ropeMat = new THREE.MeshStandardMaterial({ color: '#2b2a28', roughness: 0.78, metalness: 0.20 });
  const ropeGeo = new THREE.CylinderGeometry(0.020, 0.020, 1.0, 8);
  const ropes = ropeOffsets.map(([sx, sz]) => {
    const mesh = new THREE.Mesh(ropeGeo, ropeMat);
    mesh.castShadow = true;
    portal.add(mesh);
    return { mesh, sx, sz };
  });

  const tmpCargoWorld = new THREE.Vector3();

  const retractY = Math.max(floorY, travelY - 0.10);

  function update(t) {
    const pickZ = localPick.z, pickY = localPick.y;
    const dropZ = localDrop.z, dropY = localDrop.y;
    let trolleyZ = pickZ;
    let spreaderY = pickY + cargoLocalH;
    let cargoLocalX = localPick.x;
    let cargoLocalY = pickY;
    let cargoLocalZ = pickZ;
    let releasedToVehicle = false;

    if (t < times.lowerToPick) {
      spreaderY = lerpEase(travelY + cargoLocalH, pickY + cargoLocalH, t / times.lowerToPick);
    } else if (t < times.lockHold) {
      spreaderY = pickY + cargoLocalH;
    } else if (t < times.liftDone) {
      cargoLocalY = lerpEase(pickY, travelY, (t - times.lockHold) / (times.liftDone - times.lockHold));
      spreaderY = cargoLocalY + cargoLocalH;
    } else if (t < times.traverseDone) {
      const u = (t - times.liftDone) / (times.traverseDone - times.liftDone);
      trolleyZ = lerpEase(pickZ, dropZ, u);
      cargoLocalX = lerpEase(localPick.x, localDrop.x, u);
      cargoLocalZ = trolleyZ;
      cargoLocalY = travelY;
      spreaderY = cargoLocalY + cargoLocalH;
    } else if (t < times.lowerToDrop) {
      trolleyZ = dropZ;
      cargoLocalX = localDrop.x;
      cargoLocalZ = dropZ;
      cargoLocalY = lerpEase(travelY, dropY, (t - times.traverseDone) / (times.lowerToDrop - times.traverseDone));
      spreaderY = cargoLocalY + cargoLocalH;
    } else if (t < times.retractDone) {
      trolleyZ = dropZ;
      cargoLocalX = localDrop.x;
      cargoLocalZ = dropZ;
      cargoLocalY = dropY;
      const relU = Math.max(0, (t - times.unlockHold) / Math.max(0.001, times.retractDone - times.unlockHold));
      spreaderY = lerpEase(dropY + cargoLocalH, retractY, relU);
    } else {
      trolleyZ = lerpEase(dropZ, pickZ + 1.1, (t - times.retractDone) / Math.max(0.001, duration - times.retractDone));
      spreaderY = retractY;
      cargoLocalX = localDrop.x;
      cargoLocalZ = dropZ;
      cargoLocalY = dropY;
      releasedToVehicle = true;
    }

    trolley.position.set(0, boomY, trolleyZ);
    spreader.position.set(0, spreaderY, trolleyZ);

    portal.updateMatrixWorld(true);
    if (releasedToVehicle && vehicleStateAt) {
      const vs = vehicleStateAt(t);
      cargo.position.set(vs.x, dropPos[1], vs.z);
    } else {
      tmpCargoWorld.set(cargoLocalX, cargoLocalY, cargoLocalZ);
      portal.localToWorld(tmpCargoWorld);
      cargo.position.copy(tmpCargoWorld);
      cargo.rotation.y = portal.rotation.y;
    }

    const ropeTopY = boomY + topSheaveOff;
    const ropeBotY = spreaderY + botSheaveOff;
    const ropeLen = Math.max(ropeMin, ropeTopY - ropeBotY);
    const ropeMidY = (ropeTopY + ropeBotY) * 0.5;
    for (const r of ropes) {
      r.mesh.position.set(r.sx, ropeMidY, trolleyZ + r.sz);
      r.mesh.scale.set(1, ropeLen, 1);
    }
  }

  H.onStep(update);
  H.onRestart(() => update(0));
  update(0);
  return { update, ropes, localPick, localDrop };
}

// 4. 通用皮带输送机物料运动（挂载于 conveyor 局部坐标系，自动跟随任意旋转与缩放）
export function mountConveyorMotion(H, conveyor, {
  pos = [0, 0, 0],
  count = 8,
  rate = 0.25,
  itemRadius = 0.14,
  color = '#bd5028',
} = {}) {
  conveyor.position.set(pos[0], pos[1], pos[2]);
  H.scene.add(conveyor);
  const meta = conveyor.userData.meta || {};
  const b0 = new THREE.Vector3(...(meta.beltStart || [-4.6, 0.92, 0]));
  const b1 = new THREE.Vector3(...(meta.beltEnd || [3.2, 2.62, 0]));
  const bn = new THREE.Vector3(...(meta.beltNormal || [-0.21, 0.97, 0])).normalize();

  const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.90, metalness: 0.02 });
  const geo = new THREE.DodecahedronGeometry(itemRadius, 0);
  const items = Array.from({ length: count }, (_, i) => {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = true;
    mesh.scale.set(1.2, 0.78, 1.05);
    conveyor.add(mesh);
    return { mesh, phase: i / count };
  });

  function update(t) {
    for (const it of items) {
      const u = (it.phase + t * rate) % 1.0;
      const p = b0.clone().lerp(b1, u).addScaledVector(bn, itemRadius * 0.86);
      it.mesh.position.copy(p);
      it.mesh.rotation.y = t * 1.1 + it.phase * 6.0;
    }
  }

  H.onStep(update);
  H.onRestart(() => update(0));
  update(0);
  return { conveyor, items, update };
}

// 5. 通用回转窑 + 啮合小齿轮 + 柔和蒸汽团（挂载于 base 局部坐标系，支持任意旋转与缩放）
export function mountRotaryKiln(H, {
  base,
  drum,
  pinion,
  pos = [0, 0, 0],
  speed = 1.30,
  steamCount = 4,
  steamDrift = [1.6, 2.9, 0.3],
  contactShadow = [8.8, 2.8],
} = {}) {
  const meta = base.userData.meta || {};
  base.position.set(pos[0], pos[1], pos[2]);
  if (contactShadow && typeof document !== 'undefined') {
    addContactShadow(base, contactShadow[0], contactShadow[1], 0.024, 0.65);
  }
  H.scene.add(base);

  const drumPivot = new THREE.Group();
  drumPivot.position.set(0, meta.drumCenterY ?? 1.72, 0);
  drumPivot.rotation.z = meta.tiltRad ?? -0.035;
  drumPivot.add(drum);
  base.add(drumPivot);

  const pinLocal = getLocalSocket(base, 'pinion');
  pinion.position.copy(pinLocal);
  base.add(pinion);

  const gearRatio = meta.gearRatio ?? -3.5;
  const stackLocal = getLocalSocket(base, 'stackTop');
  const steamGeo = new THREE.SphereGeometry(0.36, 10, 8);
  const puffs = Array.from({ length: steamCount }, (_, i) => {
    const mat = new THREE.MeshBasicMaterial({ color: '#f8f5ec', transparent: true, opacity: 0.46, depthWrite: false });
    const mesh = new THREE.Mesh(steamGeo, mat);
    base.add(mesh);
    return { mesh, phase: i / Math.max(1, steamCount) };
  });

  function update(t) {
    const ang = t * speed;
    drum.rotation.x = ang;
    pinion.rotation.x = ang * gearRatio;
    for (const sp of puffs) {
      const f = (sp.phase + t * 0.30) % 1.0;
      sp.mesh.position.set(
        stackLocal.x + f * steamDrift[0],
        stackLocal.y + f * steamDrift[1],
        stackLocal.z + f * steamDrift[2],
      );
      const sc = 0.36 + f * 1.05;
      sp.mesh.scale.set(sc, sc * 0.85, sc);
      sp.mesh.material.opacity = Math.sin(f * Math.PI) * 0.46;
    }
  }

  H.onStep(update);
  H.onRestart(() => update(0));
  update(0);
  return { base, drumPivot, pinion, update };
}

// 6. 通用管廊流体输送（挂载于 plant 局部坐标系，支持任意旋转与缩放）
export function mountPipeFlow(H, plant, {
  pos = [0, 0, 0],
  count = 5,
  rate = 0.34,
  color = '#5ad1de',
  emissive = '#1d7e8c',
  contactShadow = [6.6, 6.2],
} = {}) {
  plant.position.set(pos[0], pos[1], pos[2]);
  if (contactShadow && typeof document !== 'undefined') {
    addContactShadow(plant, contactShadow[0], contactShadow[1], 0.022, 0.62);
  }
  H.scene.add(plant);

  const meta = plant.userData.meta || {};
  const p0 = new THREE.Vector3(...(meta.pipeStart || [-11.2, 2.48, 0.25]));
  const p1 = new THREE.Vector3(...(meta.pipeEnd || [1.35, 2.48, 0.25]));
  const mat = new THREE.MeshStandardMaterial({ color, emissive, emissiveIntensity: 0.45, roughness: 0.48 });
  const geo = new THREE.CylinderGeometry(0.18, 0.18, 0.42, 10);
  const pulses = Array.from({ length: count }, (_, i) => {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.rotation.z = Math.PI / 2;
    plant.add(mesh);
    return { mesh, phase: i / count };
  });

  function update(t) {
    for (const pp of pulses) {
      const u = (pp.phase + t * rate) % 1.0;
      pp.mesh.position.lerpVectors(p0, p1, u);
    }
  }

  H.onStep(update);
  H.onRestart(() => update(0));
  update(0);
  return { plant, pulses, update };
}

// 7. 通用旋转机械（风电机组 / 螺旋桨 / 涡轮，挂载于 tower 局部坐标系）
export function mountRotorMotion(H, { tower, rotor, pos = [0, 0, 0], speed = 0.85, axis = 'z' } = {}) {
  tower.position.set(pos[0], pos[1], pos[2]);
  H.scene.add(tower);
  const hub = getLocalSocket(tower, 'hub');
  rotor.position.copy(hub);
  tower.add(rotor);

  function update(t) {
    rotor.rotation[axis] = -t * speed * Math.PI;
  }
  H.onStep(update);
  H.onRestart(() => update(0));
  update(0);
  return { tower, rotor, update };
}

function isObjectChainVisible(obj) {
  let cur = obj;
  while (cur) {
    if (!cur.visible) return false;
    cur = cur.parent;
  }
  return true;
}

// 8. 通用 3D 主体可见性遮挡检测（含视锥/背后检测 + 隐藏父子节点排除 + 3×3 射线遮挡检测，返回 0..1）
export function measureSubjectVisibility(camera, subject, occluders = []) {
  if (!camera || !subject) return 0;
  if (!isObjectChainVisible(subject)) return 0;
  camera.updateMatrixWorld(true);
  if (typeof camera.updateProjectionMatrix === 'function') camera.updateProjectionMatrix();
  subject.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(subject);
  if (box.isEmpty()) return 0;

  // 只纳入真实可见的遮挡体（排除 visible=false 及其隐藏父级）
  const targets = (occluders || []).filter((o) => o && o !== subject && isObjectChainVisible(o));
  for (const t of targets) t.updateMatrixWorld(true);

  const camPos = new THREE.Vector3().setFromMatrixPosition(camera.matrixWorld);
  const invCam = camera.matrixWorldInverse;
  const near = camera.near ?? 0.01;
  const far = camera.far ?? 10000;
  const ray = new THREE.Raycaster();
  const min = box.min, max = box.max;
  const fracs = [0.22, 0.5, 0.78];
  let visible = 0;
  let total = 0;

  for (const fx of fracs) {
    for (const fy of fracs) {
      const pt = new THREE.Vector3(
        min.x + (max.x - min.x) * fx,
        min.y + (max.y - min.y) * fy,
        (min.z + max.z) * 0.5,
      );
      total++;

      // 视锥与相机前方校验：相机背后或画外主体必判不可见！
      const camLocal = pt.clone().applyMatrix4(invCam);
      if (camLocal.z >= -near || camLocal.z <= -far) continue;
      const ndc = pt.clone().project(camera);
      if (Math.abs(ndc.x) > 1.0 || Math.abs(ndc.y) > 1.0 || ndc.z < -1.0 || ndc.z > 1.0) continue;

      if (!targets.length) {
        visible++;
        continue;
      }
      const dir = pt.clone().sub(camPos);
      const dist = dir.length();
      if (dist < 1e-4) {
        visible++;
        continue;
      }
      ray.set(camPos, dir.normalize());
      ray.far = Math.max(0.01, dist - 0.15);
      const hits = ray.intersectObjects(targets, true).filter((h) => isObjectChainVisible(h.object));
      if (hits.length === 0) visible++;
    }
  }
  return total ? visible / total : 0;
}

// 9. 通用 3D 主体自动取景（全主体可见度加权评分 + 支持多时间采样 sampleTimes/onSample，保证所有关键主体在动作窗口内可见）
export function planSubjectTour(steps, { fovDeg = 30, aspect = 0.5625, onSample = null } = {}) {
  const halfFovRad = THREE.MathUtils.degToRad(fovDeg * 0.5);
  const probeCam = new THREE.PerspectiveCamera(fovDeg, aspect, 0.1, 400);

  const out = steps.map((s) => {
    const validSubjects = (s.subjects || []).filter(Boolean);
    let target = s.target ? [...s.target] : [0, 1.8, 0];
    let distance = s.distance;
    if (validSubjects.length) {
      const box = new THREE.Box3();
      for (const obj of validSubjects) {
        obj.updateMatrixWorld(true);
        box.expandByObject(obj);
      }
      if (!box.isEmpty()) {
        const center = box.getCenter(new THREE.Vector3());
        const size = box.getSize(new THREE.Vector3());
        target = s.target || [center.x, Math.max(1.6, center.y * 0.65), center.z];
        if (!distance) {
          const radius = Math.max(size.x / Math.max(0.4, aspect), size.y, size.z) * 0.52;
          distance = Math.max(14, Math.min(34, (radius / Math.tan(halfFovRad)) * (s.margin ?? 1.18)));
        }
      }
    }
    const pitch = s.pitch ?? 34;
    let bestYaw = s.yaw ?? -22;
    const dist = distance ?? 22;

    if (Array.isArray(s.candidateYaws) && s.candidateYaws.length && validSubjects.length) {
      let bestScore = -1;
      const pitchRad = THREE.MathUtils.degToRad(pitch);
      const sampleFn = s.onSample || onSample;
      const sampleTimes = (Array.isArray(s.sampleTimes) && s.sampleTimes.length && typeof sampleFn === 'function')
        ? s.sampleTimes
        : [null];

      for (const candYaw of s.candidateYaws) {
        const yawRad = THREE.MathUtils.degToRad(candYaw);
        probeCam.position.set(
          target[0] + dist * Math.cos(pitchRad) * Math.sin(yawRad),
          target[1] + dist * Math.sin(pitchRad),
          target[2] + dist * Math.cos(pitchRad) * Math.cos(yawRad),
        );
        probeCam.lookAt(target[0], target[1], target[2]);
        probeCam.updateMatrixWorld(true);

        let minTimeScore = Infinity;
        let sumTimeScore = 0;
        for (const st of sampleTimes) {
          if (st !== null && typeof sampleFn === 'function') sampleFn(st);
          const perSubj = validSubjects.map((subj) => measureSubjectVisibility(probeCam, subj, s.occluders || []));
          const minSubj = Math.min(...perSubj);
          const meanSubj = perSubj.reduce((a, b) => a + b, 0) / perSubj.length;
          // 强约束每个主体都要可见：65% 最差主体 + 35% 平均可见度
          const tScore = 0.65 * minSubj + 0.35 * meanSubj;
          if (tScore < minTimeScore) minTimeScore = tScore;
          sumTimeScore += tScore;
        }
        const score = 0.60 * minTimeScore + 0.40 * (sumTimeScore / sampleTimes.length);
        if (score > bestScore) {
          bestScore = score;
          bestYaw = candYaw;
        }
      }
      if (typeof sampleFn === 'function' && sampleTimes[0] !== null) {
        sampleFn(s.t ?? 0);
      }
    }

    return { t: s.t, target, pitch, yaw: bestYaw, distance: dist };
  });
  if (typeof onSample === 'function') onSample(steps[0]?.t ?? 0);
  return out;
}
