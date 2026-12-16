# sanguo-lord-city（三國主公城）

Roblox 遊戲「主公的城」：用 roblox-ts 3.0 + Rojo 7.7.1 開發。從 sanguo-battle-soccer 拆出來，保留主公造型、武器攻擊、大招特效、
套裝／收藏裝備、衣櫥（試衣間）與存檔；足球本體（比賽、AI、場地、HUD、故事 UI）都沒帶過來。目前世界是空的，只有伺服器載入存檔與套裝商店，
客戶端按 F8 開試衣間。

## 怎麼跑
1. `npm install`
2. `npm run build`（rbxtsc ＋ check-locals）
3. 一鍵啟動：雙擊 `dev-roblox.cmd`（或跑 `tools/dev-roblox.ps1`），會開 `rojo serve`（埠 **34873**）和 `rbxtsc -w`，已在跑的不重開。
4. Studio 開 `lord-city.rbxl`，**編輯模式**下 外掛程式 → Rojo → Connect（埠 34873）。舊足球專案用 34872，兩個可同時開。

## 來自 sanguo-battle-soccer
- 客戶端：主公姿勢／攻擊（gearSwing、bladePose、spearPose、weaponPose、lordAttackFx、lordBodyPose、warlordRig）、大招特效（lordFx、weaponFx、fanFx、dragonBlade、gale*）、
  裝備與套裝（gearOrnate、gearWear、gearLegendFx、gearTuner、rankGear、inferno*、lightning*）、試衣間（previewStage、previewUi、lookUi、lookFx、outfitUi）。
- 共用：equipment、outfits、cosmetics、loadout、profileTypes、rank、net（只留 SetOutfit）、partyNet、story。
- `src/shared/combat/`：從足球的 sim/data 複製的純原始碼（攻擊時間常數、角色資料、num／fdlibm／jsmath），不再同步、不依賴 `../src`。
- 伺服器：profile／profileService（存檔）、outfitShop（Game Pass 發放）、outfitService（從 match.server.ts 搬出的 SetOutfit 處理）。
- 工具與素材：`tools/`（make-*.mjs、snap-studio.ps1）、`.claude/`（anim-check、animation-reviewer、擋主 agent 截圖的 hook）、
  `art-src/`（wolf、tortoise、inferno、lightning）、`fx-upload/`、`lord-city.rbxl`（Studio 專用模型都在裡面，別用腳本改它）。
