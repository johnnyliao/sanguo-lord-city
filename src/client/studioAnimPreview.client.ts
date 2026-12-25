// 客戶端：Studio 專用「一鍵展示弓兵」小按鈕與四段動作自動輪播（嚴格限定 RunService.IsStudio()，正式服與測試場完全隱藏）。
import { BOW_BASH_SEQ_ATTR, ENEMY_ALERT_ATTR } from "shared/enemyAnimProfiles";
import { cleanupArcherBowVisual } from "./archerBowVisual";
import { playArrowRelease } from "./combatSfx";
import { dropEnemySkillPose, onEnemySkillImpactPose, startEnemySkillPose } from "./enemySkillPose";

const RunService = game.GetService("RunService");

if (RunService.IsStudio()) {
	const Players = game.GetService("Players");
	const ReplicatedStorage = game.GetService("ReplicatedStorage");
	const TweenService = game.GetService("TweenService");
	const Workspace = game.GetService("Workspace");

	const player = Players.LocalPlayer;
	const remote = ReplicatedStorage.WaitForChild("StudioAnimPreview", 10) as RemoteEvent | undefined;

	if (remote) {
		const STAGES = [
			{
				key: "idle",
				badge: "1/4 待機（左手持弓・右手垂放）",
				head: "① 待機：左手持弓・右手垂放",
			},
			{
				key: "alert",
				badge: "2/4 警戒（左手備戰・右手扶弦）",
				head: "② 警戒：左手備戰・右手扶弦",
			},
			{
				key: "shoot",
				badge: "3/4 拉弓射箭（抽箭→拉弦搭箭→收弓）",
				head: "③ 拉弓射箭：抽箭・0.75s 滿弓・0.28s 收弓",
			},
			{
				key: "bash",
				badge: "4/4 貼臉普攻（雙手拿弓橫掃）",
				head: "④ 貼臉普攻：雙手拿弓橫掃",
			},
		] as const;

		// 畫面左下角極簡控制列（遠離左上頭像／雷達、右上 GM／活動與右下技能鈕，不遮擋主 UI）。
		const gui = new Instance("ScreenGui");
		gui.Name = "StudioAnimPreviewGui";
		gui.ResetOnSpawn = false;
		gui.DisplayOrder = 75;
		gui.ZIndexBehavior = Enum.ZIndexBehavior.Sibling;
		gui.Parent = player.WaitForChild("PlayerGui");

		const toggleBtn = new Instance("TextButton");
		toggleBtn.Name = "ToggleArcherPreview";
		toggleBtn.AnchorPoint = new Vector2(0, 1);
		toggleBtn.Position = new UDim2(0, 14, 1, -18);
		toggleBtn.Size = UDim2.fromOffset(112, 36);
		toggleBtn.BackgroundColor3 = Color3.fromRGB(34, 40, 56);
		toggleBtn.TextColor3 = Color3.fromRGB(255, 224, 150);
		toggleBtn.Font = Enum.Font.GothamBold;
		toggleBtn.TextSize = 14;
		toggleBtn.Text = "展示弓兵";
		toggleBtn.AutoButtonColor = true;
		toggleBtn.Parent = gui;
		const toggleCorner = new Instance("UICorner");
		toggleCorner.CornerRadius = new UDim(0, 9);
		toggleCorner.Parent = toggleBtn;
		const toggleStroke = new Instance("UIStroke");
		toggleStroke.Color = Color3.fromRGB(216, 178, 92);
		toggleStroke.Thickness = 1.5;
		toggleStroke.Parent = toggleBtn;

		const statusPill = new Instance("TextLabel");
		statusPill.Name = "StageStatus";
		statusPill.AnchorPoint = new Vector2(0, 1);
		statusPill.Position = new UDim2(0, 134, 1, -18);
		statusPill.Size = UDim2.fromOffset(274, 36);
		statusPill.BackgroundColor3 = Color3.fromRGB(22, 26, 36);
		statusPill.BackgroundTransparency = 0.14;
		statusPill.TextColor3 = Color3.fromRGB(244, 246, 252);
		statusPill.Font = Enum.Font.GothamMedium;
		statusPill.TextSize = 13;
		statusPill.Text = "";
		statusPill.Visible = false;
		statusPill.Parent = gui;
		const statusCorner = new Instance("UICorner");
		statusCorner.CornerRadius = new UDim(0, 9);
		statusCorner.Parent = statusPill;
		const statusStroke = new Instance("UIStroke");
		statusStroke.Color = Color3.fromRGB(110, 128, 160);
		statusStroke.Thickness = 1;
		statusStroke.Parent = statusPill;

		const nextBtn = new Instance("TextButton");
		nextBtn.Name = "NextStageBtn";
		nextBtn.AnchorPoint = new Vector2(0, 1);
		nextBtn.Position = new UDim2(0, 416, 1, -18);
		nextBtn.Size = UDim2.fromOffset(72, 36);
		nextBtn.BackgroundColor3 = Color3.fromRGB(48, 62, 88);
		nextBtn.TextColor3 = Color3.fromRGB(255, 236, 184);
		nextBtn.Font = Enum.Font.GothamBold;
		nextBtn.TextSize = 13;
		nextBtn.Text = "下一段";
		nextBtn.Visible = false;
		nextBtn.Parent = gui;
		const nextCorner = new Instance("UICorner");
		nextCorner.CornerRadius = new UDim(0, 9);
		nextCorner.Parent = nextBtn;
		const nextStroke = new Instance("UIStroke");
		nextStroke.Color = Color3.fromRGB(160, 184, 224);
		nextStroke.Thickness = 1;
		nextStroke.Parent = nextBtn;

		let activeModel: Model | undefined;
		let headLabel: TextLabel | undefined;
		let headBillboard: BillboardGui | undefined;
		let loopToken = 0;
		let currentStageIdx = 0;
		let skipRequested = false;
		let previewTelegraphId = -9000;

		function spawnPreviewArrow(model: Model): void {
			const root = model.FindFirstChild("HumanoidRootPart");
			if (!root?.IsA("BasePart")) return;
			const weapon = model.FindFirstChild("Weapon");
			const grip = weapon?.FindFirstChild("BowGrip", true);
			const dir = root.CFrame.LookVector;
			const origin = grip?.IsA("BasePart")
				? grip.Position.add(dir.mul(0.8))
				: root.Position.add(new Vector3(0, 0.8, 0)).add(dir.mul(1.8));
			const endPos = origin.add(dir.mul(24));
			const up = math.abs(dir.Y) > 0.98 ? Vector3.xAxis : Vector3.yAxis;
			const cf = CFrame.lookAt(origin, endPos, up);

			const arrow = new Instance("Part");
			arrow.Name = "StudioPreviewArrow";
			arrow.Size = new Vector3(0.14, 0.14, 2.4);
			arrow.Color = Color3.fromRGB(196, 154, 92);
			arrow.Material = Enum.Material.Wood;
			arrow.Anchored = true;
			arrow.CanCollide = false;
			arrow.CanQuery = false;
			arrow.CanTouch = false;
			arrow.CastShadow = false;
			arrow.CFrame = cf;
			arrow.Parent = Workspace;

			const tip = new Instance("Part");
			tip.Name = "Tip";
			tip.Size = new Vector3(0.32, 0.32, 0.58);
			tip.Color = Color3.fromRGB(214, 218, 224);
			tip.Material = Enum.Material.Metal;
			tip.Anchored = true;
			tip.CanCollide = false;
			tip.CanQuery = false;
			tip.CanTouch = false;
			tip.CastShadow = false;
			tip.CFrame = cf.mul(new CFrame(0, 0, -1.45));
			tip.Parent = arrow;

			const endCf = CFrame.lookAt(endPos, endPos.add(dir), up);
			const travel = 0.34;
			TweenService.Create(arrow, new TweenInfo(travel, Enum.EasingStyle.Linear), { CFrame: endCf }).Play();
			TweenService.Create(tip, new TweenInfo(travel, Enum.EasingStyle.Linear), {
				CFrame: endCf.mul(new CFrame(0, 0, -1.45)),
			}).Play();
			task.delay(travel + 0.04, () => {
				if (arrow.Parent) arrow.Destroy();
			});
		}

		function attachHeadBillboard(model: Model): void {
			headBillboard?.Destroy();
			headBillboard = undefined;
			headLabel = undefined;

			const adornee = model.FindFirstChild("Head") ?? model.FindFirstChild("HumanoidRootPart");
			if (!adornee?.IsA("BasePart")) return;

			const bb = new Instance("BillboardGui");
			bb.Name = "StudioPreviewStageTag";
			bb.Adornee = adornee;
			bb.Size = UDim2.fromOffset(310, 38);
			bb.StudsOffset = new Vector3(0, 2.7, 0);
			bb.AlwaysOnTop = true;
			bb.MaxDistance = 60;
			bb.Parent = adornee;

			const lbl = new Instance("TextLabel");
			lbl.Size = UDim2.fromScale(1, 1);
			lbl.BackgroundColor3 = Color3.fromRGB(18, 22, 34);
			lbl.BackgroundTransparency = 0.22;
			lbl.TextColor3 = Color3.fromRGB(255, 226, 138);
			lbl.Font = Enum.Font.GothamBold;
			lbl.TextSize = 15;
			lbl.Text = "";
			lbl.Parent = bb;
			const c = new Instance("UICorner");
			c.CornerRadius = new UDim(0, 8);
			c.Parent = lbl;
			const s = new Instance("UIStroke");
			s.Color = Color3.fromRGB(216, 178, 92);
			s.Thickness = 1.4;
			s.Parent = lbl;

			headBillboard = bb;
			headLabel = lbl;
		}

		function setStageText(idx: number): void {
			const st = STAGES[idx];
			statusPill.Text = st.badge;
			if (headLabel && headLabel.Parent) headLabel.Text = st.head;
		}

		function waitInterruptible(sec: number, token: number): boolean {
			const deadline = os.clock() + sec;
			while (os.clock() < deadline) {
				if (token !== loopToken || !activeModel || !activeModel.Parent) return false;
				if (skipRequested) return false;
				task.wait(0.04);
			}
			return token === loopToken && activeModel !== undefined && activeModel.Parent !== undefined;
		}

		function stopPreviewLoop(): void {
			loopToken += 1;
			skipRequested = false;
			if (activeModel) {
				dropEnemySkillPose(activeModel);
				cleanupArcherBowVisual(activeModel);
			}
			headBillboard?.Destroy();
			headBillboard = undefined;
			headLabel = undefined;
			activeModel = undefined;
			toggleBtn.Text = "展示弓兵";
			toggleBtn.BackgroundColor3 = Color3.fromRGB(34, 40, 56);
			statusPill.Visible = false;
			nextBtn.Visible = false;
		}

		function startPreviewLoop(model: Model): void {
			stopPreviewLoop();
			activeModel = model;
			currentStageIdx = 0;
			const token = loopToken;

			toggleBtn.Text = "移除弓兵";
			toggleBtn.BackgroundColor3 = Color3.fromRGB(132, 48, 42);
			statusPill.Visible = true;
			nextBtn.Visible = true;
			attachHeadBillboard(model);

			task.spawn(() => {
				while (token === loopToken && model.Parent) {
					skipRequested = false;
					const stage = STAGES[currentStageIdx];
					setStageText(currentStageIdx);

					if (stage.key === "idle") {
						dropEnemySkillPose(model);
						cleanupArcherBowVisual(model);
						model.SetAttribute(ENEMY_ALERT_ATTR, undefined);
						waitInterruptible(2.2, token);
					} else if (stage.key === "alert") {
						dropEnemySkillPose(model);
						cleanupArcherBowVisual(model);
						model.SetAttribute(ENEMY_ALERT_ATTR, true);
						waitInterruptible(2.2, token);
					} else if (stage.key === "shoot") {
						model.SetAttribute(ENEMY_ALERT_ATTR, true);
						const root = model.FindFirstChild("HumanoidRootPart") as BasePart | undefined;
						if (root) {
							previewTelegraphId -= 1;
							const fwd = root.CFrame.LookVector;
							startEnemySkillPose(
								{
									id: previewTelegraphId,
									enemyId: -1,
									kind: "aimLine",
									origin: root.Position,
									dir: fwd,
									radius: 24,
									duration: 0.75,
									serverTime: Workspace.GetServerTimeNow(),
									enemyModel: model,
								},
								0,
							);
							if (waitInterruptible(0.75, token)) {
								onEnemySkillImpactPose("projectile", model);
								playArrowRelease(8);
								spawnPreviewArrow(model);
								waitInterruptible(0.95, token);
							} else {
								dropEnemySkillPose(model);
								cleanupArcherBowVisual(model);
							}
						}
					} else if (stage.key === "bash") {
						dropEnemySkillPose(model);
						cleanupArcherBowVisual(model);
						model.SetAttribute(ENEMY_ALERT_ATTR, true);
						const seq1 = ((model.GetAttribute(BOW_BASH_SEQ_ATTR) as number | undefined) ?? 0) + 1;
						model.SetAttribute(BOW_BASH_SEQ_ATTR, seq1);
						if (waitInterruptible(1.1, token)) {
							model.SetAttribute(BOW_BASH_SEQ_ATTR, seq1 + 1);
							waitInterruptible(1.1, token);
						}
					}

					if (token !== loopToken || !model.Parent) break;
					currentStageIdx = (currentStageIdx + 1) % STAGES.size();
				}
			});
		}

		toggleBtn.MouseButton1Click.Connect(() => {
			remote.FireServer("toggle", "bow_archer");
		});

		nextBtn.MouseButton1Click.Connect(() => {
			if (!activeModel) return;
			skipRequested = true;
		});

		remote.OnClientEvent.Connect((model: Model | undefined) => {
			if (model && model.IsA("Model")) {
				startPreviewLoop(model);
			} else {
				stopPreviewLoop();
			}
		});
	}
}
