# 魔化飛刃
專用紫白透明筆刷可由 `node tools/make-flying-art.mjs` 重建。兩張圖沿列方向貼到 Roblox Beam，請保留透明度。後續手繪替換由 art-delivery 交付，使用相同方向和尺寸。

| 用途 | 本機 PNG | 尺寸 | Roblox 素材 |
|---|---|---|---|
| 連續弧刃，刃口到刃背 | art-src/flying/arc.png | 256 × 1024 | 131235793262034 |
| 命中濺射，偏鋒弧刃到分岔墨尾 | art-src/flying/drop.png | 512 × 1024 | 128142671369590 |

遊戲端於 src/client/flyingArt.ts 建立主刃曲面和濺射刀鋒。這組素材不需要開啟動態圖片或網格權限。
