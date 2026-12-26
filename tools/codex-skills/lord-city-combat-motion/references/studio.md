# 主城實測索引

## 先找現行入口

從 src 搜函式，舊行號會變。先看命中的武器分支。舊 tools/qa-combo*.luau 有四擊假設，使用前核對段數。

| 目的 | 入口 |
|---|---|
| 輸入、連段、視覺 | client/fieldCombat.client.ts 的 doAttack、client/fieldFx.ts、client/fieldWeapon.ts、client/comboStrokes.ts |
| 扇子姿勢 | client/bladePose.ts 的 pathAt、writeRoot、writeWaist、aimArm、solveLeg 呼叫點及 client/fanIdle.ts |
| 劍與槍 | client/swordClipPose.ts、client/spearClipPose.ts，對照 shared/swordCombo.ts、shared/spearCombo.ts |
| 段數、命中與擊退 | shared/spearCombo.ts 的 comboLength 和 isFinisher、server/fieldCombatService.ts、server/enemies.ts |
| 遠程 | shared/fieldCombat.ts 的 fanRelease 和 fanAim、client/fieldAim.ts、client/fanProjectile.ts、client/lordAttackFx.ts |
| 命中畫面 | client/fieldImpact.ts、client/hitMarks.ts、client/battleHud.ts、client/armoryFx.ts |

## Studio 實測

1. 先 list_roblox_studios，確認 lord-city.rbxl 和模式。使用專用 Play，沿用 MCP 連線。只在 Play 佈置。保留使用者正在跑的測試。改程式後確認 Rojo 同步再進新試玩。
2. 測扇子時可在專用 Server 用現行 fieldCombatService.setTrialArm(player, "fan_1") 借武器。等伺服器初始化完成。Client 核對 FieldArm 和 FieldWeapon 都是 fan_1，若只顯示 fan，重新借用後再測，教學鎖輸入時只在專用測試暫時解除 FieldInputLocked。確認沒有其他輸入，放開 J 並等連段超時後再錄。避免在同一角色再建一個動畫控制器，會干擾待機。
3. 使用 bladePose 的 R15 角色可把 [量測腳本](../scripts/probe.luau) 全文交給 Client execute_luau。回傳 armed 後立刻按 J。扇子五擊可按住約 2.55 秒後放開，等末擊落地和收招，約再等 1 秒，於啟動後 15 秒內執行 local r = _G.LordMotionProbe.finish() 再 return r。回傳每擊範圍與每次 FanShot 的發射快照。需要定位細節時，從 _G.LordMotionProbe.rows[4] 按時間篩選相鄰幀。回傳過長時先印 #r.swings、#r.shots 和 r.hits 的段號，個別招式另取。若要量回正時波距，可篩選第四擊 phase 約 0.36 的幀。其他驅動器缺少 SlashDbgPhase 時使用對應武器的時鐘。空資料算未驗證。
4. 比較出手瞬間和銜接處。數值以格、度為單位。x 正右負左，chest 是胸口相對雙腳中點沿瞄準方向的距離，wrist 是腕高減肘高，yaw 是骨盆相對根部的水平角，跨 360 度要看相鄰幀。phase 是正規化時間。wave 是當擊波中心離根部的前向距離，含出生偏移。FanShot 由場景新增事件觀察，先隔離其他玩家和怪物的同名特效，容許一幀取樣差。直接量關節並看慢放，不要只靠肘角判定姿勢自然。
5. 用固定站位的黃巾賊打靶，保留物理擊退。確認可見、射程、血量與每次 Hit 事件的段號。分開試空揮和命中。鏡頭震動用 Custom，於相機更新後量相對固定基準偏移。保留 FieldCombatHud，隱藏它會看不到傷害字。若命中重疊，按事件分開量第一次恢復時間。
6. 以收到 Hit 為起點，對照 docs/DESIGN.md 第 8 節在 100 毫秒內的回饋。記錄雙方頓幀及恢復、敵人閃白、輕擊與收尾擊退、鏡頭震動、火花與碎屑、星形閃光、揮擊及飛行拖尾、傷害和連擊字。頓幀目標 50～120 毫秒。拖尾另查揮擊期間，擊退另量後續位移。不要只數物件，檢查畫面是否真的出現。保留霸體、空揮不震和減少動態設定。未測的網路、手機和碰牆項目分開說。
7. 原速看重量和節奏，慢放看關節和發波，保留新裁切圖與錄影。結束專用試玩。

## 扇子已驗版本的回歸案例

以下為本次扇子設計，其他武器依新需求決定。第三擊舉扇不能延伸成第四擊全程舉扇。

| 擊次 | 要看什麼 |
|---|---|
| 1 | 肩帶肘，前臂斜向左上，腕高於肘，短蓄後往右外甩。 |
| 2 | 從胸前蹬地送肩直推。前兩擊肘伸展曾量到約 151 度，依角色比例重測。 |
| 3 | 橫掃接上舉，左手平衡，避免遮臉過久。 |
| 4 | 轉到背面前降扇，回正同步往右揮。設計為 0.29 秒約 320 度發波，0.34 秒回正時波已前飛。 |
| 5 | 右側原握姿直接往左反掃，段末重擊。持續按鍵第六次回第一擊。 |

分開記設計、實測及肉眼觀察。首次用探針實打時，第四擊接近 320 度的相鄰樣本為 311 和 334 度，收到 FanShot 新增事件時骨盆已轉到 353 度，回正首幀波中心距根部約 3.9 格。實測會受幀率和排程影響，不能用預設秒數直接宣稱達標。攻擊速度不等同影片播放速度。這組數字只供比對，使用者有新指示時跟著改。
