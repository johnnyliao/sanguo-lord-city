# 交接（2026-12-18）：武將異變特效

2026-12-24 從 AGENTS.md 原文搬來，只有做異變外觀時才讀。

## 不可以動的東西
- 別的工作還沒 commit 的傳送陣檔案：`src/client/teleportUi.client.ts`、`src/server/teleportService.ts`、`src/shared/teleportNet.ts`、`src/server/main.server.ts`、`src/server/wildGenerals.ts`、`src/server/worldMap.ts`、`src/shared/mapLayout.ts`。
- `src/shared/mutationRules.ts` 的數值、三位付費將軍的模組（`infernoArmor.ts`、`infernoPreviewFx.ts`、`lightningPreviewFx.ts`、`lightningTextures.ts`、`gale*.ts`）、裝備模組（`gear*.ts`）。可以 import 它們的函式、沿用它們的貼圖，但不要改。

## 任務：武將異變特效（黃金／雷霆／神聖／魔化）

### 背景
同一位武將有五個版本（`normal/gold/thunder/holy/demon`，見 `mutationRules.ts`），只影響產金和外觀。站在城池展示台上的武將（和被偷時押送的同一個模型）要一眼看出版本。

### 已完成、審查通過，請沿用
- 伺服器 `src/server/displayService.ts`：非一般版模型設屬性 `MutationId`、加 CollectionService 標籤 `MutationFx`；名牌對異變模型上移 `MUTATION_TAG_LIFT = 4.4`。
- 客戶端 `src/client/mutationFx.client.ts`：監看標籤，約 4Hz 依鏡頭距離切換：≤70 studs 全開、70–160 只留靜態造型、>160 全關；低畫質（SavedQualityLevel 1–3，測試可在 Play 中設 Workspace 屬性 `MutationFxLow=true`）不開粒子和電弧；模型被重畫或移除時特效一起清掉。
- `src/client/recruitCard.ts`：收服卡片非一般版加版本色細框。

### 沒通過、要重做的：造型本身（`src/client/mutationLooks.ts`，約 1100 行）
v1～v4 都用「程式拼零件＋Beam 光帶＋身體染色」，獨立審查一直卡在 5～6 分。v4 審查分數：
遠看辨識 6、逐階 6、黃金 5、雷霆 5、神聖 6、魔化 6、和閃電將軍比 6。
v4 具體問題：
- 黃金：金屬甲片看起來平，沒有高光和刻紋。
- 雷霆：細電弧遠看不清楚，跟黃金差距小。
- 神聖：翅膀是光條，沒有羽毛質感。
- 魔化：紫火靠近腳的地方偏霧、偏洋紅。
- 許褚的身體用 TextureID，沒有 SurfaceAppearance，所以身體染色對他無效。
- 測試時五隻排太近，名牌互相重疊；城裡真正的展示台還沒驗證。

v4 的證據圖：`scratch-shots/mut4-*.png`。v4 用到的資產：
- `ReplicatedStorage.MutationFxAssets.DemonHorns`（mesh 86251806235082）
- MaterialService 的 `MutGoldEngraved`（底材是 Foil 會有皺紋，v4 沒用它）
- 貼圖 id 寫在 `mutationLooks.ts` 檔頭；產生器在 `tools/make-mutation-textures.mjs`、`tools/make-thunder-textures.mjs`；原檔在 `art-src/mutation/`。

### 使用者的方向（必須照做）
- **品質目標＝三位付費將軍（烈火、閃電、疾風）的水準。** 以前「不能比將軍華麗」的規則已取消。
- 逐階越華麗：黃金 < 雷霆 < 神聖 < 魔化。
- **魔化**：黑紫配色；眼睛發紫光（或紅紫）；彎角；有伊利丹那種邪惡、威壓、氣勢拉滿的感覺（造型要原創，不可複製任何遊戲素材）。**粒子要豐富**：紫焰往上竄、餘燼、符陣火星、眼光拖尾。**紫焰要像烈火將軍那種真實火焰**（火舌有形狀、會翻捲、亮芯暗邊），不能是程式隨便拼的色塊或霧。
- **神聖**：翅膀參考暗黑破壞神大天使的光翼，至少要有它七成的水準；加上光環。
- **雷霆**：**胸口不要閃電徽記**；閃電放在肩胛、披風、腳底，像閃電將軍那樣，但比較收斂、沒那麼華麗。顏色用藍白色，跟閃電將軍的紫色區分。
- **黃金**：黃金元素要多，要有質感，不可以看起來簡陋。

### 計畫（使用者同意「一次一版、先做魔化」）
1. 造型改用**真正建模的零件**：`generate_mesh` 做盔甲、角、羽片，再加雕花貼圖（參考裝備的做法：`src/client/gearOrnate.ts` 和 tools 裡的 ornate 貼圖產生器）。做成範本放在 `ReplicatedStorage.MutationFxAssets`，執行時在客戶端複製套上，放在模型裡面的 `MutationFx` 資料夾。可以存場景（要在報告寫明）。
2. 不靠身體染色，改成套在身上的甲件，所有體型都要有效。依身體實際大小縮放，許褚（大）和諸葛亮（小）都要服貼，不浮空、不穿模，不擋臉、名牌和版本徽章。
3. 火焰、電光直接用烈火將軍、閃電將軍的貼圖和粒子參數，改顏色，不要自創。
4. 順序：**魔化 → 神聖 → 雷霆 → 黃金**。每一版做完先給使用者看圖，使用者點頭才做下一版。
5. 每一版都要拍和將軍並排的對照圖，以將軍為標準打分。過去工人的自評一直比審查高 2～3 分，請嚴格自評。

### 效能與限制
- 所有特效都在客戶端產生，放在模型裡面（模型跟著押送一起移動，被移除時特效一起消失）。
- 每隻模型全開時：粒子率約 ≤40/s（魔化可放寬到約 60/s）、Beam ≤ ~25 條。不要用 Highlight（同畫面上限 31 個）；Light 盡量不用。36 隻同時在場要順暢。
- 加上的零件一律：`Massless`，`CanCollide`／`CanTouch`／`CanQuery` 設 false，`CastShadow` 設 false，用 WeldConstraint 焊在身體部位上。
- 不能弄壞：「綁走」ProximityPrompt、押送鐵鍊、名牌、碰撞群組。

### 測試方法（v4 用過，有效）
- Play 後在伺服器端 `require` profile 和 displayService，改記憶體裡的 profile（給自己的展示台放異變武將），再呼叫 `displayService.refreshCity(userId)`，就會建出真正的展示台。
- 或者在暫存資料夾用 `generalModel(charId, color)` 建測試模型，加上 `MutationId` 屬性和 `MutationFx` 標籤。測完一定要刪掉。

### 每版必拍的證據圖（存到 `scratch-shots/`，自己逐張打開檢查後才回報）
- 城裡鏡頭（約 45 studs）五隻並排：間距拉開，名牌不可重疊。
- 正面近照（約 10 studs，名牌完整）、背面、側面。
- 和將軍並排的對照圖。
- 許褚和諸葛亮兩種體型。
- 約 100 studs 遠景。
- 動態連拍 3 張，間隔約 0.15 秒。
- 魔化另外拍臉部特寫（眼睛、角）和腳下。

### 評分表（每項 1–10，全部 ≥8 才算過）
1. 城裡鏡頭一秒內認得出版本，靠形狀而不只是顏色。
2. 逐階華麗感正確。
3. 工藝細緻：沒有平板圓盤、沒有貼紙感、貼圖清晰、沒有方形邊。
4. 該版的使用者要求全部做到（見上面「使用者的方向」）。
5. 大小體型都服貼，不擋臉、名牌和徽章。
6. 和將軍並排比，品質相當。
7. 遠近切換、低畫質、清除、效能、綁走與押送都沒壞。

### 完成後
四版都被使用者接受後：在真實展示台驗證名牌、36 隻效能、押送跟隨、低畫質，再請使用者決定是否 commit。
