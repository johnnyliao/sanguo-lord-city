-- ReplicatedStorage.AnimCheckConfig (ModuleScript)
-- 每次檢查前由 Claude Code 修改這份設定。檢查完畢務必把 Enabled 改回 false。

return {
	Enabled = false, -- true 時，Studio 按 Play 會自動執行檢查（正式遊戲永遠不會執行）

	-- "probe+ghost"：數據檢測 + 殘影圖（預設）
	-- "record"：慢速循環播放，給 capture.ps1 錄影
	Mode = "probe+ghost",

	Name = "SpearThrust",
	AnimationId = "rbxassetid://0",
	FPS = 30,
	StartDelay = 2, -- 角色生成後等待秒數（讓武器、IK 先設定好）

	-- 預期命中格；設定後會檢查槍尖最遠的那一格是否吻合，並在殘影圖中標成黃色
	HitFrame = 9,
	HitPoint = "Tip",

	-- 要追蹤的點：名稱 = 相對角色 Model 的路徑（用 / 分隔）
	Points = {
		RHand = "RightHand/RightGripAttachment",
		LHand = "LeftHand/LeftGripAttachment",
		GripR = "Spear/Handle/GripR",
		GripL = "Spear/Handle/GripL",
		Tip = "Spear/Handle/Tip",
		LFoot = "LeftFoot",
		RFoot = "RightFoot",
	},

	-- 兩點必須貼合：{ 點A, 點B, 容許距離(stud) }
	Attach = {
		{ "RHand", "GripR", 0.1 },
		{ "LHand", "GripL", 0.1 },
	},

	-- 腳底滑動檢查
	Feet = { "LFoot", "RFoot" },
	FootGroundTol = 0.15, -- 離最低點多少以內算「踩地」
	FootSlideTol = 0.1, -- 踩地期間水平移動超過多少算滑步

	-- 軌跡檢查：直線度、峰值速度格
	Paths = {
		{ Point = "Tip", From = 6, To = 9 },
	},

	GhostStep = 2, -- 殘影每幾格取一次

	Record = {
		Speed = 0.25,
		View = "side", -- "front" | "side" | "45"
		Distance = 22,
	},
}
