---
name: anim-check
description: 檢查 Roblox 動畫的實際效果。製作或修改任何角色動畫、武器動作、技能招式之後使用，或使用者說「檢查動畫」「動作怪怪的」「槍不在手上」「腳在滑」時使用。透過 Studio MCP 在 Play 模式逐格取樣數據、產生三視角殘影圖、慢速錄影轉格圖，用證據判斷動畫是否正確，而不是猜。
---

# anim-check：Roblox 動畫檢測

目的：讓你**看得到**動畫，用數據和畫面當證據，不要盲改 CFrame。

## 鐵則

1. **沒有證據不准說「已修正」或「已驗證」。** 證據 = probe 數據、ghost.png、sheet.png。
2. **先診斷再修改。** 問題出現時先跑 probe 找出是哪一格、哪個點出錯，再決定改哪裡。
3. **同一個問題修了 2 輪還沒好 → 停止微調數字。** 回頭檢查架構（關節接法、IK、骨架軸向），並向使用者說明。
4. **分層檢查，省 token。** 第 1 層沒過就不要拍圖；第 2 層沒過就不要錄影。
5. **品質判斷交給 `animation-reviewer` subagent**，只給它輸出檔案和動作規格，不要給它你的修改過程。
6. **主 agent 不看圖（本專案規定）。** 主 agent 只讀 probe.json、Output 文字和 report.md，**絕對不要用 Read 打開 ghost.png／sheet.png**，也不要呼叫 screen_capture／video_capture。
   capture.ps1 可以跑（跟 tools/snap-studio.ps1 一樣只存檔），存好後把 PNG 的完整路徑給使用者看；看圖判斷交給 `animation-reviewer`，需要互動檢查畫面則派 `studio-checker`（給 YES/NO 清單，只收文字）。

## 前置條件（每個 session 第一次使用時確認）

- Claude Code 跑在開著 Roblox Studio 的 Windows 電腦上。
- Studio MCP server 已連線（Studio → Assistant → Manage MCP Servers）。先列出可用的 Studio MCP 工具，確認有：
  - 在編輯模式執行 Luau，或修改腳本內容
  - 開始／停止 Playtest
  - 讀取 Output 視窗輸出
- ffmpeg：用 PATH 上的 ffmpeg；找不到時 capture.ps1 會改用 `C:\Users\Johnny\Documents\ffmpeg.exe`（本機已有，8.1.2）。
- 缺少任何一項 → 告訴使用者缺什麼。如果無法控制 Playtest，請使用者手動按 F5，並把 Output 中 `ANIMCHECK_` 開頭的行貼回來。

## 安裝到 Studio（只需一次）

把 `luau/` 裡的三個檔案建立成 Studio 物件：

| 檔案 | Studio 位置 | 類型 |
|---|---|---|
| `AnimCheck.luau` | `ReplicatedStorage.AnimCheck` | ModuleScript |
| `AnimCheckConfig.luau` | `ReplicatedStorage.AnimCheckConfig` | ModuleScript |
| `AnimCheckClient.client.luau` | `StarterPlayer.StarterPlayerScripts.AnimCheckClient` | LocalScript |
| `AnimShot.luau` | `ReplicatedStorage.AnimShot` | ModuleScript（拍驗證照：關特效、隱藏遮擋物、自動取景、曝光） |

`luau/examples/SpearProbe.luau` 是閃電長槍的逐格量測範例（swing-twist 手腕角、前臂扭轉、腳滑、手到握點距離），做新動作時照它的模式寫一支 probe，不要從零開始。

用 Studio MCP 執行 Luau 建立（設定 `.Source`），專案若用 Rojo 則放進對應的資料夾。
AnimCheckClient 有 `RunService:IsStudio()` 保護，且 `Enabled = false` 時不會執行，不影響正式遊戲。

## 流程

### 0. 設定

修改 `ReplicatedStorage.AnimCheckConfig`：
- `Enabled = true`
- `AnimationId`、`Name`、`HitFrame`
- `Points`：路徑必須是角色身上**實際存在**的物件。先用 MCP 讀取角色結構確認，不要假設。
- `Attach` / `Feet` / `Paths`：依動作類型選擇（見下方範例）

### 1. 數據檢測 + 2. 殘影圖（同一次 Playtest）

1. `Mode = "probe+ghost"`，開始 Playtest。
2. 讀 Output，等到 `ANIMCHECK_END`，取出 `ANIMCHECK_BEGIN` 後面的 JSON，存成 `anim-check-out/<Name>/probe.json`。
3. 出現 `ANIMCHECK_ERROR` → 修正設定或安裝問題，不要繼續。
4. 判讀數據：
   - `missingPoints` 不為空 → 路徑錯誤，先修設定。
   - `attach[].pass = false` → 看 `badFrames`、`maxErr`，就是脫手的格數和距離。
   - `feet[].slideFrames` → 滑步的格數。
   - `paths[].deviationRatio` → 刺擊類動作應該 < 0.05（接近直線）；揮砍類本來就是弧線，不用這項。
   - `paths[].peakSpeedFrame` 應該在命中格或前 1 格。
   - `hit.diff` 不在 ±1 內 → 命中時機和設計不符。
   - `markers` 的格數要和 `HitFrame` 對得上。
5. **數據有失敗項目** → 停止 Playtest，回報問題，先修再重跑。**不要拍圖**。
6. **數據全部通過** → 等 `ANIMCHECK_GHOST_READY`，執行：
   ```
   powershell -ExecutionPolicy Bypass -File .claude/skills/anim-check/scripts/capture.ps1 -Mode still -Name <Name>
   ```
   **不要自己讀圖**：把 `anim-check-out/<Name>/ghost.png` 的完整路徑給使用者，並交給 `animation-reviewer` 看。如果使用者或 reviewer 說圖中有 Studio 面板，加上 `-Crop "w:h:x:y"` 重拍。
7. 停止 Playtest。

### 3. 慢速錄影（最後確認，或使用者要求時才做）

1. `Mode = "record"`，`Record.View` 選擇視角，開始 Playtest。
2. 等 `ANIMCHECK_RECORD_READY loop_seconds=X`。
3. 執行（`-Seconds` 設為 X，剛好錄完一輪）：
   ```
   powershell -ExecutionPolicy Bypass -File .claude/skills/anim-check/scripts/capture.ps1 -Mode record -Name <Name> -Seconds <X> -Tiles 24
   ```
4. **不要自己讀圖**：把 `anim-check-out/<Name>/sheet.png` 的完整路徑給使用者，並交給 `animation-reviewer` 看（每格左上角的 `F##` 是動畫格數）。
5. 停止 Playtest。

### 4. 收尾

- `AnimCheckConfig.Enabled = false`
- 寫出報告 `anim-check-out/<Name>/report.md`（格式見下方）
- 交給 `animation-reviewer` 審查：只給報告路徑、圖片路徑和動作規格；報告裡的殘影圖／格圖觀察欄由 reviewer 的文字結果填入，主 agent 不自己描述畫面

## 程序式姿勢（IK／Transform 直接寫）快速流程

本專案很多動作不是 Animation 資產，而是程式每格寫 Joint.Transform（例：lightningSpearPose.ts）。AnimCheckConfig 的 probe 用不上，改用下面的順序。
2026-12-03 閃電長槍花了很多輪，大部分是可以先避免的。

### A. 動手前（一次算清楚，不要邊做邊猜）
1. **先算夠不夠得到**：量上臂＋前臂長、肩到握點距離。距離／臂長 > 0.95 → 手會被夾住、刺擊會被截成 0。
   一開始就決定架構：前手可沿槍桿滑動、刺擊距離由**弓步＋腿 IK** 提供，不要只靠手臂伸。
2. **列出看得到的每個配件掛在哪裡**：披風、裙甲、肩甲等若焊在隱藏的原始身體上，骨盆移動時它們不會跟著（這次披風就是）。要一併位移或改焊接。
3. **調整值全部做成 template 屬性**（例：TwoHandGripOffset、LungeStep、HeadLookMax），程式讀屬性、沒有就用常數。之後在一次 execute_luau 裡掃多組值，不用每改一個數字就 build＋sync。
4. **頭要看武器方向**：所有持武器姿勢都加頭部 look-at（有角度上限），不要等使用者說「臉沒轉」。

### B. 第 1 層：一支 probe 量完全部（照 examples/SpearProbe.luau）
用一個 0..1 屬性凍結某一格，逐格量下面全部，輸出**一行摘要**＋需要時再印逐格：
- 手到握點距離（≤0.02）、兩手間距
- 手腕 swing ≤ 30°、前臂扭轉 ≤ 120°（用 swing-twist 分解，不要只看總角度）
- 手肘／膝蓋是純鉸鏈、不反折；膝角合理（後腿約 150°、前腿約 130°）
- 腳底漂移（支撐腳 ≤0.03）
- 武器、手臂與軀幹／披風／腿的重疊：GetPartsInPart，排除本來就相連的關節
- 披風下緣離地高度（每一格都 ≥ 0）
- 頭部朝向與武器方向的夾角
- 身體前傾角、槍尖前進距離、最遠點在哪一格（應等於命中格）

**已知不可靠**：用 raycast 判斷「點在 mesh 裡面」——碰撞外形不完整，連軀幹中心都測不到。用之前先做 sanity check（拿一個一定在裡面的點測），失敗就放棄這招。

### C. 第 2 層：拍照（數據全過才拍）
用 `ReplicatedStorage.AnimShot`：
- `S.fxOff(gear)`：粒子、**Beam**、Trail、Light 全關（舊 fxOff 漏了 Beam）。
- `S.frame(points, dir, root.CFrame)`：用 WorldToViewportPoint 自動取景到安全框（x 0.06–0.94、y 0.06–0.66，避開下方按鈕列）。3D 視窗比 Studio 視窗小，不要用視窗大小手算。
- **待機／命中成對的圖必須同一台相機**：frame 一次，拍完兩張才換角度。換了相機，reviewer 會把相機位移誤判成身體沒動。
- `S.exposure(1.5)`：正面圖常太暗看不出手肘。
- 檢查肢體時 `S.hide({肩甲, 披風})` 拍一張透視圖，另外**一定**再拍一張正常外觀圖。
- 角度至少：正面、左前、右側、左前俯視；每個硬性項目要有一張看得清楚的圖，否則就是未驗證。
- 截圖：`tools/snap-studio.ps1 -Name xxx`，**不要加 -Front**（使用者在用別的視窗時會自動改用 PrintWindow，不搶焦點）。
  多張圖用一個 Luau task.spawn 排程（每 4 秒換一個狀態）配 PowerShell 迴圈每 4 秒存一張。
- 手的顏色要跟槍桿、盔甲、背景有對比；黑拳頭在暗色盔甲前等於看不見。

### D. 審查與使用者
- 派 animation-reviewer 時一定附上：規格、第 1 層量測數字、**已經通過的項目（不要重審）**、每張圖隱藏了什麼、相機是否成對。
- 「好不好看」的品味問題（手要多開、腳步多大）**直接把圖給使用者看**，不要讓 reviewer 來回好幾輪。
- 同一問題 2 輪沒好就換架構（鐵則 3）。這次的例子：前手夾死 → 改成前手沿槍滑；刺不遠 → 加弓步，而不是繼續調手臂數字。
- 任何硬性項目還是未驗證，就不能說完成（見鐵則 1）。

## 報告格式

```markdown
# <Name> 檢測報告

## 規格
長度 N 格 @30fps｜預期命中格 X｜動作意圖：一句話

## 第 1 層：數據
| 項目 | 結果 | 證據 |
|---|---|---|
| 右手握點 | ✅/❌ | maxErr 0.42 @F8，脫手格 7-9 |
| 左腳滑步 | ✅/❌ | slideFrames 12-14，maxSlide 0.3 |
| 槍尖直線度 | ✅/❌ | deviationRatio 0.03 |
| 命中時機 | ✅/❌ | 最遠格 F9，預期 F9 |
| 事件標記 | ✅/❌ | Hit@F9 |

## 第 2 層：殘影圖
ghost.png — 觀察：（剪影、弧線、重心、發力順序）

## 第 3 層：錄影格圖
sheet.png — 觀察：（未執行請寫「未執行」）

## 未驗證項目
（例如：特效同步、多人連線下的表現）

## 問題與下一步
1. 最嚴重的問題 + 具體修法（改哪個關節、哪幾格、改多少）
```

## 常見動作的設定範例

**雙手長槍刺擊**：`Attach` 雙手對握點；`Paths` 用 Tip 並設定出槍區間；`Feet` 兩腳。

**單手劍揮砍**：`Attach` 只放右手；`Paths` 用劍尖，只看 `peakSpeedFrame`，不看直線度。

**射門**：`Points` 加上右腳（踢球腳）；`Paths` 用踢球腳，`HitPoint` 設為踢球腳；`Feet` 只放支撐腳（踢球腳會離地，不用檢查滑步）。

**待機站姿（循環）**：`Attach` 檢查雙手；`Feet` 兩腳都應該完全沒有滑動；另外比較第 0 格和最後一格的 ghost，確認循環接得上。

## 已知限制

- 數據取樣是暫停後逐格設定 `TimePosition`，跟正常播放的混合（blend）不同；循環和過渡的問題要看第 3 層。
- `KeyframeSequenceProvider` 讀不到標記時，`markers` 會是 `"unavailable"`，此時改用 Animation Editor 人工確認。
- 殘影圖沒有材質貼圖，只看剪影和姿勢。
