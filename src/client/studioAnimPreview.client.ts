// 客戶端：Studio 專用四兵種（弓兵／槍兵／重甲菁英／張遼）一鍵預覽工具（嚴格限定 RunService.IsStudio()，正式服與測試場完全隱藏）。
import {
	BOSS_COMBO_SEQ_ATTR,
	BOW_BASH_SEQ_ATTR,
	ENEMY_ALERT_ATTR,
	HEAVY_CLEAVE_SEQ_ATTR,
	PREVIEW_FLINCH_SEQ_ATTR,
	PREVIEW_RUN_SPEED_ATTR,
	SPEAR_THRUST_SEQ_ATTR,
	type EnemyAnimProfileId,
} from "shared/enemyAnimProfiles";
import { cleanupArcherBowVisual } from "./archerBowVisual";
import { playArrowRelease } from "./combatSfx";
import {
	dropEnemySkillPose,
	onEnemySkillImpactPose,
	startBossTransformPose,
	startEnemySkillPose,
} from "./enemySkillPose";
import { cleanupPolearmGripVisual } from "./polearmGripVisual";
import { cleanupSpearGripVisual } from "./spearGripVisual";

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

		const STAGES_BY_PRESET: Record<EnemyAnimProfileId, StageInfo[]> = {
			bow_archer: [
				{ key: "idle", badge: "1/4 待機（左手持弓・右手垂放）", head: "① 待機：左手持弓・右手垂放" },
				{ key: "alert", badge: "2/4 警戒（左手備戰・右手扶弦）", head: "② 警戒：左手備戰・右手扶弦" },
				{ key: "shoot", badge: "3/4 奧運反曲弓（抽箭翻弓→80°T字高肘滿弓＋聚風→點頭殘心）", head: "③ 奧運反曲弓：抽箭翻弓 → T字高肘滿弓 → 點頭殘心" },
				{ key: "bash", badge: "4/4 貼臉普攻（雙手拿弓揮擊）", head: "④ 貼臉普攻：雙手拿弓橫掃" },
			],
			spear_infantry: [
				{ key: "idle", badge: "1/5 待機（右手撐槍垂直・左手垂放）", head: "① 待機：右手撐槍垂直・左手垂放" },
				{ key: "alert", badge: "2/5 警戒（寬距雙手持槍・槍頭微挑朝前）", head: "② 警戒：寬距持槍・槍頭微挑朝前" },
				{ key: "run", badge: "3/5 跑步（輕快前傾・雙手持槍前衝）", head: "③ 跑步：輕快前傾・雙手持槍" },
				{ key: "thrust", badge: "4/5 普攻（攔拿扎：滑把前刺→抖槍→急抽）", head: "④ 普攻：攔拿扎（滑把前刺→抖槍→急抽）" },
				{ key: "flinch", badge: "5/5 受擊（0.18s 後仰・維持雙手持槍）", head: "⑤ 受擊：後仰硬直・維持雙手持槍" },
			],
			heavy_elite: [
				{ key: "idle", badge: "1/7 待機（右肩斜扛武器・深沉慢呼吸）", head: "① 待機：武器斜扛右肩・慢呼吸" },
				{ key: "alert", badge: "2/7 警戒（雙手胸前斜架・低重心）", head: "② 警戒：雙手胸前斜架" },
				{ key: "run", badge: "3/7 跑步（沉重前傾・雙手身側斜拖）", head: "③ 跑步：沉重前傾・武器斜拖" },
				{ key: "cleave", badge: "4/7 普攻（慢蓄力停頓半拍→雙手重劈砍）", head: "④ 普攻：停頓蓄力 → 重劈砍" },
				{ key: "flinch", badge: "5/7 受擊（0.15s 重甲微震・武器不散）", head: "⑤ 受擊：重甲硬扛微震" },
				{ key: "charge", badge: "6/7 技能・衝鋒（低頭壓低武器猛撞）", head: "⑥ 技能：低頭壓低武器衝鋒" },
				{ key: "smash", badge: "7/7 技能・重擊（雙手過頭停頓→狠砸）", head: "⑦ 技能：高舉過頭停頓 → 狠砸" },
			],
			polearm_boss: [
				{ key: "idle", badge: "1/8 待機（單手斜拄戰戟・左手負背）", head: "① 待機：斜拄戰戟・左手負背" },
				{ key: "alert", badge: "2/8 警戒（雙手橫戟架勢・微側身鎖定）", head: "② 警戒：雙手橫戟鎖定" },
				{ key: "run", badge: "3/8 跑步（單手後拖戰戟・大步奔襲）", head: "③ 跑步：單手後拖戰戟奔襲" },
				{ key: "combo", badge: "4/8 普攻（橫掃＋斜劈交替連擊）", head: "④ 普攻：大開大合橫掃 ↔ 斜劈" },
				{ key: "flinch", badge: "5/8 受擊（0.12s 霸體微震・戰戟不動）", head: "⑤ 受擊：霸體微震・不動如山" },
				{ key: "slam", badge: "6/8 技能・紅圈砸地（舉戟後仰→狠砸）", head: "⑥ 技能：紅圈過頭狠砸" },
				{ key: "sector", badge: "7/8 技能・扇形震波（低重心180°橫掃）", head: "⑦ 技能：低重心 180° 暴力橫掃" },
				{ key: "transform", badge: "8/8 二階魔化（舉戟咆哮→1.7x→橫掃爆氣）", head: "⑧ 二階魔化：咆哮 → 1.7x → 橫掃爆氣" },
			],
		};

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
		holder.Size = new UDim2(0, 360, 0, 62);
		holder.Parent = gui;

		function makeBtn(name: string, text: string, x: number, w: number, bg: Color3): TextButton {
			const btn = new Instance("TextButton");
			btn.Name = name;
			btn.Position = new UDim2(0, x, 0, 0);
			btn.Size = new UDim2(0, w, 0, 30);
			btn.BackgroundColor3 = bg;
			btn.BackgroundTransparency = 0.12;
			btn.BorderSizePixel = 0;
			btn.AutoButtonColor = true;
			btn.Font = Enum.Font.GothamBold;
			btn.TextSize = 12;
			btn.TextColor3 = Color3.fromRGB(255, 245, 214);
			btn.Text = text;
			btn.Parent = holder;
			const corner = new Instance("UICorner");
			corner.CornerRadius = new UDim(0, 7);
			corner.Parent = btn;
			const stroke = new Instance("UIStroke");
			stroke.Color = Color3.fromRGB(224, 178, 86);
			stroke.Thickness = 1.3;
			stroke.Transparency = 0.25;
			stroke.Parent = btn;
			return btn;
		}

		const presetBtns: { id: EnemyAnimProfileId; label: string; btn: TextButton }[] = [
			{ id: "bow_archer", label: "弓兵", btn: makeBtn("ToggleArcherBtn", "弓兵", 0, 58, Color3.fromRGB(36, 30, 24)) },
			{ id: "spear_infantry", label: "槍兵", btn: makeBtn("ToggleSpearBtn", "槍兵", 63, 58, Color3.fromRGB(36, 30, 24)) },
			{ id: "heavy_elite", label: "菁英", btn: makeBtn("ToggleEliteBtn", "菁英", 126, 58, Color3.fromRGB(36, 30, 24)) },
			{ id: "polearm_boss", label: "張遼", btn: makeBtn("ToggleBossBtn", "張遼", 189, 58, Color3.fromRGB(36, 30, 24)) },
		];
		const nextBtn = makeBtn("NextStageBtn", "下一段 ▸", 254, 80, Color3.fromRGB(48, 38, 28));
		nextBtn.Visible = false;

		const statusBadge = new Instance("TextLabel");
		statusBadge.Name = "StageBadge";
		statusBadge.Position = new UDim2(0, 0, 0, 35);
		statusBadge.Size = new UDim2(0, 350, 0, 24);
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
		let activeBaseScale = 1;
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

		function startPreviewRunTrack(model: Model, speed = 1.1): void {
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
				t.Play(0.16, 1, speed);
				previewRunTrack = t;
			}
		}

		function updateButtons(): void {
			for (const item of presetBtns) {
				const active = activeModel !== undefined && activePreset === item.id;
				item.btn.Text = active ? `× ${item.label}` : item.label;
				item.btn.BackgroundColor3 = active ? Color3.fromRGB(132, 46, 36) : Color3.fromRGB(36, 30, 24);
			}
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
			bb.Size = new UDim2(0, 290, 0, 32);
			bb.StudsOffset = new Vector3(0, 2.55, 0);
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

		function restoreBaseScale(model: Model): void {
			if (!model.Parent) return;
			model.SetAttribute("BossTransforming", undefined);
			if (math.abs(model.GetScale() - activeBaseScale) > 0.01) {
				pcall(() => model.ScaleTo(activeBaseScale));
			}
		}

		function stopPreviewLoop(): void {
			loopToken += 1;
			skipRequested = false;
			stopPreviewRunTrack();
			if (activeModel) {
				dropEnemySkillPose(activeModel);
				cleanupArcherBowVisual(activeModel);
				cleanupSpearGripVisual(activeModel);
				cleanupPolearmGripVisual(activeModel);
				restoreBaseScale(activeModel);
				if (activeModel.Parent) activeModel.SetAttribute(PREVIEW_RUN_SPEED_ATTR, undefined);
			}
			activeModel = undefined;
			activePreset = undefined;
			headLabel = undefined;
			updateButtons();
		}

		function waitInterruptible(sec: number, token: number): boolean {
			const endAt = os.clock() + sec;
			while (os.clock() < endAt) {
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

		function runCommonStages(model: Model, key: string, token: number, runSpeed: number, runTrackRate: number): boolean {
			if (key === "idle") {
				stopPreviewRunTrack();
				model.SetAttribute(PREVIEW_RUN_SPEED_ATTR, undefined);
				model.SetAttribute(ENEMY_ALERT_ATTR, false);
				waitInterruptible(2.2, token);
				return true;
			}
			if (key === "alert") {
				stopPreviewRunTrack();
				model.SetAttribute(PREVIEW_RUN_SPEED_ATTR, undefined);
				model.SetAttribute(ENEMY_ALERT_ATTR, true);
				waitInterruptible(2.2, token);
				return true;
			}
			if (key === "run") {
				model.SetAttribute(ENEMY_ALERT_ATTR, true);
				model.SetAttribute(PREVIEW_RUN_SPEED_ATTR, runSpeed);
				startPreviewRunTrack(model, runTrackRate);
				waitInterruptible(2.4, token);
				stopPreviewRunTrack();
				model.SetAttribute(PREVIEW_RUN_SPEED_ATTR, undefined);
				return true;
			}
			if (key === "flinch") {
				stopPreviewRunTrack();
				model.SetAttribute(PREVIEW_RUN_SPEED_ATTR, undefined);
				model.SetAttribute(ENEMY_ALERT_ATTR, true);
				for (let i = 0; i < 3; i++) {
					const seq = ((model.GetAttribute(PREVIEW_FLINCH_SEQ_ATTR) as number | undefined) ?? 0) + 1;
					model.SetAttribute(PREVIEW_FLINCH_SEQ_ATTR, seq);
					if (!waitInterruptible(0.68, token)) break;
				}
				return true;
			}
			return false;
		}

		function runSkillStage(
			model: Model,
			kind: "aimLine" | "lane" | "circle" | "sector",
			windupDur: number,
			impactKind: "projectile" | "chargeEnd" | "slam" | "shockwave",
			holdAfterWindup: number,
			afterImpactWait: number,
			token: number,
			onImpact?: () => void,
		): void {
			const root = model.FindFirstChild("HumanoidRootPart") as BasePart | undefined;
			if (!root) return;
			previewTelegraphId -= 1;
			startEnemySkillPose(
				{
					id: previewTelegraphId,
					enemyId: -1,
					kind,
					origin: root.Position,
					dir: root.CFrame.LookVector,
					radius: 6,
					duration: windupDur,
					serverTime: Workspace.GetServerTimeNow(),
					enemyModel: model,
				},
				0,
			);
			if (!waitInterruptible(windupDur + holdAfterWindup, token)) {
				dropEnemySkillPose(model);
				return;
			}
			onEnemySkillImpactPose(impactKind, model);
			if (onImpact) onImpact();
			waitInterruptible(afterImpactWait, token);
		}

		function startPreviewLoop(model: Model, presetId: EnemyAnimProfileId): void {
			stopPreviewLoop();
			activeModel = model;
			activePreset = presetId;
			activeBaseScale = math.max(model.GetScale(), 0.1);
			headLabel = attachHeadBillboard(model);
			updateButtons();

			const token = loopToken;
			const stages = STAGES_BY_PRESET[presetId];
			let currentStageIdx = 0;

			task.spawn(() => {
				while (token === loopToken && model.Parent) {
					const stage = stages[currentStageIdx];
					setStageText(stage);
					restoreBaseScale(model);

					if (presetId === "bow_archer") {
						if (!runCommonStages(model, stage.key, token, 13, 1.05)) {
							if (stage.key === "shoot") {
								model.SetAttribute(ENEMY_ALERT_ATTR, true);
								runSkillStage(model, "aimLine", 0.75, "projectile", 0, 1.05, token, () => {
									spawnPreviewArrow(model);
									playArrowRelease(8);
								});
							} else if (stage.key === "bash") {
								model.SetAttribute(ENEMY_ALERT_ATTR, true);
								const seq = ((model.GetAttribute(BOW_BASH_SEQ_ATTR) as number | undefined) ?? 0) + 1;
								model.SetAttribute(BOW_BASH_SEQ_ATTR, seq);
								waitInterruptible(1.7, token);
							}
						}
					} else if (presetId === "spear_infantry") {
						if (!runCommonStages(model, stage.key, token, 14, 1.12)) {
							if (stage.key === "thrust") {
								model.SetAttribute(ENEMY_ALERT_ATTR, true);
								const seq1 = ((model.GetAttribute(SPEAR_THRUST_SEQ_ATTR) as number | undefined) ?? 0) + 1;
								model.SetAttribute(SPEAR_THRUST_SEQ_ATTR, seq1);
								if (waitInterruptible(1.18, token)) {
									model.SetAttribute(SPEAR_THRUST_SEQ_ATTR, seq1 + 1);
									waitInterruptible(1.18, token);
								}
							}
						}
					} else if (presetId === "heavy_elite") {
						if (!runCommonStages(model, stage.key, token, 12, 0.86)) {
							model.SetAttribute(ENEMY_ALERT_ATTR, true);
							if (stage.key === "cleave") {
								const seq1 = ((model.GetAttribute(HEAVY_CLEAVE_SEQ_ATTR) as number | undefined) ?? 0) + 1;
								model.SetAttribute(HEAVY_CLEAVE_SEQ_ATTR, seq1);
								if (waitInterruptible(1.25, token)) {
									model.SetAttribute(HEAVY_CLEAVE_SEQ_ATTR, seq1 + 1);
									waitInterruptible(1.2, token);
								}
							} else if (stage.key === "charge") {
								runSkillStage(model, "lane", 0.55, "chargeEnd", 0.85, 0.75, token);
							} else if (stage.key === "smash") {
								runSkillStage(model, "circle", 0.85, "slam", 0, 1.0, token);
							}
						}
					} else if (presetId === "polearm_boss") {
						if (!runCommonStages(model, stage.key, token, 16, 1.05)) {
							model.SetAttribute(ENEMY_ALERT_ATTR, true);
							if (stage.key === "combo") {
								// 連播奇數橫掃 + 偶數斜劈，完整展現交替連擊
								const base = (model.GetAttribute(BOSS_COMBO_SEQ_ATTR) as number | undefined) ?? 0;
								const oddSeq = base % 2 === 0 ? base + 1 : base + 2;
								model.SetAttribute(BOSS_COMBO_SEQ_ATTR, oddSeq);
								if (waitInterruptible(1.05, token)) {
									model.SetAttribute(BOSS_COMBO_SEQ_ATTR, oddSeq + 1);
									waitInterruptible(1.15, token);
								}
							} else if (stage.key === "slam") {
								runSkillStage(model, "circle", 0.9, "slam", 0, 1.05, token);
							} else if (stage.key === "sector") {
								runSkillStage(model, "sector", 0.8, "shockwave", 0, 1.05, token);
							} else if (stage.key === "transform") {
								model.SetAttribute("BossTransforming", true);
								startBossTransformPose(model, 2.0);
								if (waitInterruptible(1.1, token)) {
									// 1.1s 放大至 1.7/1.5 倍模擬半血魔化張力爆發
									pcall(() => model.ScaleTo(activeBaseScale * (1.7 / 1.5)));
									if (waitInterruptible(0.9, token)) {
										onEnemySkillImpactPose("enrage", model);
										waitInterruptible(1.25, token);
									}
								}
								dropEnemySkillPose(model);
								restoreBaseScale(model);
							}
						}
					}

					if (token !== loopToken || !model.Parent) break;
					currentStageIdx = (currentStageIdx + 1) % stages.size();
				}
			});
		}

		for (const item of presetBtns) {
			item.btn.MouseButton1Click.Connect(() => {
				remote.FireServer("toggle", item.id);
			});
		}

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
