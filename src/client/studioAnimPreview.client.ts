// 客戶端：Studio 專用「展示弓兵／展示槍兵」雙兵種一鍵預覽工具（嚴格限定 RunService.IsStudio()，正式服與測試場完全隱藏）。
import {
	BOW_BASH_SEQ_ATTR,
	ENEMY_ALERT_ATTR,
	PREVIEW_FLINCH_SEQ_ATTR,
	PREVIEW_RUN_SPEED_ATTR,
	SPEAR_THRUST_SEQ_ATTR,
	type EnemyAnimProfileId,
} from "shared/enemyAnimProfiles";
import { cleanupArcherBowVisual } from "./archerBowVisual";
import { cleanupSpearGripVisual } from "./spearGripVisual";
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
	const RUN_ANIM_ID = "rbxassetid://913376220";

	if (remote) {
		interface StageInfo {
			readonly key: string;
			readonly badge: string;
			readonly head: string;
		}

		const ARCHER_STAGES: StageInfo[] = [
			{ key: "idle", badge: "1/4 待機（左手持弓・右手垂放）", head: "① 待機：左手持弓・右手垂放" },
			{ key: "alert", badge: "2/4 警戒（左手備戰・右手扶弦）", head: "② 警戒：左手備戰・右手扶弦" },
			{ key: "shoot", badge: "3/4 拉弓射箭（抽箭→V字拉弦→收弓）", head: "③ 拉弓射箭：抽箭 → 拉滿 → 放箭" },
			{ key: "bash", badge: "4/4 貼臉普攻（雙手拿弓揮擊）", head: "④ 貼臉普攻：雙手拿弓橫掃" },
		];

		const SPEAR_STAGES: StageInfo[] = [
			{ key: "idle", badge: "1/5 待機（右手撐槍垂直・左手垂放）", head: "① 待機：右手撐槍垂直・左手垂放" },
			{ key: "alert", badge: "2/5 警戒（雙手持槍微側身・槍頭朝前）", head: "② 警戒：雙手持槍・槍頭朝前" },
			{ key: "run", badge: "3/5 跑步（輕快前傾・雙手持槍前衝）", head: "③ 跑步：輕快前傾・雙手持槍" },
			{ key: "thrust", badge: "4/5 普攻（刺槍術：蓄力→前刺→收槍）", head: "④ 普攻：刺槍術爆發前刺" },
			{ key: "flinch", badge: "5/5 受擊（0.18s 後仰・維持雙手持槍）", head: "⑤ 受擊：後仰硬直・維持雙手持槍" },
		];

		const gui = new Instance("ScreenGui");
		gui.Name = "StudioAnimPreviewGui";
		gui.ResetOnSpawn = false;
		gui.DisplayOrder = 40;
		gui.ZIndexBehavior = Enum.ZIndexBehavior.Sibling;
		gui.Parent = player.WaitForChild("PlayerGui");

		const holder = new Instance("Frame");
		holder.Name = "PreviewBar";
		holder.BackgroundTransparency = 1;
		holder.AnchorPoint = new Vector2(0, 1);
		holder.Position = new UDim2(0, 14, 1, -18);
		holder.Size = new UDim2(0, 320, 0, 62);
		holder.Parent = gui;

		function makeBtn(name: string, text: string, x: number, w: number, bg: Color3): TextButton {
			const btn = new Instance("TextButton");
			btn.Name = name;
			btn.Position = new UDim2(0, x, 0, 0);
			btn.Size = new UDim2(0, w, 0, 32);
			btn.BackgroundColor3 = bg;
			btn.BackgroundTransparency = 0.12;
			btn.BorderSizePixel = 0;
			btn.AutoButtonColor = true;
			btn.Font = Enum.Font.GothamBold;
			btn.TextSize = 13;
			btn.TextColor3 = Color3.fromRGB(255, 245, 214);
			btn.Text = text;
			btn.Parent = holder;
			const corner = new Instance("UICorner");
			corner.CornerRadius = new UDim(0, 8);
			corner.Parent = btn;
			const stroke = new Instance("UIStroke");
			stroke.Color = Color3.fromRGB(224, 178, 86);
			stroke.Thickness = 1.4;
			stroke.Transparency = 0.25;
			stroke.Parent = btn;
			return btn;
		}

		const archerBtn = makeBtn("ToggleArcherBtn", "展示弓兵", 0, 92, Color3.fromRGB(36, 30, 24));
		const spearBtn = makeBtn("ToggleSpearBtn", "展示槍兵", 98, 92, Color3.fromRGB(36, 30, 24));
		const nextBtn = makeBtn("NextStageBtn", "下一段 ▸", 196, 86, Color3.fromRGB(48, 38, 28));
		nextBtn.Visible = false;

		const statusBadge = new Instance("TextLabel");
		statusBadge.Name = "StageBadge";
		statusBadge.Position = new UDim2(0, 0, 0, 36);
		statusBadge.Size = new UDim2(0, 316, 0, 24);
		statusBadge.BackgroundColor3 = Color3.fromRGB(22, 18, 14);
		statusBadge.BackgroundTransparency = 0.18;
		statusBadge.BorderSizePixel = 0;
		statusBadge.Font = Enum.Font.GothamMedium;
		statusBadge.TextSize = 12;
		statusBadge.TextColor3 = Color3.fromRGB(255, 224, 148);
		statusBadge.TextXAlignment = Enum.TextXAlignment.Left;
		statusBadge.Visible = false;
		statusBadge.Parent = holder;

		const badgePad = new Instance("UIPadding");
		badgePad.PaddingLeft = new UDim(0, 8);
		badgePad.PaddingRight = new UDim(0, 8);
		badgePad.Parent = statusBadge;

		const badgeCorner = new Instance("UICorner");
		badgeCorner.CornerRadius = new UDim(0, 6);
		badgeCorner.Parent = statusBadge;

		let activeModel: Model | undefined;
		let activePreset: EnemyAnimProfileId | undefined;
		let headLabel: TextLabel | undefined;
		let previewRunTrack: AnimationTrack | undefined;
		let loopToken = 0;
		let skipRequested = false;
		let previewTelegraphId = -9000;

		function stopPreviewRunTrack(): void {
			if (previewRunTrack) {
				pcall(() => previewRunTrack!.Stop(0.15));
				previewRunTrack = undefined;
			}
		}

		function startPreviewRunTrack(model: Model): void {
			stopPreviewRunTrack();
			const hum = model.FindFirstChildOfClass("Humanoid");
			if (!hum) return;
			let animator = hum.FindFirstChildOfClass("Animator");
			if (!animator) {
				animator = new Instance("Animator");
				animator.Parent = hum;
			}
			const anim = new Instance("Animation");
			anim.AnimationId = RUN_ANIM_ID;
			const [ok, track] = pcall(() => animator!.LoadAnimation(anim));
			anim.Destroy();
			if (ok && track) {
				const t = track as AnimationTrack;
				t.Looped = true;
				t.Priority = Enum.AnimationPriority.Movement;
				t.Play(0.16, 1, 1.12);
				previewRunTrack = t;
			}
		}

		function updateButtons(): void {
			const isArcher = activeModel !== undefined && activePreset === "bow_archer";
			const isSpear = activeModel !== undefined && activePreset === "spear_infantry";
			archerBtn.Text = isArcher ? "移除弓兵" : "展示弓兵";
			archerBtn.BackgroundColor3 = isArcher ? Color3.fromRGB(132, 46, 36) : Color3.fromRGB(36, 30, 24);
			spearBtn.Text = isSpear ? "移除槍兵" : "展示槍兵";
			spearBtn.BackgroundColor3 = isSpear ? Color3.fromRGB(132, 46, 36) : Color3.fromRGB(36, 30, 24);
			nextBtn.Visible = activeModel !== undefined;
			statusBadge.Visible = activeModel !== undefined;
		}

		function attachHeadBillboard(model: Model): TextLabel | undefined {
			const old = model.FindFirstChild("StudioStageBillboard");
			if (old) old.Destroy();
			const head = model.FindFirstChild("Head") ?? model.FindFirstChild("HumanoidRootPart");
			if (!head?.IsA("BasePart")) return undefined;

			const bb = new Instance("BillboardGui");
			bb.Name = "StudioStageBillboard";
			bb.Adornee = head;
			bb.Size = new UDim2(0, 260, 0, 32);
			bb.StudsOffset = new Vector3(0, 2.35, 0);
			bb.AlwaysOnTop = true;
			bb.Parent = model;

			const lbl = new Instance("TextLabel");
			lbl.Size = new UDim2(1, 0, 1, 0);
			lbl.BackgroundColor3 = Color3.fromRGB(20, 16, 12);
			lbl.BackgroundTransparency = 0.22;
			lbl.BorderSizePixel = 0;
			lbl.Font = Enum.Font.GothamBold;
			lbl.TextSize = 13;
			lbl.TextColor3 = Color3.fromRGB(255, 232, 160);
			lbl.Text = "";
			lbl.Parent = bb;

			const corner = new Instance("UICorner");
			corner.CornerRadius = new UDim(0, 8);
			corner.Parent = lbl;
			return lbl;
		}

		function spawnPreviewArrow(model: Model): void {
			const root = model.FindFirstChild("HumanoidRootPart") as BasePart | undefined;
			if (!root) return;
			const lv = root.CFrame.LookVector;
			const flat = new Vector3(lv.X, 0, lv.Z);
			const dir = flat.Magnitude > 0.01 ? flat.Unit : new Vector3(0, 0, -1);
			const startPos = root.Position.add(new Vector3(0, 1.35, 0)).add(dir.mul(1.8));
			const endPos = startPos.add(dir.mul(22));

			const arrow = new Instance("Part");
			arrow.Name = "StudioPreviewArrow";
			arrow.Anchored = true;
			arrow.CanCollide = false;
			arrow.CanQuery = false;
			arrow.CanTouch = false;
			arrow.CastShadow = false;
			arrow.Color = Color3.fromRGB(255, 212, 108);
			arrow.Material = Enum.Material.Neon;
			arrow.Size = new Vector3(0.14, 0.14, 2.3);
			arrow.CFrame = CFrame.lookAt(startPos, endPos, Vector3.yAxis);
			arrow.Parent = Workspace;

			const tw = TweenService.Create(arrow, new TweenInfo(0.32, Enum.EasingStyle.Linear), {
				CFrame: CFrame.lookAt(endPos, endPos.add(dir), Vector3.yAxis),
				Transparency: 0.9,
			});
			tw.Play();
			task.delay(0.34, () => {
				if (arrow.Parent) arrow.Destroy();
			});
		}

		function stopPreviewLoop(): void {
			loopToken += 1;
			skipRequested = false;
			stopPreviewRunTrack();
			if (activeModel) {
				dropEnemySkillPose(activeModel);
				cleanupArcherBowVisual(activeModel);
				cleanupSpearGripVisual(activeModel);
				activeModel.SetAttribute(ENEMY_ALERT_ATTR, undefined);
				activeModel.SetAttribute(PREVIEW_RUN_SPEED_ATTR, undefined);
			}
			activeModel = undefined;
			activePreset = undefined;
			headLabel = undefined;
			updateButtons();
		}

		function waitInterruptible(sec: number, token: number): boolean {
			const deadline = os.clock() + sec;
			while (os.clock() < deadline) {
				if (token !== loopToken || !activeModel || !activeModel.Parent) return false;
				if (skipRequested) {
					skipRequested = false;
					return false;
				}
				task.wait(0.05);
			}
			return token === loopToken && activeModel !== undefined && activeModel.Parent !== undefined;
		}

		function setStageText(stage: StageInfo): void {
			statusBadge.Text = stage.badge;
			if (headLabel && headLabel.Parent) headLabel.Text = stage.head;
		}

		function startPreviewLoop(model: Model, presetId: EnemyAnimProfileId): void {
			stopPreviewLoop();
			activeModel = model;
			activePreset = presetId;
			headLabel = attachHeadBillboard(model);
			updateButtons();
			const token = loopToken;
			const stages = presetId === "spear_infantry" ? SPEAR_STAGES : ARCHER_STAGES;

			task.spawn(() => {
				let currentStageIdx = 0;
				while (token === loopToken && model.Parent) {
					const stage = stages[currentStageIdx];
					setStageText(stage);

					if (presetId === "bow_archer") {
						if (stage.key === "idle") {
							dropEnemySkillPose(model);
							cleanupArcherBowVisual(model);
							model.SetAttribute(ENEMY_ALERT_ATTR, undefined);
							waitInterruptible(2.2, token);
						} else if (stage.key === "alert") {
							dropEnemySkillPose(model);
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
					} else if (presetId === "spear_infantry") {
						if (stage.key === "idle") {
							stopPreviewRunTrack();
							model.SetAttribute(PREVIEW_RUN_SPEED_ATTR, undefined);
							model.SetAttribute(ENEMY_ALERT_ATTR, undefined);
							waitInterruptible(2.4, token);
						} else if (stage.key === "alert") {
							stopPreviewRunTrack();
							model.SetAttribute(PREVIEW_RUN_SPEED_ATTR, undefined);
							model.SetAttribute(ENEMY_ALERT_ATTR, true);
							waitInterruptible(2.2, token);
						} else if (stage.key === "run") {
							model.SetAttribute(ENEMY_ALERT_ATTR, true);
							model.SetAttribute(PREVIEW_RUN_SPEED_ATTR, 14);
							startPreviewRunTrack(model);
							waitInterruptible(2.4, token);
							stopPreviewRunTrack();
							model.SetAttribute(PREVIEW_RUN_SPEED_ATTR, undefined);
						} else if (stage.key === "thrust") {
							stopPreviewRunTrack();
							model.SetAttribute(PREVIEW_RUN_SPEED_ATTR, undefined);
							model.SetAttribute(ENEMY_ALERT_ATTR, true);
							const seq1 = ((model.GetAttribute(SPEAR_THRUST_SEQ_ATTR) as number | undefined) ?? 0) + 1;
							model.SetAttribute(SPEAR_THRUST_SEQ_ATTR, seq1);
							if (waitInterruptible(1.05, token)) {
								model.SetAttribute(SPEAR_THRUST_SEQ_ATTR, seq1 + 1);
								waitInterruptible(1.05, token);
							}
						} else if (stage.key === "flinch") {
							stopPreviewRunTrack();
							model.SetAttribute(PREVIEW_RUN_SPEED_ATTR, undefined);
							model.SetAttribute(ENEMY_ALERT_ATTR, true);
							for (let i = 0; i < 3; i++) {
								const seq = ((model.GetAttribute(PREVIEW_FLINCH_SEQ_ATTR) as number | undefined) ?? 0) + 1;
								model.SetAttribute(PREVIEW_FLINCH_SEQ_ATTR, seq);
								if (!waitInterruptible(0.68, token)) break;
							}
						}
					}

					if (token !== loopToken || !model.Parent) break;
					currentStageIdx = (currentStageIdx + 1) % stages.size();
				}
			});
		}

		archerBtn.MouseButton1Click.Connect(() => {
			remote.FireServer("toggle", "bow_archer");
		});

		spearBtn.MouseButton1Click.Connect(() => {
			remote.FireServer("toggle", "spear_infantry");
		});

		nextBtn.MouseButton1Click.Connect(() => {
			if (!activeModel) return;
			skipRequested = true;
		});

		remote.OnClientEvent.Connect((model: Model | undefined, presetId?: EnemyAnimProfileId) => {
			if (model && model.IsA("Model")) {
				startPreviewLoop(model, presetId ?? "bow_archer");
			} else {
				stopPreviewLoop();
			}
		});
	}
}
