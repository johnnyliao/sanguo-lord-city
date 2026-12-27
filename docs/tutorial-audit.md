# 拐將城｜新手教學缺口清單

2026-12-27 · Roblox 主城 5577096 · 靜態盤點。更新 12/21 盤點 的功能狀態，沿用不強迫消費、無提示複測原則。配套見 [流程與驗收](tutorial-flow.md)。下表的新增行為都是提案。尚未以玩家帳號實測。

**最值得先補的是第一次把武將帶回家，並知道怎麼保住他。** 目前試兵器會驗命中，出城後有些步驟卻只驗開關視窗、距離或傳送。玩家可能熟悉戰鬥，仍不知道拐將和捕捉有何不同。建議用一次可安全失敗的太守城演練串起主玩法，真人對抗放在玩家主動選擇後。

## 現有路徑與優先修正

- server/tutorial.ts 371–417、563–644 和 client/tutorialUi.client.ts 504–556。無國或無將走選國、試兵、選兵、本命、回城。有國有將走回城或請軍師帶路。新玩家在 recruit 回城才發 150 金。**確認兵器後、回城前斷線**若已存到本命，重登可能走 cityPrompt 而漏領。先複現，保留一次性旗標，別對所有老帳補發。
- client/worldGuide.ts 160、205–260、311–346。開關武將庫即推進，初始自動鎖門、強制開門或找不到門也可跳過。到自己城或部分回程事件能結束，沒有驗證抓到、安排或守住。結束關閉時才接 GuideNpcTheft 箭頭。中途跳過的人也要能找到入口。
- client/guideTips.ts 28–66、120–169 和 shared/profileTypes.ts 35–39。六張提示為救援、低血、第二將、重複、滿格、兵器。首份資料已有後四條件會在本次略過。保留安靜登入，增加主動重看。已讀不能當操作成功。
- client/worldGuide.ts 358–396 依賴軍師模型生成，模板逾時會提前返回。應讓純文字入口獨立運作。
- **舊文案優先校正**。兵器部已可「購買並裝備」。保留背包替換教學。異變可由碎片補足，不能只等同名同階。NPC 太守反搶和玩家押送的解救方式要分流。保護期只按實際規則說明，不能承諾全程安全。

## 功能對照

「實作」指已有動作判定，「導覽」指有帶路或提示但缺完整練習，「局部」指主要靠面板、通知或特效，「缺」指沒有找到對應教學。P0 先修斷點與損失風險，P1 補首次使用，P2 自選探索。檔名省略 src、目錄和 .ts。每列對應流程文件同號。

|編號|優先／現況|玩家需要學會及目前缺口|核對來源|
|---|---|---|---|
|A01|P1 實作|魏張遼、蜀趙雲、吳孫策。選前看本命與軍師，別把國家和武器綁在一起|generals、tutorialNet、tutorialUi.client|
|A02|P0 缺|移動、轉鏡、接近、找畫面外目標、短按和長按區別。站著不動也要有救援|mobileControls、guideMarker、promptUi.client|
|A03|P0 實作|劍槍扇各普攻與必殺命中、再試、紅階試用和白階起手。補距離、冷卻與瞄準|tutorial、fieldCombat.client、ultimateAim、armory|
|A04|P0 局部|鎖定與解除、預警區、方向閃避、完美閃避、低血與倒地重生。別要求刻意受傷|lockButton.client、dodge.client、enemySkills、deathUi.client|
|A05|P0 導覽|本命自動第一格、不可偷或分解。分清一次金幣、每分鐘收入與離線結算上限 8 小時|tutorial、city、cityUi|
|A06|P0 導覽|領地自動鎖 30 秒、手動上鎖、開門確認、強制開門 15 秒、交戰限制。新手防偷按累計遊玩 10 分鐘另算|gateRules、gateService、stealRules|
|A07|P0 導覽|雷達收展、許昌／桃園／赤壁、黃巾營地／魔王據點、市集／我的城。站圈、取消與禁止傳送原因|radar.client、mapLayout、teleportService|
|A08|P0 導覽|普通賊／精英、金幣與經驗、自身貢獻、野將刷新、死亡重返。區分活動和副本|banditLoot.server、wildGenerals、contribution|
|A09|P0 導覽|貢獻資格、30 秒機會、靠近捕捉演出、每場一次、按稀有度累計保底。傳說嘗試後冷卻 1 小時，失敗也算|captureRules、captureService 75–124、captureShow.client|
|B01|P0 導覽|NPC 弱中強、換城、長按、押回自家城門、減速、失敗與交付入庫。現有箭頭沒有完整結業判定|stealUi 141–168、npcCities、stealService|
|B02|P0 局部|交付後太守反搶、攔截、追擊、靠近復仇、回庫。分清太守和真人|npcRaid、stealService 468–477|
|B03|P0 局部|強城與有守將的城先挑戰。限時打倒守將、可綁窗口、離城或敗北、守方協防|siegeUi.client、defenseRules、garrisonService|
|B04|P0 局部|真人拐將條件、庫存、同名同階每日限制、押送反擊、交付冷卻。不能靠教學指定陌生玩家|stealRules、stealService、transferRules|
|B05|P0 導覽|入侵、被押途中打中押送者三次、已交付後 10 分鐘復仇、穿牆機會、離線目標。救援不是固定一句話|stealUi、stealService 582–594、853–894|
|B06|P1 局部|塔基建造、修理、打壞、擊退拖慢。塔箭不扣掙脫格，仍要自己追|towerService、tower.client、stealService 695|
|C01|P0 導覽|第二將入庫、守城與收回、隨行協戰與個別能力。帶非本命出門倒下會短暫留下可抱走的隨將|cityUi、companion 152–183、companionRules|
|C02|P1 導覽|換人不消失、三格滿、永久第四格 5000 金、武將庫容量與守城格分開|city、displayService、cityUi|
|C03|P1 局部|圖鑑的持有／曾取得、版本、出沒地、紅點。圖鑑紀錄不代表可派遣|cityUi、hudMenu、profileTypes|
|C04|P0 導覽|一般→白銀→黃金→雷霆→魔化。稀有度與異變階分開，材料、碎片、收益、保留本體、分解與不可逆確認|mutationRules、merge、mergeUi、merge.server|
|C05|P1 局部|主公戰力、等級、經驗、攻擊血量、官階被動、下次解鎖、稱號顯示與隱藏|lordStatsPanel、rank、lordStats|
|D01|P1 導覽|石師傅比較四階三類、購買並裝備、背包換回，持有最高階不等於手持|armoryUi.client、armoryService、inventory.client|
|D02|P0 導覽|阿杏商店數量、背包、五格快捷、三種補血共冷卻、加速藥水與神行符共冷卻、守護、回城卷軸中斷|armory、inventory、itemBuffs、inventory.client|
|D03|P1 局部|免費每日簽到、漏簽續領、已領倒數、領取失敗。別跟新手包混淆|daily.client、dailyService|
|D04|P2 局部|外觀商城試看、套用與恢復、同捆部分持有仍全額、新手主公包限一次、稱號和未開賣狀態|armoryUi.client、starterPack.client、outfitShop.server|
|E01|P1 局部|世界活動列、地點和倒數。黃巾之亂、名將降臨、雷暴降臨改變的目標各不同|worldEvent.client、worldEvents、captureService|
|E02|P1 局部|黃巾試煉、赤壁火攻入口、單人、組隊、隊長出發、加入退出、召集路人、邀好友失敗|dungeons、dungeon.client、dungeonRecruitUi、partyNet|
|E03|P1 局部|三波與關主、魔化轉階、隊友方位與倒地、退出無獎、評分和領獎餘次、結算返回|dungeon.server、dungeonRules、dungeon.client|
|F01|P0 缺|現行軍師互動重開全程，缺按章重學、重連續接、老玩家只看新增、搶救打斷與還原、跨版本去重|profile、profileTypes、worldGuide、guideTips、notice|

## 邊界和防漏

盤點對照 client 的 .client 入口與 main.client、server 的 .server 與 main.server、共享網路事件、Profile、商店與規則。沒有把資料欄位當成可點功能。舊 lookUi、previewUi、outfitUi、故事關卡、舊裝備及戰報資料未確認有主城玩家入口，列待核，勿引導去找。美術、音效、管理員和 Studio 測試開關不列課。付費開放狀態、裝置實際可按性與正式服差異需實測。

每次新功能合併前，在表內填入口、首次條件、成功依據、失敗退路、重看位置與測試。純表現功能可標免教並寫原因。對照新增按鈕、互動提示、網路動作、存檔欄位和玩法設定。刪入口同步移除箭頭與舊文案，改數值由共用規則取值。