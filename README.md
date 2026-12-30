# 桃園觀音 500m×500m 3D 雙人戰車模擬器（Guanyin Tank Web MVP）

以 **Vite + Vanilla JS + Three.js + Web Audio API** 建構的桃園觀音郊區 3D 雙人戰車駕駛與射擊網頁模擬器，將 GIS 地圖區塊（`public/chunks/chunk_0_0/`）與 3D 引擎完全解耦。

👉 **線上遊玩（GitHub Pages）**：https://cis81256.github.io/guanyin-tank-web/

## 功能亮點
- **GIS 區塊載入與真實正射航照**：內政部國土測繪中心 NLSC 航照底圖、挖深水路與橋面高度覆寫、沿海風機與可破壞農舍／矮牆。
- **物理與分層音效**：柏油／農田泥濘阻力（降速 40%、下沉與泥漿噴濺）、雙視角切換（`V` 第三視角／駕駛潛望鏡）、純 Web Audio 引擎／履帶／泥濘／砲擊合成音效。
- **雙人連線模式**：支援同機雙分頁免設定連線（`BroadcastChannel`）與跨裝置房間連線（`PeerJS`），涵蓋 **Co-op 協作**與 **PvP 對戰**。
- **9:16 戰術結算卡與招募導流**：自動評級（S/A/B/C）、趣味徽章、動態招募 QR Code 與 `html2canvas` 一鍵下載 9:16 戰績圖。

## 本機開發
```bash
python scripts/build_gis_chunk.py --lat 25.0355 --lon 121.0880 --size 500 --out public/chunks/chunk_0_0
python scripts/fetch_props.py --out public/chunks/chunk_0_0
npm install
npm run dev
```
