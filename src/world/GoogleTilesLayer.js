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

export class GoogleTilesLayer {
  constructor(scene, camera, renderer, onStatus = () => {}) {
    this.scene = scene;
    this.camera = camera;
    this.renderer = renderer;
    this.onStatus = onStatus;
    this.tiles = null;
    this.active = false;
    this.apiKey = '';
    this.raycaster = new THREE.Raycaster();
    this.downVec = new THREE.Vector3(0, -1, 0);
    this.originVec = new THREE.Vector3();
    this.draco = new DRACOLoader();
    this.draco.setDecoderPath('https://www.gstatic.com/draco/versioned/decoders/1.5.7/');
  }

  enable(apiKey, centerLat, centerLon) {
    const key = (apiKey || '').trim();
    if (!key) return false;
    this.disable();
    this.apiKey = key;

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
        this.onStatus('Google 3D Key 錯誤或無權限，已退回真實 OSM 地圖');
      });

      this.scene.add(tiles.group);
      this.tiles = tiles;
      this.active = true;
      this.onStatus('Google 實景 3D Tiles 已啟用');
      return true;
    } catch (err) {
      console.error('[GoogleTiles] init failed:', err);
      this.onStatus('Google 3D 載入失敗，已退回真實 OSM 地圖');
      this.disable();
      return false;
    }
  }

  disable() {
    if (this.tiles) {
      this.scene.remove(this.tiles.group);
      try { this.tiles.dispose(); } catch (_) { /* ignore */ }
      this.tiles = null;
    }
    this.active = false;
  }

  update() {
    if (!this.active || !this.tiles) return;
    this.camera.updateMatrixWorld();
    this.tiles.setResolutionFromRenderer(this.camera, this.renderer);
    this.tiles.update();
  }

  /** Raycast vertical ground height on the loaded Google 3D Tiles mesh; returns null if not loaded yet. */
  getGroundHeight(x, z) {
    if (!this.active || !this.tiles || !this.tiles.group.children.length) return null;
    this.originVec.set(x, 120, z);
    this.raycaster.set(this.originVec, this.downVec);
    this.raycaster.far = 260;
    const hits = this.raycaster.intersectObject(this.tiles.group, true);
    if (hits.length > 0) return hits[0].point.y;
    return null;
  }
}
