# 主公的城｜AI 開發接手手冊

整理日期：2026-12-23，對應提交 `38b7946`。
讀者：第一次接手這個專案的 AI（Claude Code）和它的使用者。

內容來自開發期間的工作紀錄、除錯結果和驗收結論。原始紀錄 `PLAN.md` 不在 git 裡，所以重要的都抄在這裡。

**給人類協作者**：clone 之後，對你的 Claude 說這句就能開始：

> 先讀 docs/AI-HANDBOOK.md 全文，照第 2 節檢查我的環境，缺什麼告訴我，先不要改程式。

---

## 目錄

1. [五分鐘進入狀況](#1-五分鐘進入狀況)
2. [第一次設定環境](#2-第一次設定環境)
3. [不能違反的規則](#3-不能違反的規則)
4. [程式地圖](#4-程式地圖)
5. [坑：建置、Rojo、Luau](#5-坑建置rojoluau)
6. [坑：Studio MCP 與自動測試](#6-坑studio-mcp-與自動測試)
7. [坑：貼圖、模型、特效](#7-坑貼圖模型特效)
8. [坑：角色、動畫、武器](#8-坑角色動畫武器)
9. [坑：戰鬥與 NPC](#9-坑戰鬥與-npc)
10. [坑：存檔、偷將、防複製](#10-坑存檔偷將防複製)
11. [坑：介面與手機](#11-坑介面與手機)
12. [坑：音效](#12-坑音效)
13. [美術與手感的標準](#13-美術與手感的標準)
14. [怎麼跟 AI 合作最有效](#14-怎麼跟-ai-合作最有效)
15. [除錯開關與驗收工具](#15-除錯開關與驗收工具)
16. [兩人協作](#16-兩人協作)
17. [目前進度與未驗證項目](#17-目前進度與未驗證項目)
18. [附錄：studio-checker 代理](#18-附錄studio-checker-代理)

---

## 1. 五分鐘進入狀況

**遊戲**：Roblox 多人遊戲。玩家是三國主公，出城打怪、收服武將，把武將放在城裡賺金幣。線上玩家可以互相偷武將、追回、復仇。目標玩家是小學生。

**技術**：roblox-ts 3.0 寫 TypeScript，編譯成 Luau，再由 Rojo 7.7.1 同步進 Roblox Studio。

```
src/*.ts  --rbxtsc-->  out/*.luau  --rojo serve(34873)-->  Studio 裡的 lord-city.rbxl
```

**兩種東西分開存放**：

| 內容 | 在哪裡 | 怎麼改 |
|---|---|---|
| 程式 | `src/` | 改 TypeScript，不要改 `out/`，也不要在 Studio 裡改腳本 |
| 3D 模型範本、部分素材 | `lord-city.rbxl` | 只能在 Studio 編輯模式改，再存檔 |

`lord-city.rbxl` 裡有 Rojo 不管的模型（例如 `ReplicatedStorage.LookMeshes`、`MutationFxAssets`），**只靠程式碼重建不出來**。

**文件的可信度**（互相衝突時，照這個順序相信）：

1. 程式碼和 `src/shared/` 的數值表
2. 本文件
3. `docs/DESIGN.md`：玩法方向可信，但有些數值已改（見下表）
4. `AGENTS.md`：開發規則、工具鏈和驗收流程。舊的異變任務已搬到 `docs/handoff-mutation-1218.md`
5. `README.md`：啟動步驟可用。「世界是空的」「按 F8 開試衣間」已過時
6. `docs/PLAN-1218-舊版.md`：歷史資料，只有偷將轉移帳本的設計細節仍值得看

**已知的新舊差異**：

| 項目 | 舊文件 | 現況 |
|---|---|---|
| 異變階級 | 一般／黃金／雷霆／神聖／魔化 | 一般／白銀／黃金／雷霆／魔化。神聖已移除，舊存檔的神聖轉成雷霆 |
| 收入倍率 | 1／1.5／2／3／5（神聖版名稱） | 同樣倍率，對應新的五階，見 `mutationRules.ts` |
| 搬運武將 | 移速 80%，被打中就掉落 | 移速 65%，原主打 3 下搶回，搬進自己城門就完成 |
| 收服資格 | 最後一擊的人 | 貢獻達門檻的人都有資格 |
| 試衣間 | F8 | 左上按鈕或 `P`（F8 在 Studio 是「執行」） |

---

## 2. 第一次設定環境

### 安裝

目前的開發環境是 Windows 11。工具腳本用到 PowerShell 和 Win32 API，**macOS 只能跑建置和 Rojo，截圖工具不能用**。

- Git、Node.js（目前用 26）、Python 3（驗收工具只用標準函式庫）
- Roblox Studio
- Rojo **7.7.1**，裝好後執行 `rojo plugin install`
- ffmpeg：只有錄影檢查動畫時需要

```powershell
git clone https://github.com/johnnyliao/sanguo-lord-city.git
cd sanguo-lord-city
npm install
npm.cmd run build     # 必須 0 錯誤，最後一行是 check-locals: OK
```

### 每次開工

1. 雙擊 `dev-roblox.cmd`。它會開 `rojo serve`（埠 34873）和自動編譯，已經在跑的不會重開。
2. Studio 開 `lord-city.rbxl`。**檔名不要改**，驗收工具靠檔名找視窗。
3. 在**編輯模式**按 外掛程式 → Rojo → Connect，埠 34873。
4. 按 **F5（測試）**。不要用 F8（執行）。

### 讓 Claude 操作 Studio

Studio 要先打開，並在 Assistant 的 MCP 設定裡啟用 Studio MCP。啟動指令是：

```
cmd.exe /c %LOCALAPPDATA%\Roblox\mcp.bat
```

有些 Studio 版本沒有 `mcp.bat`，只有 `StudioMCP.exe`，放在 Studio 的版本資料夾裡。這時把環境變數 `ROBLOX_STUDIO_MCP` 設成它的完整路徑，`tools/qa_studio.py` 會改用它。要用**正在執行的那個版本**的檔案，Studio 更新後路徑會變。

### 換一台電腦會卡住的地方

| 症狀 | 原因 | 解法 |
|---|---|---|
| Claude 截圖被 hook 擋下，而且沒有人可以截 | `.claude/settings.json` 的 hook 只放行名為 `studio-checker` 的子代理，但這個代理的定義不在 repo 裡 | 照[附錄](#18-附錄studio-checker-代理)建立檔案 |
| GM 面板顯示「無權限」 | 本機檔的 GM 權限寫死一個測試帳號 | 把自己的 Roblox UserId 加進 `src/server/gm.server.ts` 的 `GM_USER_IDS`。這也會給正式服權限，先跟專案擁有者說 |
| 試衣間顯示「預覽中，未擁有」 | 創作者權限看 `game.CreatorId`，本機檔是 0 | 正常，仍可預覽外觀，只是不能穿上出戰。只有遊戲擁有者的帳號在已發佈的遊戲裡會自動擁有全部 |
| 動畫、音效、模型載不出來 | 素材屬於別的帳號，沒有使用權 | 看輸出視窗的 ID，請擁有者分享素材 |
| `tools/fit-spear.mjs`、`build-spear-clip.mjs` 失敗 | 預設的 ffmpeg 路徑是原作者的電腦，參考影片格也在沒進 git 的 `scratch-shots/` | 設環境變數 `FFMPEG`，並向擁有者要參考檔。平常不需要跑，成品 `spearClip.ts` 已在 git |
| 文件提到的 `scratch-shots/…` 圖片找不到 | 截圖不進 git | 正常，自己重拍 |

---

## 3. 不能違反的規則

### 工作方式

1. **沒有證據，不說「完成」或「已修好」。** 沒驗到的項目直接寫「未驗證」。
2. **請人試玩之前，自己先在 Studio 驗過。** 也要先想過這個改動影響到誰：自己、其他玩家、NPC、被偷的一方。
3. **先找原因再改。** 同一個問題修兩輪沒好，就停止調數字，回頭檢查架構。
4. **只改被要求的部分。** 不順手重寫整個模組。
5. commit 訊息用繁體中文，不加 `Co-Authored-By`。使用者要求才 commit 和 push，不可強推。

### 程式

6. **伺服器決定一切結果。** 客戶端只送意圖，傷害、金幣、所有權都由伺服器算。
7. **數值放在 `src/shared/` 的設定表**，不寫死在邏輯裡，也不要兩邊各寫一份。
8. **存檔用 UserId 當 key。** 改存檔格式要能讀舊檔，並更新遷移自測。
9. **不要加「如果是 Studio 就跳過存檔」的分支。** 原因見第 10 節。
10. 輸入用 `InputContext`／`InputAction`，不要用 `ContextActionService`。

### Studio

11. **除錯屬性和測試物件只在 Play 中建立。** 留在編輯模式會被存進場景。曾經有一個忘了清掉的屬性，讓主公完全不能動。
12. **場景檔不保留 `DebugQuickStart`（12-25 起移除）。** 按 Play 會進教學。要跳過教學時，由同一支腳本在 Edit 設 `DebugQuickStart=2` → 啟動 Play → 馬上在 Edit 清成 nil（出錯也要清），期間不可存場景。
13. **不要用腳本改寫或重新產生 `lord-city.rbxl`。**

### 美術

14. **所有套裝和階級的披風長度固定 0.92**（`gearWear.ts`）。
15. **顏色跟著套裝主題走，不跟階級走。** 階級靠輪廓、零件數量、金屬邊和特效區分。
16. 造型要原創，可以參考氣質，不可以複製其他遊戲的角色。第三方素材要在 `docs/THIRD-PARTY.md` 記錄來源和授權。

---

## 4. 程式地圖

### 入口

- 伺服器：`src/server/main.server.ts` 載入各服務。`profileService.server.ts`、`outfitShop.server.ts` 等 `.server.ts` 會自己啟動。
- 客戶端：`src/client/main.client.ts` 和其他 `.client.ts`。

### 要改什麼，去哪裡找

| 功能 | 規則／數值（shared） | 伺服器 | 客戶端 |
|---|---|---|---|
| 普攻、大招 | `fieldCombat`、`spearCombo`、`thousandSlashes`（劍）、`thunderLances`（槍）、`chargedBeam`（扇） | `fieldCombatService` | `fieldCombat.client`、`fieldFx`、`comboStrokes`、`stormStrokes`、`spearClipPose` |
| 打擊回饋 | — | — | `fieldImpact` |
| 自動對準 | `fieldSight` | `fieldCombatService` | `fieldAim` |
| 敵人、野生武將 | `generals` | `enemies`、`wildGenerals`、`contribution` | — |
| 收服 | `captureRules` | `captureService` | `captureShow.client`、`recruitCard` |
| 城地、展示台、收入 | `city`、`mapLayout` | `plotService`、`displayService`、`worldMap`、`cityArt` | `cityUi` |
| 城門 | `gateRules` | `gateService` | — |
| 偷將、復仇 | `stealRules`、`transferRules` | `stealService`、`transferLedger` | `stealUi`、`stealHitFx`、`escortChain` |
| NPC 太守 | — | `npcCities`、`npcRaid`、`raidCombat`、`escortRig` | — |
| 異變 | `mutationRules`、`merge`、`mutationVisual` | `merge.server`、`mutationWeapons.server` | `mutationLooks`、`demon*`、`silverLook`、`goldArmor`、`mutationEyes` |
| 隨行武將 | `companionRules` | `companion` | — |
| 存檔 | `profileTypes`、`loadout` | `profile`、`profileService.server`、`stores` | — |
| 簽到、新手包 | `daily`、`starterPack` | `dailyService`、`outfitShop.server` | `daily.client`、`starterPack.client` |
| 世界事件 | `worldEvents` | `worldEvents` | `worldEvent.client` |
| 主畫面 | — | — | `hudLayout`（位置）、`hudArt`（外觀）、`hudMenu`、`notice`（提示） |
| 教學、軍師 | `tutorialNet` | `tutorial` | `worldGuide`、`guide*`、`tutorialUi.client` |

`src/shared/combat/` 是從舊足球專案複製來的純資料與數學函式，已不再同步。

### 動作時間只有一份

命中時間由畫面和伺服器共用同一個常數，例如 `SWORD_CONTACT`、`FAN_CONTACT`、`SPEAR_CONTACT`。大招的時間、範圍、擊數也各自只讀一張共用表。**只改動畫不改表，或只改表不改動畫，都會讓「看到打中」和「真的扣血」對不上。**

---

## 5. 坑：建置、Rojo、Luau

### 「程式改了，遊戲沒變」

編譯成功不代表 Studio 已更新。依序檢查：

1. 埠 34873 有沒有在聽。沒有就執行 `dev-roblox.cmd`。
2. Studio 是不是在**編輯模式**，Rojo 有沒有 Connect。Play 中按 Connect 會報 `Http requests can only be executed by game server`。
3. 停止後重新 Play。**Play 中不會換新程式。**
4. 用 `script_grep` 搜新程式的關鍵字。伺服器程式要在編輯模式搜，Play 中只看得到客戶端。

### 限制與雷區

| 坑 | 解法 |
|---|---|
| Luau 一個檔最外層最多 200 個 local | `check-locals` 超過 180 就讓 build 失敗。拆檔，或用 `import * as C from "./x"` 減少變數數量 |
| 變數叫 `next` 會出錯 | 換名字，例如 `following` |
| `LuaTuple` 用強制轉型回傳，會被編成 `unpack(...)`，`UpdateAsync` 因此寫不進字典 | 用 `$tuple(...)` 回傳，並打開 `out/` 確認編譯結果是 `return 值` |
| 刪掉整個 `out/` 會讓執行中的 `rojo serve` 出問題 | 讓編譯增量覆寫，不要整個刪 |
| 輸出一直出現素材 `203785492` 類型錯誤 | Rojo 外掛 7.7.1 把自己的提示音當圖片預載，跟遊戲無關，忽略 |
| `HttpService` 不能 POST 到本機 | 資料改從 MCP 的回傳值分段帶出來 |

### PowerShell

| 坑 | 解法 |
|---|---|
| 找不到 `node`、`rojo` | 重新載入 PATH，見下方 |
| `npm` 被執行原則擋下 | 用 `npm.cmd` |
| `.ps1` 裡的中文變亂碼或語法錯誤 | 存成 **UTF-8 含 BOM** |
| 中文經過管線變亂碼 | 先設 UTF-8；Python 加 `-X utf8` |
| 彎引號「“ ”」造成語法錯誤 | PowerShell 會把它當引號，改用直引號或寫進檔案 |

```powershell
$env:Path = [Environment]::GetEnvironmentVariable('Path','Machine') + ';' + [Environment]::GetEnvironmentVariable('Path','User')
```

---

## 6. 坑：Studio MCP 與自動測試

### 最容易騙到自己的一個：`require` 會拿到另一份模組

用 `execute_luau` 去 `require` 遊戲模組，拿到的是**另一份副本**，狀態跟遊戲正在用的不同。實例：副本顯示「3 格 0 將」，遊戲實際是「4 格 4 將」。

- 純規則函式（`selfTest…`）可以直接 `require` 測。
- 有狀態的東西，例如存檔、敵人清單、城地，要用下列方法：
  - 讀現場物件的 Attribute
  - 用遊戲提供的除錯屬性觸發
  - 用 GM 事件走真正的流程
  - 在伺服器放一支暫時的 Script，讀完就刪
- 測武器姿勢時，遊戲本體和測試會搶同一把武器。先換成別把再換回來，否則量到的是待機姿勢。

### 連線與操作

- 每次先 `list_roblox_studios` 取得 `studio_id`，它會變。連線後約 4 秒才列得出 Studio，要在**同一條連線**上輪詢。
- 一次 `execute_luau` 就做完「擺設、動作、等待、讀全部數值」，只回傳精簡結果。不要一個數值呼叫一次，也不要印出整個 Workspace。
- 測試腳本對自己呼叫 `Destroy` 時，會取消它啟動的 `task.delay`。
- 單人試玩只有一位玩家，MCP 的 `start_stop_play` 不能指定人數。雙人功能要在 Studio 開兩人的本機伺服器，由人操作。
- `open_place` 會先關閉原本的場景，盡量不要用它另開測試檔。
- 教學視窗沒關時，攻擊鍵是鎖住的。測戰鬥先確認教學已結束。

### 截圖

- `tools/snap-studio.ps1 -Name 檔名` 把 Studio 視窗存到 `scratch-shots/`。加 `-WindowOnly`，不要用 `-Front`，否則可能拍到蓋在上面的其他視窗。
- 凡是截圖量像素的工具，Studio 被蓋住時數字都無效。
- **交出圖片前，一定要有人打開看過。** 曾經交出全黑的圖。
- 遊戲的鏡頭腳本會蓋掉你設的鏡頭。先把 `CameraType` 設成 `Scriptable`，拍完還原。
- 地圖有串流，遠處物件在客戶端不存在。先把角色移過去，或把 `ReplicationFocus` 設到目標，等載入再拍。
- 換角色或換外觀後，等貼圖載入再拍。30 個模型曾等了 15～24 秒。
- 連拍前清掉上一輪凍結的姿勢。

### 模擬手機

- 用 `StudioDeviceSimulatorService` 選機型，測完還原成預設。
- 模擬器有瀏海留白，`user_mouse_input` 的座標要補正：**橫向 x 加 47，直向 y 加 47**，否則點不到。
- 模擬通過不等於真機通過，要分開寫。

---

## 7. 坑：貼圖、模型、特效

### 特效第一次出現時是白色方塊

這個問題修了很多輪，有三個不同的原因：

1. **貼圖在第一次被畫出來時才載入。** 只呼叫 `PreloadAsync` 不夠。進場時先用極小的 Beam 把每張圖真的畫一次。
2. **畫完就刪也不行。** 久沒畫的貼圖會被引擎清掉，下次又是白的。預熱用的 Beam 要**整場保留**。
3. **剛上傳的圖可能在 `ImageLabel` 正常，在 `Beam` 永遠失敗。** 上傳後用 Beam 實測，`PreloadAsync` 回報 `Success` 才算好。失敗就改一個像素重新上傳。內容完全相同會拿回舊編號。

貼圖還沒到時，用純色光束頂著，不要顯示白塊。重現工具是 `tools/qa-lances-live.py`。

### 上傳圖片

- `upload_image` 只收 http 網址。在圖檔資料夾執行 `python -m http.server 8765`，傳 `http://localhost:8765/檔名.png`，用完關掉。
- 新圖要等 Roblox 處理，期間可能是空白。
- 拿到的 ID 要寫進程式或 `art-src/` 的對照檔，原圖也留在 `art-src/`。

### 動態改貼圖（EditableImage、EditableMesh）

- 正式環境可能沒有權限，會出現 `EditableImage is not accessible`。**MCP 讀得到，不代表遊戲腳本讀得到。**
- 所以已改成**離線烘焙**：先在工具裡產生貼圖，上傳成固定素材。新外觀也請這樣做。
- 一定要有備援，而且**先確認新圖可用，再換掉舊圖**。舊版先清原圖，失敗後只剩純色金屬。
- 記憶體有上限。384 雙貼圖會爆，256 色圖加 128 遮罩可以。頭部優先載入。

### 材質

| 坑 | 解法 |
|---|---|
| 有些武將用 `SurfaceAppearance`，有些只用 `TextureID`（許褚、周瑜、大喬、小喬等），改 `Color` 沒效果 | 兩種都要處理，不要只測趙雲 |
| 用 `SurfaceAppearance.Color` 染色讓身體變黑 | 重做貼圖，不要靠染色 |
| Studio 的 `CreateSurfaceAppearanceAsync` 不收網址 | 材質做成 `*.model.json` 由 Rojo 同步，執行時複製，例如 `GoldArmor.model.json` |
| 頭盔和臉共用一張貼圖 | 改色時要分開處理膚色 |
| 整體偏色 | 先查燈光，再查貼圖 |

### 特效畫面

- `Beam` 的貼圖預設會捲動，要固定就設 `TextureSpeed = 0`。
- 發光的 Neon 零件容易被泛光洗成粉白。能畫進貼圖就畫進貼圖。
- 彎月形劍氣如果平躺在飛行方向上，從背後只看到一條線。繞刀路轉約 40 度。
- 特效不要用固定的世界座標，角色一移動就會偏。改用角色或武器的局部座標。
- `Highlight` 同畫面數量有限（曾記錄上限 31 個），不要當常駐特效。
- 每個異變武將的粒子約 40/秒以內，魔化可到 60，Beam 約 25 條以內。70 格外停粒子，160 格外全關。

### 3D 模型

- `generate_mesh` 用文字描述的效果比較好。照參考圖生成常把不要的部分也做進去。
- **不要用方塊拼高級造型。** 程式拼零件加 Beam 的做法試了四版，審查一直卡在 5～6 分。改用真正的模型加雕花貼圖才過關。
- 模型朝向用頂點重心算，不要用眼睛猜。Raycast 打的是碰撞外殼，孔洞會被當成實心。
- 對位以**關節**為準，不要用整件模型的包圍盒。包圍盒會包含帽子、鬍子、衣襬。
- 身上的裝飾零件一律：`Massless = true`，`CanCollide`、`CanTouch`、`CanQuery`、`CastShadow` 都是 `false`。
- 一定要測大小兩種體型，至少**許褚（大）和諸葛亮（小）**。馬超有面具、許褚有虎皮，眼睛和頭部常要單獨處理。

---

## 8. 坑：角色、動畫、武器

- **武器飛離手約 49 格**：`WeldConstraint` 在角色進場時抓錯相對位置。改用 `Weld` 並寫死 `C0`。
- **新版角色骨架是 `AnimationConstraint`**，不是 `Motor6D`。程式動作寫 `Transform`：`PreAnimation` 還原，`PreSimulation` 再疊上去。
- **NPC 會滑行不會走路**：`Humanoid.MoveTo` 只管位移，複製出來的 NPC 要自己播放動畫。
- **走路時雙手平舉**：走路動畫 `507777826` 會讓 Q 版角色這樣，手沒綁住的角色改用 `RUN_ANIM`。
- **關掉 `AutomaticScalingEnabled` 會讓隨行武將的肩膀不動。** 只有展示台可以關，隨行要保留。
- **不要重複縮放**：異變體型、展示、隨行都會放大，先確認這個模型有沒有縮過。
- **馬超的 `PivotOffset` 在腳底**，演出要以根節點為準。
- 把付費將軍套裝直接掛到玩家身上，曾出現異常位移，要走現有的穿戴流程。
- 收藏裝備穿在**玩家自己的 Roblox 角色**上，不替換身體。付費將軍外裝才是整個身體替換。

### 做攻擊動作

- 每一下要有不同動作。把第一刀倒著放當第二刀，一眼就看得出來。
- 連續接招不要每次回到待機，也不要在每個關鍵格停頓。
- 先查刀刃方向。曾經調了很多輪，才發現模型把刀背標成刀刃。
- 量手腕角度和前臂扭轉，也要看沒拿武器的那隻手。只看數字過關，仍可能手腕反折。
- 有頭部轉動、待機張望時，量測要先扣掉。
- 不要錨定角色來量腿部動作。

**從影片重做動作**（長槍五連段的做法）：只追求畫面顏色重疊，會得到「正面像、立體全錯」的姿勢。先用人眼標出關鍵格的角度，重疊率只拿來微調。武器伸出畫面的格子，要直接指定方向。

重建順序不能跳：

```
build-spear-clip.mjs → despike-spear-clip.mjs → grip-spear-clip.mjs → npm run build
```

動畫檢查流程在 `.claude/skills/anim-check/SKILL.md`，改任何動作都要跑。

---

## 9. 坑：戰鬥與 NPC

- **敵人被打到完全不能還手**：早期每一擊僵直 0.35 秒，剛好等於劍的冷卻。改成直立短硬直，重擊才中斷動作。
- **打中卻沒扣血**：客戶端已轉向，伺服器還在用舊朝向。長槍輔助出手會傳候選目標，由伺服器重新驗證距離和角度。
- **衝太近反而打不到**：原本會貼到 0.07 格，四下只中一下。現在用 `meleeGap` 保持距離。
- **扇子打不到移動目標**：風刃有飛行時間，要依目標速度預判。
- `TakeDamage` 後 `Health` 可能短暫是負數。算貢獻時最多只計剩餘血量。
- NPC 出招後，要重新驗證目標還在、距離還夠。
- 要能被自動瞄準，目標必須有 `FieldEnemy` 標籤。
- 碰撞群組改動要想到每一方。曾讓教學敵人穿過所有玩家，結果連該打它的玩家也穿過去。
- 護兵名牌會擋住武將，所以受傷才顯示血條。
- 遠處也要看得到的物件（例如名將光柱），模型要設成 `Persistent`。

---

## 10. 坑：存檔、偷將、防複製

這是全專案最容易出大事的部分。**改之前先讀 `transferLedger.ts`、`transferRules.ts`、`profile.ts` 和 `stores.ts`。**

### Studio 的存檔是模擬的

- Studio 走跟正式服**同一套程式**，只有最底層由 `stores.ts` 換成模擬資料庫。它會延遲，也能指定失敗。
- 停止 Play 後資料就消失。真正的雲端存檔要在**已發佈的遊戲**裡，用 Roblox 玩家端測。
- 舊的假存檔不會等待，因此藏住三個嚴重問題：交付卡住所有搬運、復仇次數重複發、一筆出錯讓整個偷將系統停擺。所以不要再加 Studio 專用捷徑。

### 設計原則

- 每次偷將都記在轉移帳本，**以原主的紀錄為準**。登入時先查帳本，再載入武將。
- 交付由 `commitTransfer` 集中寫入，正式流程和測試共用。
- 結果不明時，雙方都會被踢出，重登後由帳本裁決。存檔鎖約 3 分鐘才放開。**這是刻意的**，用來避免複製武將。
- 收方存檔還沒確認前，不能只因為過了幾天就刪除交易紀錄。
- 收據要跟著存檔。GM 重置時也不能清 `receipts`，否則偷來的武將會復活。
- 讀檔失敗時進入唯讀，不可以寫入空白存檔。
- 每筆押送獨立執行，一筆失敗不可影響其他人。
- 購買、獎勵和「已領取」記號要在同一次寫入，重送也不會重複發。

### 改完要跑

Play 中執行：

```powershell
python -B tools/qa-transfer.py              # 交付斷點與失敗模擬
python -B tools/qa-steal.py                 # 城門、碰撞、偷將規則
python -B tools/qa-run.py tools/qa-p1.luau Server
python -B tools/qa-run.py tools/qa-p2.luau Server
```

改存檔格式時，另外跑 `selfTestMigrate` 和 `selfTestSessions`。

---

## 11. 坑：介面與手機

- 位置集中在 `hudLayout.ts`，外觀集中在 `hudArt.ts`，提示一律走 `notice.ts`。不要在各檔自己寫座標。
- 至少檢查桌機、手機橫向（568、667、750、844 寬）和直向。
- 右下角要留給攻擊、大招和 Roblox 原生跳躍鍵。提示、對話框、快捷列都不能壓到。
- 整個視窗等比縮小會讓按鈕小到按不到。改成可捲動列表，關閉鍵固定在外面。
- `ScreenGui` 如果是 Global ZIndex，`ZIndex ≤ 0` 會跑到背景下面。
- 名牌太多會互相遮擋，現在依距離顯示。
- 目標在玩家背後時，只有小箭頭看不出要轉身，要明確提示方向。
- `Front` 面的 `SurfaceGui`，X 軸跟頭部座標相反。
- 文字用繁體中文，句子要讓小學生看得懂。

---

## 12. 坑：音效

- 很多素材開頭有空白。曾有扇子聲 1 秒後才響。用 `PlaybackLoudness` 量出起音點，再裁掉前段。
- 挑揮擊聲看頻段：
  - 250 Hz 以下占八成：只有悶響，沒有速度感
  - 250～1200 Hz：長桿破空聲
  - 1200～4000 Hz：利刃聲
- 同時打中多人時，約 0.1 秒內的命中聲要合併。
- 大招中斷時，畫面和聲音要一起停。
- **AI 聽不到聲音。** 只能確認有播放、起音時間和音量，好不好聽一定要請人試聽。

---

## 13. 美術與手感的標準

專案擁有者很重視美術品質。下面是反覆退件後整理出的標準，**第一次做就要達到**。

### 會被退件的

- 只換顏色就當成更高階
- 平板沒有刻紋，或像貼紙、方塊、霧狀色塊
- 遊戲距離看不出差別，只有特寫好看
- 動物套裝看不出是哪種動物，或反過來把整套盔甲做成動物
- 胸口放圓形徽章，看起來像球隊隊徽
- 特效擋住臉、名牌或操作按鈕

### 要做到的

- 每升一階都要改變**輪廓**，並增加細節和特效。最高階要有明顯的發光特徵。
- 用全黑剪影排在一起比較，仍分得出階級。
- 城內鏡頭約 45 格外，一秒內認得出版本。
- 異變特效要跟烈火、閃電、疾風三位付費將軍同等精緻。
- 給 AI 配色時附**參考圖**，不要只寫「藍灰加金邊」。那次做出來整套偏白銀，得重做。

### 打擊感

打中後 0.1 秒內，要有多種小反應一起出現：頓幀、閃白、擊退、鏡頭震動、火花、星形閃光、拖尾、傷害數字。完整清單在 `docs/DESIGN.md` 第 8 節。

---

## 14. 怎麼跟 AI 合作最有效

### 交代工作

一次把完整標準講清楚，比來回修十輪便宜。可以照這個格式：

```
目標：一兩句話
背景：為什麼要做，參考哪個檔案的寫法
要改：哪些檔，具體行為、數值、邊界情況
不要動：哪些檔或功能
驗證：確切指令，加上要看的畫面角度
完成條件：逐項清單，每項都能回答是或否
```

### 驗收

- **做的人不要自己打分數。** 工人自評一直比獨立審查高 2～3 分。用另一個代理審，給它同一份評分表。
- 每一項主張都要有一張看得到它的圖。說「吻部加長」，就要有側面圖。
- 用開／關對照比較，比問「看起來有沒有亮」可靠。
- 看圖的代理只負責回答是或否，**不要讓它試調數字**。
- 審查沒過，最多再修一輪，就把圖和真實分數交給人決定。
- 位置、角度、大小這類微調，讓人用試衣間的「調整」滑桿調好，把數字貼回來最快。

### 省 token

- 主對話不要直接看大量截圖，圖會一直留在上下文裡。拼成一張總覽圖，交給子代理看，只收文字。
- 先量數據，數據過了才拍圖，圖過了才錄影。
- 一個子代理只做一件事，例如一種特效或一個版本。
- 長檔只讀需要的段落。`gearOrnate.ts`、`spearClip.ts` 和 `art-src/*.src.js` 都很大，不要整份讀。
- 困難的動畫和特效直接用較強的模型。機械性的修改和跑測試再用便宜的。

### 模型的 Roblox 知識會過時

寫引擎相關程式前，先用 Studio MCP 的 `get_best_practices` 和 `list_roblox_skills` 查現行做法，不要只憑記憶。

---

## 15. 除錯開關與驗收工具

### 除錯屬性（只在 Studio 的 Play 中設定）

| 屬性 | 設在哪裡 | 作用 |
|---|---|---|
| `DevSpawnBandits = n` | Workspace（伺服器） | 在玩家附近生成 n 個黃巾賊 |
| `StartThunderstorm = true` | Workspace（伺服器） | 立刻開始雷暴 |
| `DebugSelfSteal = true` | Workspace（伺服器） | 可以偷自己的武將，單人測押送 |
| `DebugDisableNewPlayerProtection = true` | Workspace（伺服器） | 關閉新手 10 分鐘保護 |
| `MutationFxLow = true` | Workspace | 模擬低畫質特效 |
| `DebugGrantAll = true` | Player（伺服器） | 解鎖所有武將的武器和大招，不含收藏裝備與外裝 |
| `DebugLordLevel = n` | Player（伺服器） | 設定主公等級 |
| `DebugResetProfile = true` | Player（伺服器） | 重置存檔 |
| `DebugQuickStart = 2` | Workspace（編輯模式，啟動 Play 前設） | 跳過教學，**啟動後馬上清成 nil，不可存進場景** |

其他開關搜尋 `GetAttribute("Debug`。使用前先看程式確認設在哪個物件。

### 工具

| 指令 | 用途 |
|---|---|
| `npm.cmd run build` | 編譯和 local 數量檢查，每次改完必跑 |
| `python -B tools/qa-run.py 檔案.luau [Client\|Server\|Edit]` | 在 Studio 執行一支 Luau 並印出結果 |
| `python -B tools/qa-armory.py` | 兵器與購買 |
| `python -B tools/qa-retention.py` | 留存事件 |
| `python -B -X utf8 tools/qa-daily.py desktop\|phone\|portrait` | 簽到介面 |
| `python -B -X utf8 tools/qa-pack.py desktop\|phone\|portrait` | 新手包介面 |
| `python -B tools/qa-round.py --session 名稱 front,side,back` | 多角度外觀合圖，用法見 `AGENTS.md` 文末 |
| `tools/snap-studio.ps1 -Name 檔名 -WindowOnly` | 存 Studio 截圖 |
| `tools/crop-shot.ps1` | 放大截圖局部，看手機小字 |

本專案沒有獨立的單元測試指令。規則檢查是各模組匯出的 `selfTest…` 函式，在 Studio 裡執行，回傳錯誤清單，空的就是通過。例外是 `selfTestMerge`，它回傳通過文字。

---

## 16. 兩人協作

- 各自開分支，用 PR 合併。開工前先 `git pull`。
- **`lord-city.rbxl` 不能合併。** 同一時間只由一個人改，改之前先講，改完馬上提交。
- 只改程式的人不要提交 rbxl。Studio 存檔後它會顯示已修改，不要加進 commit。
- 新模型可以在 Studio 另存成 `.rbxm`，交給負責 rbxl 的人放進場景。
- 常被多人碰到的檔案先講好誰改：`profileTypes.ts`、`profile.ts`、`main.server.ts`、`hudLayout.ts`、`fieldCombat.ts`。
- 存檔版本號一次只能由一個人升。
- 正式版只由專案擁有者發佈，發佈前確認遊戲 ID。存檔和購買用另一個測試遊戲驗。
- `PLAN.md` 不進 git，是各自的本機筆記。兩人都需要知道的決定，請寫進本文件或 `docs/`。
- repo 是公開的，不要提交金鑰、個人資料或沒有授權的素材。

---

## 17. 目前進度與未驗證項目

### 已完成主要開發

教學、12 座城地、武將庫、駐城與離線收入、城門、偷將與搶回、復仇、傳送、野外戰鬥、個人捕捉、分解與異變升級、圖鑑、隨行武將、主公升級、背包與商店、NPC 太守、世界事件、每日簽到。

### 做到一半

| 項目 | 狀態 |
|---|---|
| 劍大招「一瞬千斬」 | 已接上傷害。審查第三輪未過，等擁有者試玩後決定 |
| 槍大招「究極雷槍連鎖陣」 | 已接上傷害。畫面加強後等試玩 |
| 長槍普攻「龍膽五式」＋按住蓄力（三刺／七刺加轉身掃） | 動作已定案。挑飛後接第 5 段、多人看到的蓄力畫面未驗證 |
| 三把武器的新音效 | 等真人試聽 |
| 新手主公包、付費外裝 | 程式完成，`gamePassId` 仍是 0，要先在 Roblox 後台建商品 |
| 虎牢關、魔神降世 | 缺模型和武將資料，還沒做 |
| 36 件收藏裝備 | 只有部分做好，一般玩家還沒有取得管道 |

### 還沒驗證，不要當作沒問題

- 兩位真人互偷、搶回、復仇，以及其他玩家看到的畫面
- 正式服存檔、重登、跨伺服器、實際購買
- 手機真機的雙指操作、搖桿、效能和直向畫面，以及手把
- 滿 12 人的伺服器效能和網路延遲

### 等擁有者決定，AI 不要自行定案

- 武將庫存上限，目前暫設 100
- 第 9、10 格武將位的價格
- 傳說王的出現時段、呂布的能力、稀有武將的隨行被動
- 付費商品內容與價格，提案在 `docs/MONETIZATION.md`

---

## 18. 附錄：studio-checker 代理

截圖 hook 只放行這個名稱的子代理。把下面內容存成 `.claude/agents/studio-checker.md`，或放在自己電腦的 `~/.claude/agents/`，再重開 Claude Code。

```markdown
---
name: studio-checker
description: Roblox Studio 畫面驗收員。進遊戲、截圖，用文字逐項回答 YES / NO / UNSURE。不改程式。
tools: Read, Grep, Glob, mcp__Roblox_Studio__list_roblox_studios, mcp__Roblox_Studio__get_studio_state, mcp__Roblox_Studio__start_stop_play, mcp__Roblox_Studio__screen_capture, mcp__Roblox_Studio__execute_luau, mcp__Roblox_Studio__get_console_output, mcp__Roblox_Studio__user_mouse_input, mcp__Roblox_Studio__user_keyboard_input
model: haiku
---

你負責驗收畫面，主代理看不到你的截圖，只看得到你的文字。

1. 不改程式和場景，不存檔，不試調數值。execute_luau 只用來擺設場景和讀數值。
2. 每一項先描述實際看到什麼，再下結論：
   YES 是清楚看見且符合；NO 是清楚看見但不符合；其他一律 UNSURE，並說明需要什麼角度。
3. 圖片全白、全黑或沒更新時，等一秒重拍。
4. 能用數值佐證就附上數值。最後檢查輸出視窗有沒有錯誤。
5. 先看完清單再動手，用一支腳本完成擺設和讀值。三次都進不了指定狀態就回報 BLOCKED。
6. 結束前停止 Play，清掉自己設的除錯屬性，包含 Edit 裡的 DebugQuickStart。

用繁體中文回報：STATUS、逐項結果、輸出視窗錯誤、其他異常。
```

工具名稱的前綴要跟你的 MCP 伺服器名稱一致。這裡假設名稱是 `Roblox_Studio`，不同的話要一起改，hook 的比對規則也一樣。
