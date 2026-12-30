import * as THREE from 'three';
import { TilesRenderer } from '3d-tiles-renderer';
import {
  GoogleCloudAuthPlugin,
  ReorientationPlugin,
  GLTFExtensionsPlugin,
} from '3d-tiles-renderer/plugins';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';

const DEG2RAD = Math.PI / 180;
const GOOGLE_TILES_URL = 'https://tile.googleapis.com/v1/3dtiles/root.json';

// 100% Free, No-API-Key, CORS:* Taiwan Gov NLSC (內政部國土測繪中心) Official 3D Tiles for Taoyuan
const NLSC_TAOYUAN_TILES = [
  'https://3dtiles.nlsc.gov.tw/Terrain20M/tiles3d/%E6%AD%A3%E5%B0%84%E5%BD%B1%E5%83%8F/0/0/0/tileset.json',
  'https://3dtiles.nlsc.gov.tw/building/tiles3d/37/tileset.json',
  'https://3dtiles.nlsc.gov.tw/road2nd/tiles3d/7/tileset.json',
];

export class GoogleTilesLayer {
  constructor(scene, camera, renderer, onStatus = () => {}) {
    this.scene = scene;
    this.camera = camera;
    this.renderer = renderer;
    this.onStatus = onStatus;
    this.tilesList = [];
    this.active = false;
    this.mode = 'none'; // 'none' | 'nlsc' | 'google'
    this.raycaster = new THREE.Raycaster();
    this.downVec = new THREE.Vector3(0, -1, 0);
    this.originVec = new THREE.Vector3();
    this.draco = new DRACOLoader();
    this.draco.setDecoderPath('https://www.gstatic.com/draco/versioned/decoders/1.5.7/');
  }

  /** Enable 100% FREE Taiwan Government NLSC 3D Tiles (Taoyuan 3D Buildings + 3D Roads + 20m Ortho Terrain) */
  enableNlscGov(centerLat, centerLon) {
    this.disable();
    try {
      for (const url of NLSC_TAOYUAN_TILES) {
        const tiles = new TilesRenderer(url);
        tiles.registerPlugin(new GLTFExtensionsPlugin({ dracoLoader: this.draco }));
        tiles.registerPlugin(new ReorientationPlugin({
          lat: centerLat * DEG2RAD,
          lon: centerLon * DEG2RAD,
          height: 0,
          recenter: true,
        }));
        tiles.errorTarget = 10;
        tiles.setCamera(this.camera);
        tiles.setResolutionFromRenderer(this.camera, this.renderer);
        this.scene.add(tiles.group);
        this.tilesList.push(tiles);
      }
      this.active = true;
      this.mode = 'nlsc';
      this.onStatus('🇹🇼 內政部國土測繪中心免費 3D 實景已啟用');
      return true;
    } catch (err) {
      console.error('[NLSC 3D Tiles] init failed:', err);
      this.disable();
      return false;
    }
  }

  /** Enable Google Photorealistic 3D Tiles (optional user API key) */
  enable(apiKey, centerLat, centerLon) {
    const key = (apiKey || '').trim();
    if (!key) return false;
    this.disable();
    try {
      const tiles = new TilesRenderer(GOOGLE_TILES_URL);
      tiles.registerPlugin(new GoogleCloudAuthPlugin({ apiToken: key, autoRefreshToken: true }));
      tiles.registerPlugin(new GLTFExtensionsPlugin({ dracoLoader: this.draco }));
      tiles.registerPlugin(new ReorientationPlugin({
        lat: centerLat * DEG2RAD,
        lon: centerLon * DEG2RAD,
        height: 0,
        recenter: true,
      }));
      tiles.errorTarget = 8;
      tiles.setCamera(this.camera);
      tiles.setResolutionFromRenderer(this.camera, this.renderer);
      tiles.addEventListener('load-error', (ev) => {
        console.warn('[GoogleTiles] load error:', ev?.error || ev);
        this.onStatus('Google 3D Key 錯誤或無權限');
      });
      this.scene.add(tiles.group);
      this.tilesList.push(tiles);
      this.active = true;
      this.mode = 'google';
      this.onStatus('🌍 Google 實景 3D Tiles 已啟用');
      return true;
    } catch (err) {
      console.error('[GoogleTiles] init failed:', err);
      this.disable();
      return false;
    }
  }

  disable() {
    for (const t of this.tilesList) {
      this.scene.remove(t.group);
      try { t.dispose(); } catch (_) { /* ignore */ }
    }
    this.tilesList = [];
    this.active = false;
    this.mode = 'none';
  }

  update() {
    if (!this.active || !this.tilesList.length) return;
    this.camera.updateMatrixWorld();
    for (const t of this.tilesList) {
      t.setResolutionFromRenderer(this.camera, this.renderer);
      t.update();
    }
  }

  getGroundHeight(x, z) {
    if (!this.active || !this.tilesList.length) return null;
    this.originVec.set(x, 140, z);
    this.raycaster.set(this.originVec, this.downVec);
    this.raycaster.far = 300;
    const groups = this.tilesList.map((t) => t.group).filter((g) => g.children.length > 0);
    if (!groups.length) return null;
    const hits = this.raycaster.intersectObjects(groups, true);
    if (hits.length > 0) return hits[0].point.y;
    return null;
  }
}
