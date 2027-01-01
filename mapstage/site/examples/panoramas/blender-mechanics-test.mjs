// Git-tracked generic Blender 3D industrial mechanics test fixture (zero dependency on out/)
// Shares the exact placement table with `blender-mechanics-layout.json` used by validate-assets.py.
import * as THREE from 'three';
import {
  EDITORIAL_3D,
  createWatercolorHarness,
  printShore,
  startWatercolorPanorama,
  loadIndustrialAsset,
  addContactShadow,
  getLocalSocket,
  snapBySockets,
  mountShipMotion,
  mountVehicleMotion,
  mountCraneTransfer,
  mountConveyorMotion,
  mountRotaryKiln,
  mountPipeFlow,
  mountRotorMotion,
  planSubjectTour,
} from '/assets/watercolor-3d.mjs';

const DUR = 6.0;
const layoutResp = await fetch('./blender-mechanics-layout.json');
const LAYOUT = await layoutResp.json();
const byId = Object.fromEntries(LAYOUT.placements.map((p) => [p.id, p]));

const H = createWatercolorHarness({
  bounds: { x0: -56, x1: 60, z0: -48, z1: 68 },
  view: { target: [0.0, 1.8, 6.0], dist: 23.0, pitch: 34, yaw: -22, fov: 30, closer: 1.0 },
  focus: [0.0, 1.8, 6.0],
  roam: false,
  light: {
    key: '#fff4de', keyIntensity: 2.75, keyDir: [-0.55, 0.85, 0.45],
    fill: '#d6e7f2', fillIntensity: 1.25, fillDir: [0.62, 0.52, -0.58],
    sky: '#f3ead6', ground: '#d5c198', skyIntensity: 0.78,
    mapSize: 1024, shadowExtent: 34,
  },
});

const centerLng = 121.84, centerLat = 29.88, scale = 180;
const cosLat = Math.cos(centerLat * Math.PI / 180);
const project = ([lng, lat]) => [
  (lng - centerLng) * cosLat * scale,
  -(lat - centerLat) * scale,
];
project.unproject = ([wx, wz]) => [
  centerLng + wx / (cosLat * scale),
  centerLat - wz / scale,
];
project.scale = scale;

const toGeo = (pts) => pts.map((p) => project.unproject(p));
const wharfLandGeo = {
  type: 'Feature',
  geometry: {
    type: 'Polygon',
    coordinates: [toGeo([[-60, 3.4], [64, 3.4], [64, 72], [-60, 72], [-60, 3.4]])],
  },
};

const ground = printShore(H, {
  land: wharfLandGeo,
  project,
  ppu: 22,
  water: { shallow: EDITORIAL_3D.oceanMid, deep: EDITORIAL_3D.oceanDeep },
  seed: 42,
});

const [
  mShip, mCruiser, mCranePortal, mCraneTrolley, mCraneSpreader, mOreCargo,
  mTruck, mConveyor, mKilnBase1, mKilnDrum1, mKilnPinion1,
  mKilnBase2, mKilnDrum2, mKilnPinion2, mLeachingPlant,
  mHallFab1, mHallFab2, mHallPort, mTurbTower1, mTurbRotor1, mTurbTower2, mTurbRotor2,
] = await Promise.all([
  loadIndustrialAsset('container-ship', H),
  loadIndustrialAsset('tanker-vlcc', H),
  loadIndustrialAsset('sts-crane-portal', H),
  loadIndustrialAsset('sts-crane-trolley', H),
  loadIndustrialAsset('sts-crane-spreader', H),
  loadIndustrialAsset('ore-cargo', H),
  loadIndustrialAsset('container-truck', H),
  loadIndustrialAsset('ore-conveyor-splitter', H),
  loadIndustrialAsset('rotary-kiln-base', H),
  loadIndustrialAsset('rotary-kiln-drum', H),
  loadIndustrialAsset('rotary-kiln-pinion', H),
  loadIndustrialAsset('rotary-kiln-base', H),
  loadIndustrialAsset('rotary-kiln-drum', H),
  loadIndustrialAsset('rotary-kiln-pinion', H),
  loadIndustrialAsset('leaching-plant', H),
  loadIndustrialAsset('industrial-fab', H),
  loadIndustrialAsset('industrial-fab', H),
  loadIndustrialAsset('industrial-port', H),
  loadIndustrialAsset('wind-turbine-tower', H),
  loadIndustrialAsset('wind-turbine-rotor', H),
  loadIndustrialAsset('wind-turbine-tower', H),
  loadIndustrialAsset('wind-turbine-rotor', H),
]);

const SHIP_MOOR = [-1.50, 0, 1.95];
const pickLocal = getLocalSocket(mShip, 'pick');
const cargoLocal = getLocalSocket(mTruck, 'cargo');
const cranePos = byId.cranePortal.pos;

mountShipMotion(H, mShip, { pos: SHIP_MOOR, duration: DUR, departT: 4.55 });
mountShipMotion(H, mCruiser, { pos: [11.5, 0, -4.6], duration: DUR, cruiseFromX: 11.5, cruiseToX: -11.5 });

const truckRig = mountVehicleMotion(H, mTruck, {
  laneZ: cranePos[2], arriveFromX: -6.8, stopX: cranePos[0], departToX: 8.6, tArrive: 0.85, tDepart: 4.15, duration: DUR,
});

mountCraneTransfer(H, {
  portal: mCranePortal,
  trolley: mCraneTrolley,
  spreader: mCraneSpreader,
  cargo: mOreCargo,
  portalPos: cranePos,
  pickPos: [cranePos[0], pickLocal.y, SHIP_MOOR[2] + pickLocal.z],
  dropPos: [cranePos[0], cargoLocal.y, cranePos[2]],
  vehicleStateAt: truckRig.stateAt,
  duration: DUR,
});

mountConveyorMotion(H, mConveyor, { pos: byId.conveyor.pos, count: 8, rate: 0.25 });
const k1Pos = snapBySockets(mKilnBase1, 'feedIn', mConveyor, 'outKiln1');
const k2Pos = snapBySockets(mKilnBase2, 'feedIn', mConveyor, 'outKiln2');
mountRotaryKiln(H, { base: mKilnBase1, drum: mKilnDrum1, pinion: mKilnPinion1, pos: [k1Pos.x, 0, k1Pos.z], speed: 1.30 });
mountRotaryKiln(H, { base: mKilnBase2, drum: mKilnDrum2, pinion: mKilnPinion2, pos: [k2Pos.x, 0, k2Pos.z], speed: 1.48 });
mountPipeFlow(H, mLeachingPlant, { pos: byId.leaching.pos, count: 5, rate: 0.34 });

for (const [obj, entry, sh] of [
  [mHallFab1, byId.hallFab1, [7.2, 4.4]],
  [mHallFab2, byId.hallFab2, [7.2, 4.4]],
  [mHallPort, byId.hallPort, [6.0, 4.2]],
]) {
  obj.position.set(entry.pos[0], entry.pos[1], entry.pos[2]);
  addContactShadow(obj, sh[0], sh[1], 0.022, 0.60);
  H.scene.add(obj);
}
mountRotorMotion(H, { tower: mTurbTower1, rotor: mTurbRotor1, pos: byId.turbine1.pos, speed: 0.85 });
mountRotorMotion(H, { tower: mTurbTower2, rotor: mTurbRotor2, pos: byId.turbine2.pos, speed: 0.72 });

const tour = planSubjectTour([
  { t: 0.0, subjects: [mOreCargo, mShip], occluders: [mCranePortal, mKilnBase1], target: [-0.8, 1.9, 4.6], pitch: 34, candidateYaws: [-26, 26], distance: 23.0 },
  { t: 2.6, subjects: [mTruck, mOreCargo], occluders: [mCranePortal, mKilnBase1], target: [0.2, 2.0, 6.0], pitch: 32, yaw: -22, distance: 19.5 },
  { t: DUR, subjects: [mKilnBase1, mKilnBase2, mLeachingPlant], target: [7.2, 2.0, 15.0], pitch: 36, yaw: -18, distance: 25.5 },
]);

window.__BLENDER_TEST_REFS__ = {
  H,
  placed: {
    cranePortal: mCranePortal, conveyor: mConveyor, kiln1: mKilnBase1, kiln2: mKilnBase2,
    leaching: mLeachingPlant, hallFab1: mHallFab1, hallFab2: mHallFab2, hallPort: mHallPort,
    turbine1: mTurbTower1, turbine2: mTurbTower2,
  },
  tracked: {
    ship: mShip,
    cruiser: mCruiser,
    trolley: mCraneTrolley,
    spreader: mCraneSpreader,
    cargo: mOreCargo,
    truck: mTruck,
    kilnDrum1: mKilnDrum1,
    kilnPinion1: mKilnPinion1,
    turbRotor1: mTurbRotor1,
  },
  layout: LAYOUT.placements,
};

startWatercolorPanorama(H, DUR, ground, project, {
  land: wharfLandGeo,
  sharedShore: true,
  details: [mHallFab1, mHallFab2, mHallPort, mKilnBase1, mKilnBase2, mLeachingPlant],
  pieces: [
    { kind: 'ripples', x: -7.5, z: -1.8, t1: DUR },
    { kind: 'ripples', x: 6.5, z: -2.4, t1: DUR },
  ],
  tour,
});
