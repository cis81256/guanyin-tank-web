import * as THREE from 'three';

export function createTankModel(bodyHex = 0x4b5838, accentHex = 0x3b462b) {
  const root = new THREE.Group();
  const hullMat = new THREE.MeshLambertMaterial({ color: bodyHex });
  const turretMat = new THREE.MeshLambertMaterial({ color: accentHex });
  const trackMat = new THREE.MeshLambertMaterial({ color: 0x262825 });
  const darkMat = new THREE.MeshLambertMaterial({ color: 0x1e201d });

  // Hull
  const hull = new THREE.Group();
  root.add(hull);
  const hullBox = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.95, 6.4), hullMat);
  hullBox.position.set(0, 1.05, 0);
  hullBox.castShadow = true;
  hull.add(hullBox);

  const glacis = new THREE.Mesh(new THREE.BoxGeometry(3.15, 0.16, 1.4), hullMat);
  glacis.position.set(0, 1.24, -3.5);
  glacis.rotation.x = -0.52;
  hull.add(glacis);

  // Driver periscope housing
  const periscope = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.25, 0.45), darkMat);
  periscope.position.set(0, 1.62, -2.55);
  hull.add(periscope);

  // Left & Right tracks (independent nodes)
  const leftTrack = new THREE.Group();
  const rightTrack = new THREE.Group();
  for (const [side, grp] of [[-1, leftTrack], [1, rightTrack]]) {
    const belt = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.92, 6.9), trackMat);
    belt.position.set(side * 1.78, 0.48, 0);
    grp.add(belt);
    const skirt = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.52, 6.6), hullMat);
    skirt.position.set(side * 2.18, 0.98, 0);
    grp.add(skirt);
    for (let i = 0; i < 6; i++) {
      const w = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.25, 10), darkMat);
      w.rotation.z = Math.PI / 2;
      w.position.set(side * 2.08, 0.4, -2.55 + i * 1.02);
      grp.add(w);
    }
    hull.add(grp);
  }

  // Turret (independent yaw)
  const turret = new THREE.Group();
  turret.position.set(0, 1.56, -0.2);
  root.add(turret);

  const turretMain = new THREE.Mesh(new THREE.BoxGeometry(2.65, 0.82, 3.3), turretMat);
  turretMain.position.set(0, 0.42, 0);
  turretMain.castShadow = true;
  turret.add(turretMain);

  const bustle = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.62, 1.05), turretMat);
  bustle.position.set(0, 0.44, 2.05);
  turret.add(bustle);

  const cupola = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.48, 0.38, 10), darkMat);
  cupola.position.set(0.65, 1.0, 0.4);
  turret.add(cupola);

  // Barrel pivot (independent pitch)
  const barrelPivot = new THREE.Group();
  barrelPivot.position.set(0, 0.44, -1.65);
  turret.add(barrelPivot);

  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.12, 5.2, 10), darkMat);
  barrel.rotation.x = Math.PI / 2;
  barrel.position.set(0, 0, -2.6);
  barrelPivot.add(barrel);

  const evac = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.65, 10), darkMat);
  evac.rotation.x = Math.PI / 2;
  evac.position.set(0, 0, -2.35);
  barrelPivot.add(evac);

  const muzzlePoint = new THREE.Object3D();
  muzzlePoint.position.set(0, 0, -5.3);
  barrelPivot.add(muzzlePoint);

  return { root, hull, turret, barrelPivot, barrel, muzzlePoint, leftTrack, rightTrack };
}
