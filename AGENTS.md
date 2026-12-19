# 交接文件（給 Codex，2026-12-18）：武將異變特效

主公城池（sanguo-lord-city）：Roblox 遊戲。主公帶三國武將回城產金幣，玩家互相偷武將。
設計在 `docs/DESIGN.md`（異變看第 10 節，約 238–330 行），步驟在 `PLAN.md`（看 11f）。**開工前先讀這兩份和本文件。**

## 跟使用者溝通（重要）
- 一律用**繁體中文**回覆，包含進度和報告。句子短、白話。
- 一次只問一個決策問題。
- 使用者非常重視美術品質（「最高品質」「要細緻」），也要求**省 token**：不重複截圖、不重複讀大檔、報告精簡。
- commit 只在使用者要求時做，訊息用繁中，不加 Co-Authored-By。**push 要等使用者當次明確說「推」。**
- 畫面工作：先自己在 Studio 驗證，截圖存成 PNG 給使用者看（路徑寫清楚），不要只給數字。有沒驗證到的項目要直說「未驗證」，不可說完成。
- 數值微調（位置、大小、角度）可以請使用者在 Studio 調好把數字貼回來，不要一輪一輪猜。

## 工具鏈
- roblox-ts ＋ Rojo。程式在 `src/client`、`src/server`、`src/shared`。
- PowerShell 先重載 PATH：
  ```
  $env:Path = [Environment]::GetEnvironmentVariable('Path','Machine') + ';' + [Environment]::GetEnvironmentVariable('Path','User')
  cd C:\Users\Johnny\sanguo-lord-city
  npm.cmd run build     # rbxtsc + check-locals，必須 0 錯誤、check-locals OK
  ```
- Rojo 埠 **34873**：雙擊 `dev-roblox.cmd`（只在沒跑時才開，不要自己關／重開 rojo serve）。Studio 開本機檔 `lord-city.rbxl`，**編輯模式**下 外掛程式 → Rojo → Connect。
- 改了沒效果時依序查：34873 有沒有在聽 → Studio 編輯模式 Rojo 有連上 → 停止再重新 Play（Play 中不會換新程式）→ 用 `script_grep` 搜新程式關鍵字。
- 測試用「測試（F5）」，不要用「執行（F8）」。
- Luau 限制：一個檔最外層最多 200 個 local（check-locals 超過 180 會讓 build 失敗）；變數不能叫 `next`。

## Roblox Studio MCP
- 啟動指令：`cmd.exe /c %LOCALAPPDATA%\Roblox\mcp.bat`（Studio 要先打開）。每次先 `list_roblox_studios` 取 studio_id，選 lord-city 那個。
- 截圖給使用者：用 `tools/snap-studio.ps1 -Name <檔名>`（把 Studio 視窗存成 PNG 到 `scratch-shots/`），先用 execute_luau 擺好鏡頭。
- 上傳圖片：`upload_image` 只吃 http 網址。在圖檔資料夾開臨時 http 伺服器（例如 `python -m http.server 8765`），傳 `http://localhost:8765/xxx.png`，用完關掉。新上傳的圖要等 Roblox 處理完才會顯示（期間是空白或方框）。
- 3D 生成：`generate_mesh`（文字描述）效果較好；`generate_material` 可做材質。
- **除錯屬性和測試物件只在 Play 中設**，不可留在編輯模式（會被存進場景）。Workspace 的 `DebugQuickStart=2` 是要保留的，不要刪。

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

## Roblox 3D 美術流程更新（優先於前文衝突條文）

### Agent Efficiency
- 預設單一代理，只有使用者明確要求才開子代理。日常搜尋、修改和驗收由同一人完成，合併相關操作，避免輪詢狀態。
- 前文派工及指定 checker 的要求只在明確要求派工時生效。若 hook 阻擋本人截圖，回報未驗證，不繞過或自行開代理。

### Context Management
- 一次一個部件或里程碑。開工文件讀一次，後續只讀有變動或相關的函式、行段，不反覆讀 PLAN.md、AGENTS.md。限制工具輸出長度。
- 完成時簡短交接變更、驗證、未決事項，建議下個大型里程碑另開對話。

### Roblox Studio MCP
- 能重用就沿用連線，首次選定 Studio ID 後快取，失敗時重新確認。合併 Luau 操作，在 Studio 內篩選、計算，只回傳精簡結構化結果。禁止輸出整個 Workspace 或 DataModel。避免重啟試玩。

### Visual QA
- 每項工作只由一人看圖。固定鏡頭與燈光，先量數值再看圖。裁切角色或部件，以 SHA-256 去重，已看過的相同圖片不再載入。適合時合併多視角預覽。
- 預設自主微調兩輪，品質標準不變。仍有問題就列出未通過項目，使用者明確要求時繼續細修。

### Source Code
- 以 TypeScript 原始碼為準。優先調整參數，局部修改保留其他幾何和特效，不重寫整個模組。

### Reporting
- 用繁體中文精簡回報修改部件和驗證結果，不貼完整原始碼。

### 主城驗收
- Claude Code 的截圖限制依 .claude/settings.json 執行。Codex 遵守自身有效的 Hook，無限制時由單一代理現場驗收。專用試玩開始或換角時在 Server 執行 tools/qa-stage.luau，預設魔化趙雲，可在同一段程式前加 local qaChar,qaMutation="xuchu","gold"。使用 python -B tools/qa-round.py --session demon-zhaoyun-1219 front,side,back。沿用 1543×1020 視窗、1236×583 或 1237×585 視口與鎖定鏡頭，驗收完結束專用試玩。
- 離線用 --images 正面.png 側面.png 背面.png，保留輸入範圍。--mode normal/detail/preserve 限高 384/640/原尺寸，不放大。現場 --padding armor/demon/vfx 外擴 16%/35%/60%，預設 normal、demon。
- 同一項美術工作每次執行（含跨對話、重試與離線重驗）必須沿用相同 --session ID，交接時記下 ID。新工作才換 ID。確認合圖後執行 python -B tools/qa-round.py --accept 輪次ID，才略過同 Session 同尺寸已驗收圖。--force 重看。每輪尺寸、位元組、耗時和呼叫數在 scratch-shots/rounds/rounds.jsonl。
