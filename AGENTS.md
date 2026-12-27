# 主公城池（拐將城）開發規則

Roblox 遊戲：主公帶三國武將回城產金幣，玩家互相偷武將。

## 開工讀什麼（省 token）
- 只讀本檔。其他文件先 `grep -n "^#"` 看標題，再讀相關段落，**不要整份讀**。
- `PLAN.md`：進行中的步驟。做完的在 `PLAN-archive.md`。
- `docs/AI-HANDBOOK.md`：第 4 節程式地圖（要改什麼去哪找）、第 5～12 節各類踩過的坑、第 15 節驗收工具。
- `docs/DESIGN.md`：遊戲設計。`docs/handoff-mutation-1218.md`：只有做異變外觀才讀。
- 沒被要求時不要改：`src/shared/mutationRules.ts` 的數值、三位付費將軍模組（`inferno*`、`lightning*`、`gale*`）、裝備模組（`gear*`）。可以 import。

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
- **除錯屬性和測試物件只在 Play 中設**，不可留在編輯模式（會被存進場景）。場景檔不保留 `DebugQuickStart`（12-25 起移除，按 Play 會進教學）。要跳過教學時，由同一支腳本在 Edit 設 `DebugQuickStart=2` → 啟動 Play → 馬上在 Edit 清成 nil（出錯也要清），期間不可存場景。

## Roblox 3D 美術流程更新（優先於前文衝突條文）

### Agent Efficiency
- **Claude Code**：依工作類型派工，細則以全域 CLAUDE.md 第 3 節為準。3 個檔案內的清楚修改、同檔連續修改自己做；Studio 試玩、量測、拍圖派一個工人，一次一個場景；看圖派獨立審查員。簡單、大量的派 Haiku，複雜的派 Sonnet。
- **Codex**：維持單一代理，使用者明確要求才開子代理。若 hook 阻擋本人截圖，回報未驗證，不繞過。
- 兩者都要合併相關操作，避免輪詢狀態。

### Context Management
- 一次一個部件或里程碑。開工文件讀一次，後續只讀有變動或相關的函式、行段，不反覆讀 PLAN.md、AGENTS.md。限制工具輸出長度。
- 完成時簡短交接變更、驗證、未決事項，建議下個大型里程碑另開對話。

### Roblox Studio MCP
- 能重用就沿用連線，首次選定 Studio ID 後快取，失敗時重新確認。合併 Luau 操作，在 Studio 內篩選、計算，只回傳精簡結構化結果。禁止輸出整個 Workspace 或 DataModel。避免重啟試玩。

### Visual QA
- 每項工作只由一人看圖（Claude Code 是審查員，Codex 是本人）。固定鏡頭與燈光，先量數值再看圖。裁切角色或部件，以 SHA-256 去重，已看過的相同圖片不再載入。適合時合併多視角預覽。
- 預設自主微調兩輪，品質標準不變。仍有問題就列出未通過項目，使用者明確要求時繼續細修。

### Source Code
- 以 TypeScript 原始碼為準。優先調整參數，局部修改保留其他幾何和特效，不重寫整個模組。

### Reporting
- 用繁體中文精簡回報修改部件和驗證結果，不貼完整原始碼。

### 主城驗收
- Claude Code 的截圖限制依 .claude/settings.json 執行。Codex 遵守自身有效的 Hook，無限制時由單一代理現場驗收。專用試玩開始或換角時在 Server 執行 tools/qa-stage.luau，預設魔化趙雲，可在同一段程式前加 local qaChar,qaMutation="xuchu","gold"。使用 python -B tools/qa-round.py --session demon-zhaoyun-1219 front,side,back。沿用 1543×1020 視窗、1236×583 或 1237×585 視口與鎖定鏡頭，驗收完結束專用試玩。
- 離線用 --images 正面.png 側面.png 背面.png，保留輸入範圍。--mode normal/detail/preserve 限高 384/640/原尺寸，不放大。現場 --padding armor/demon/vfx 外擴 16%/35%/60%，預設 normal、demon。
- 同一項美術工作每次執行（含跨對話、重試與離線重驗）必須沿用相同 --session ID，交接時記下 ID。新工作才換 ID。確認合圖後執行 python -B tools/qa-round.py --accept 輪次ID，才略過同 Session 同尺寸已驗收圖。--force 重看。每輪尺寸、位元組、耗時和呼叫數在 scratch-shots/rounds/rounds.jsonl。
