// 高密度長槍 11 招獨立 Roblox Studio 預覽器（嚴格限定 RunService.IsStudio()）。
// 完全不改動正式戰鬥邏輯、不新增傷害判定、不修改 lord-city.rbxl。
// 關閉預覽或角色重生／死亡時 100% 還原 Animator、Motor6D.Transform 與原武器視覺。

import {
	EARTH_SPEAR_CLIPS,
	EARTH_SPEAR_JOINT_NAMES,
	EARTH_SPEAR_PREVIEW_FPS,
	getEarthSpearStage,
	sampleEarthSpearClip,
	type EarthSpearClip,
} from "./earthSpearPreviewData";

const Players = game.GetService("Players");
const RunService = game.GetService("RunService");

const EXTRA_ZERO_JOINTS = ["LeftWrist", "LeftAnkle", "RightAnkle"] as const;
const SPEAR_SHAFT_LEN = 7.2;
const PREVIEW_WEAPON_NAME = "EarthSpearPreviewWeapon";
const SPEEDS: readonly number[] = [0.25, 0.5, 1];

interface PreviewRig {
	character: Model;
	humanoid: Humanoid;
	joints: Map<string, Motor6D>;
	savedTransforms: [Motor6D, CFrame][];
	hiddenParts: [BasePart, number][];
	weaponModel: Model;
	weaponParts: BasePart[];
	gripWeld: Weld;
	diedConn: RBXScriptConnection;
	ancestryConn: RBXScriptConnection;
}

function makePart(
	parent: Instance,
	name: string,
	size: Vector3,
	color: Color3,
	material: Enum.Material,
	shape: Enum.PartType = Enum.PartType.Block,
): Part {
	const p = new Instance("Part");
	p.Name = name;
	p.Size = size;
	p.Color = color;
	p.Material = material;
	p.Shape = shape;
	p.Anchored = false;
	p.CanCollide = false;
	p.CanQuery = false;
	p.CanTouch = false;
	p.Massless = true;
	p.CastShadow = false;
	p.TopSurface = Enum.SurfaceType.Smooth;
	p.BottomSurface = Enum.SurfaceType.Smooth;
	p.Parent = parent;
	return p;
}

function weldRigid(part0: BasePart, part1: BasePart): void {
	const wc = new Instance("WeldConstraint");
	wc.Part0 = part0;
	wc.Part1 = part1;
	wc.Parent = part1;
}

/**
 * 建立純視覺預覽長槍並以單一 Weld 焊在 RightHand（無雙 Weld 衝突）。
 * 局部座標：-X 指向槍尖、+X 指向槍尾。
 */
function buildPreviewSpear(character: Model, rightHand: BasePart): { model: Model; parts: BasePart[]; gripWeld: Weld } {
	const existing = character.FindFirstChild(PREVIEW_WEAPON_NAME);
	if (existing) existing.Destroy();

	const model = new Instance("Model");
	model.Name = PREVIEW_WEAPON_NAME;

	// 主槍桿（Cylinder 預設長軸在 X 軸，正好 -X 槍尖、+X 槍尾）
	const shaft = makePart(
		model,
		"Shaft",
		new Vector3(SPEAR_SHAFT_LEN, 0.16, 0.16),
		Color3.fromRGB(118, 42, 28),
		Enum.Material.Wood,
		Enum.PartType.Cylinder,
	);
	const baseCf = rightHand.CFrame;
	shaft.CFrame = baseCf;

	// 銀白槍刃（位於 -X 端）
	const tip = makePart(
		model,
		"Tip",
		new Vector3(1.15, 0.1, 0.28),
		Color3.fromRGB(224, 232, 242),
		Enum.Material.Metal,
	);
	tip.CFrame = baseCf.mul(new CFrame(-SPEAR_SHAFT_LEN * 0.5 - 0.52, 0, 0));
	weldRigid(shaft, tip);

	// 槍刃尖端收窄
	const tipPoint = makePart(
		model,
		"TipPoint",
		new Vector3(0.45, 0.08, 0.15),
		Color3.fromRGB(238, 244, 250),
		Enum.Material.Metal,
	);
	tipPoint.CFrame = baseCf.mul(new CFrame(-SPEAR_SHAFT_LEN * 0.5 - 1.25, 0, 0));
	weldRigid(shaft, tipPoint);

	// 金銅槍頸環與紅纓
	const collar = makePart(
		model,
		"Collar",
		new Vector3(0.24, 0.24, 0.24),
		Color3.fromRGB(214, 168, 66),
		Enum.Material.Metal,
		Enum.PartType.Cylinder,
	);
	collar.CFrame = baseCf.mul(new CFrame(-SPEAR_SHAFT_LEN * 0.5 + 0.08, 0, 0));
	weldRigid(shaft, collar);

	const tassel = makePart(
		model,
		"Tassel",
		new Vector3(0.32, 0.34, 0.34),
		Color3.fromRGB(198, 34, 34),
		Enum.Material.Fabric,
		Enum.PartType.Ball,
	);
	tassel.CFrame = baseCf.mul(new CFrame(-SPEAR_SHAFT_LEN * 0.5 + 0.26, -0.06, 0));
	weldRigid(shaft, tassel);

	// 金銅槍纂（位於 +X 尾端）
	const butt = makePart(
		model,
		"Butt",
		new Vector3(0.36, 0.22, 0.22),
		Color3.fromRGB(206, 160, 62),
		Enum.Material.Metal,
		Enum.PartType.Cylinder,
	);
	butt.CFrame = baseCf.mul(new CFrame(SPEAR_SHAFT_LEN * 0.5 + 0.12, 0, 0));
	weldRigid(shaft, butt);

	model.PrimaryPart = shaft;
	model.Parent = character;

	const gripWeld = new Instance("Weld");
	gripWeld.Name = "EarthSpearPreviewGrip";
	gripWeld.Part0 = rightHand;
	gripWeld.Part1 = shaft;
	gripWeld.C0 = new CFrame();
	gripWeld.C1 = new CFrame();
	gripWeld.Parent = shaft;

	return {
		model,
		parts: [shaft, tip, tipPoint, collar, tassel, butt],
		gripWeld,
	};
}

/**
 * 暫時以 LocalTransparencyModifier 隱藏角色既有武器視覺（絕不刪除或改動正式武器結構與 Weld）。
 */
function hideExistingWeapons(character: Model): [BasePart, number][] {
	const hidden: [BasePart, number][] = [];
	const seen = new Set<BasePart>();

	const hideTree = (inst: Instance) => {
		if (inst.Name === PREVIEW_WEAPON_NAME) return;
		if (inst.IsA("BasePart") && !seen.has(inst)) {
			seen.add(inst);
			hidden.push([inst, inst.LocalTransparencyModifier]);
			inst.LocalTransparencyModifier = 1;
		}
		for (const d of inst.GetDescendants()) {
			if (d.IsA("BasePart") && !seen.has(d)) {
				seen.add(d);
				hidden.push([d, d.LocalTransparencyModifier]);
				d.LocalTransparencyModifier = 1;
			}
		}
	};

	for (const child of character.GetChildren()) {
		if (child.Name === "Weapon" || child.Name === "FieldWeapon" || child.Name === "HeldWeapon" || child.IsA("Tool")) {
			hideTree(child);
		}
	}
	for (const d of character.GetDescendants()) {
		if (d.IsA("Weld") && d.Name === "WeaponGrip" && d.Parent && d.Parent !== character) {
			const ancestorModel = d.FindFirstAncestorOfClass("Model");
			if (ancestorModel && ancestorModel !== character && ancestorModel.Name !== PREVIEW_WEAPON_NAME) {
				hideTree(ancestorModel);
			} else if (d.Parent.IsA("BasePart")) {
				hideTree(d.Parent);
			}
		}
	}
	return hidden;
}

function collectCharacterJoints(character: Model): Map<string, Motor6D> {
	const wanted = new Set<string>();
	for (const n of EARTH_SPEAR_JOINT_NAMES) wanted.add(n);
	for (const n of EXTRA_ZERO_JOINTS) wanted.add(n);

	const map = new Map<string, Motor6D>();
	for (const d of character.GetDescendants()) {
		if (d.IsA("Motor6D") && wanted.has(d.Name) && !map.has(d.Name)) {
			map.set(d.Name, d);
		}
	}
	return map;
}

function styleBtn(btn: TextButton, bg: Color3, borderColor: Color3, textSize = 11): UIStroke {
	btn.BackgroundColor3 = bg;
	btn.BackgroundTransparency = 0.08;
	btn.BorderSizePixel = 0;
	btn.AutoButtonColor = true;
	btn.Font = Enum.Font.GothamBold;
	btn.TextSize = textSize;
	btn.TextColor3 = Color3.fromRGB(246, 240, 224);
	const corner = new Instance("UICorner");
	corner.CornerRadius = new UDim(0, 6);
	corner.Parent = btn;
	const stroke = new Instance("UIStroke");
	stroke.Color = borderColor;
	stroke.Thickness = 1.2;
	stroke.Transparency = 0.25;
	stroke.Parent = btn;
	return stroke;
}

function initEarthSpearPreview(): void {
	const player = Players.LocalPlayer;
	const playerGui = player.WaitForChild("PlayerGui");

	const oldGui = playerGui.FindFirstChild("EarthSpearPreviewGui");
	if (oldGui) oldGui.Destroy();

	const gui = new Instance("ScreenGui");
	gui.Name = "EarthSpearPreviewGui";
	gui.ResetOnSpawn = false;
	gui.DisplayOrder = 42;
	gui.ZIndexBehavior = Enum.ZIndexBehavior.Sibling;
	gui.Parent = playerGui;

	// 收合小按鈕：放在左側中段（避開左上血條、左下四兵種 StudioAnimPreviewGui、右上 GM、右下技能鍵）
	const togglePanelBtn = new Instance("TextButton");
	togglePanelBtn.Name = "EarthSpearToggleBtn";
	togglePanelBtn.AnchorPoint = new Vector2(0, 0.5);
	togglePanelBtn.Position = new UDim2(0, 14, 0.42, 0);
	togglePanelBtn.Size = UDim2.fromOffset(108, 30);
	togglePanelBtn.Text = "長槍11招 ▸";
	togglePanelBtn.Parent = gui;
	const toggleBtnStroke = styleBtn(togglePanelBtn, Color3.fromRGB(34, 30, 26), Color3.fromRGB(218, 174, 84), 12);

	const panel = new Instance("Frame");
	panel.Name = "EarthSpearPanel";
	panel.AnchorPoint = new Vector2(0, 0);
	panel.Position = new UDim2(0, 14, 0.42, 20);
	panel.Size = UDim2.fromOffset(268, 336);
	panel.BackgroundColor3 = Color3.fromRGB(22, 24, 32);
	panel.BackgroundTransparency = 0.08;
	panel.BorderSizePixel = 0;
	panel.Visible = false;
	panel.Active = true;
	panel.Parent = gui;

	const panelCorner = new Instance("UICorner");
	panelCorner.CornerRadius = new UDim(0, 10);
	panelCorner.Parent = panel;
	const panelStroke = new Instance("UIStroke");
	panelStroke.Color = Color3.fromRGB(218, 174, 84);
	panelStroke.Thickness = 1.4;
	panelStroke.Transparency = 0.2;
	panelStroke.Parent = panel;

	// 頂部開關列：開啟／關閉預覽 ＋ 全部輪播
	const powerBtn = new Instance("TextButton");
	powerBtn.Position = UDim2.fromOffset(8, 8);
	powerBtn.Size = UDim2.fromOffset(154, 28);
	powerBtn.Text = "▶ 開啟預覽";
	powerBtn.Parent = panel;
	styleBtn(powerBtn, Color3.fromRGB(40, 112, 68), Color3.fromRGB(118, 224, 152), 12);

	const cycleBtn = new Instance("TextButton");
	cycleBtn.Position = UDim2.fromOffset(168, 8);
	cycleBtn.Size = UDim2.fromOffset(92, 28);
	cycleBtn.Text = "輪播：關";
	cycleBtn.Parent = panel;
	styleBtn(cycleBtn, Color3.fromRGB(46, 48, 62), Color3.fromRGB(154, 162, 188), 11);

	// 即時資訊盒（招式名稱、本地時間、事件階段）
	const infoBox = new Instance("Frame");
	infoBox.Position = UDim2.fromOffset(8, 42);
	infoBox.Size = UDim2.fromOffset(252, 46);
	infoBox.BackgroundColor3 = Color3.fromRGB(14, 16, 22);
	infoBox.BackgroundTransparency = 0.15;
	infoBox.BorderSizePixel = 0;
	infoBox.Parent = panel;
	const infoCorner = new Instance("UICorner");
	infoCorner.CornerRadius = new UDim(0, 6);
	infoCorner.Parent = infoBox;

	const titleLbl = new Instance("TextLabel");
	titleLbl.Position = UDim2.fromOffset(8, 4);
	titleLbl.Size = UDim2.fromOffset(236, 18);
	titleLbl.BackgroundTransparency = 1;
	titleLbl.Font = Enum.Font.GothamBold;
	titleLbl.TextSize = 12;
	titleLbl.TextXAlignment = Enum.TextXAlignment.Left;
	titleLbl.TextColor3 = Color3.fromRGB(255, 222, 140);
	titleLbl.Text = "";
	titleLbl.Parent = infoBox;

	const statusLbl = new Instance("TextLabel");
	statusLbl.Position = UDim2.fromOffset(8, 24);
	statusLbl.Size = UDim2.fromOffset(236, 18);
	statusLbl.BackgroundTransparency = 1;
	statusLbl.Font = Enum.Font.Code;
	statusLbl.TextSize = 11;
	statusLbl.TextXAlignment = Enum.TextXAlignment.Left;
	statusLbl.TextColor3 = Color3.fromRGB(214, 224, 240);
	statusLbl.Text = "";
	statusLbl.Parent = infoBox;

	// 播放控制列：上一幀 / 播放暫停 / 下一幀
	const prevFrameBtn = new Instance("TextButton");
	prevFrameBtn.Position = UDim2.fromOffset(8, 94);
	prevFrameBtn.Size = UDim2.fromOffset(74, 26);
	prevFrameBtn.Text = "◀ 上幀";
	prevFrameBtn.Parent = panel;
	styleBtn(prevFrameBtn, Color3.fromRGB(48, 52, 68), Color3.fromRGB(160, 170, 198), 11);

	const playPauseBtn = new Instance("TextButton");
	playPauseBtn.Position = UDim2.fromOffset(88, 94);
	playPauseBtn.Size = UDim2.fromOffset(92, 26);
	playPauseBtn.Text = "⏸ 暫停";
	playPauseBtn.Parent = panel;
	styleBtn(playPauseBtn, Color3.fromRGB(68, 58, 36), Color3.fromRGB(224, 182, 92), 11);

	const nextFrameBtn = new Instance("TextButton");
	nextFrameBtn.Position = UDim2.fromOffset(186, 94);
	nextFrameBtn.Size = UDim2.fromOffset(74, 26);
	nextFrameBtn.Text = "下幀 ▶";
	nextFrameBtn.Parent = panel;
	styleBtn(nextFrameBtn, Color3.fromRGB(48, 52, 68), Color3.fromRGB(160, 170, 198), 11);

	// 速度切換列（0.25x / 0.5x / 1x）
	const speedBtns: TextButton[] = [];
	for (let i = 0; i < SPEEDS.size(); i++) {
		const sp = SPEEDS[i];
		const sb = new Instance("TextButton");
		sb.Position = UDim2.fromOffset(8 + i * 86, 126);
		sb.Size = UDim2.fromOffset(80, 24);
		sb.Text = tostring(sp) + "x";
		sb.Parent = panel;
		styleBtn(sb, Color3.fromRGB(44, 48, 62), Color3.fromRGB(150, 160, 186), 11);
		speedBtns.push(sb);
	}

	// 11 招網格按鈕（3 欄 × 4 列）
	const clipBtns: TextButton[] = [];
	for (let i = 0; i < EARTH_SPEAR_CLIPS.size(); i++) {
		const clip = EARTH_SPEAR_CLIPS[i];
		const col = i % 3;
		const row = math.floor(i / 3);
		const cb = new Instance("TextButton");
		cb.Position = UDim2.fromOffset(8 + col * 86, 158 + row * 34);
		cb.Size = UDim2.fromOffset(80, 28);
		cb.Text = clip.id;
		cb.TextTruncate = Enum.TextTruncate.AtEnd;
		cb.Parent = panel;
		styleBtn(cb, Color3.fromRGB(38, 42, 54), Color3.fromRGB(130, 140, 168), 10);
		clipBtns.push(cb);
	}

	// 底部提示列
	const hintLbl = new Instance("TextLabel");
	hintLbl.Position = UDim2.fromOffset(8, 298);
	hintLbl.Size = UDim2.fromOffset(252, 32);
	hintLbl.BackgroundTransparency = 1;
	hintLbl.Font = Enum.Font.Gotham;
	hintLbl.TextSize = 10;
	hintLbl.TextWrapped = true;
	hintLbl.TextXAlignment = Enum.TextXAlignment.Left;
	hintLbl.TextColor3 = Color3.fromRGB(172, 182, 204);
	hintLbl.Text = "Studio 專用預覽（零傷害判定）· 關閉即完整還原 Animator 與原武器";
	hintLbl.Parent = panel;

	// 預覽狀態
	let expanded = false;
	let previewActive = false;
	let playing = true;
	let autoCycle = false;
	let speedIdx = 2; // 預設 1x
	let clipIdx = 0;
	let localTime = 0;

	let rig: PreviewRig | undefined;
	let preAnimConn: RBXScriptConnection | undefined;
	let preSimConn: RBXScriptConnection | undefined;

	function currentClip(): EarthSpearClip {
		return EARTH_SPEAR_CLIPS[clipIdx];
	}

	function restoreTransforms(targetRig: PreviewRig): void {
		for (let i = targetRig.savedTransforms.size() - 1; i >= 0; i--) {
			const [joint, orig] = targetRig.savedTransforms[i];
			if (joint.Parent) joint.Transform = orig;
		}
		targetRig.savedTransforms.clear();
	}

	function refreshUi(): void {
		const clip = currentClip();
		const totalFrames = math.max(1, math.round(clip.duration * EARTH_SPEAR_PREVIEW_FPS));
		const curFrame = math.clamp(math.round(localTime * EARTH_SPEAR_PREVIEW_FPS), 0, totalFrames);
		const stage = getEarthSpearStage(clip, localTime);
		const noWeaponTag = clip.isRoll ? " · 無槍" : "";

		togglePanelBtn.Text = previewActive
			? (expanded ? "● 長槍11招 ▾" : "● 長槍11招 ▸")
			: (expanded ? "長槍11招 ▾" : "長槍11招 ▸");
		toggleBtnStroke.Color = previewActive ? Color3.fromRGB(118, 232, 154) : Color3.fromRGB(218, 174, 84);

		powerBtn.Text = previewActive ? "■ 關閉預覽（還原）" : "▶ 開啟預覽";
		powerBtn.BackgroundColor3 = previewActive ? Color3.fromRGB(148, 46, 46) : Color3.fromRGB(40, 112, 68);

		cycleBtn.Text = autoCycle ? "輪播：開" : "輪播：關";
		cycleBtn.BackgroundColor3 = autoCycle ? Color3.fromRGB(128, 86, 30) : Color3.fromRGB(46, 48, 62);

		playPauseBtn.Text = playing ? "⏸ 暫停" : "▶ 播放";
		titleLbl.Text = clip.id + " · " + clip.title;
		statusLbl.Text = string.format("%.2fs / %.2fs (%d/%df) · %s%s", localTime, clip.duration, curFrame, totalFrames, stage, noWeaponTag);

		for (let i = 0; i < speedBtns.size(); i++) {
			speedBtns[i].BackgroundColor3 = i === speedIdx ? Color3.fromRGB(136, 98, 36) : Color3.fromRGB(44, 48, 62);
		}
		for (let i = 0; i < clipBtns.size(); i++) {
			clipBtns[i].BackgroundColor3 = i === clipIdx ? Color3.fromRGB(142, 96, 32) : Color3.fromRGB(38, 42, 54);
		}
	}

	function disablePreview(): void {
		previewActive = false;
		if (preAnimConn) {
			preAnimConn.Disconnect();
			preAnimConn = undefined;
		}
		if (preSimConn) {
			preSimConn.Disconnect();
			preSimConn = undefined;
		}
		if (rig) {
			const target = rig;
			rig = undefined;
			target.diedConn.Disconnect();
			target.ancestryConn.Disconnect();
			restoreTransforms(target);
			if (target.weaponModel.Parent) {
				target.weaponModel.Destroy();
			}
			for (const [part, origMod] of target.hiddenParts) {
				if (part.Parent) {
					part.LocalTransparencyModifier = origMod;
				}
			}
		}
		refreshUi();
	}

	function applyPoseFrame(dt: number): void {
		if (!previewActive || !rig) return;
		const target = rig;
		if (!target.character.Parent || target.humanoid.Health <= 0) {
			disablePreview();
			return;
		}

		// 先歸還上一幀（若 PreAnimation 未觸發）
		restoreTransforms(target);

		const clip = currentClip();
		if (playing) {
			localTime += dt * SPEEDS[speedIdx];
			if (localTime >= clip.duration) {
				if (autoCycle) {
					clipIdx = (clipIdx + 1) % EARTH_SPEAR_CLIPS.size();
					localTime = 0;
				} else {
					localTime = clip.duration > 1e-4 ? localTime % clip.duration : 0;
				}
			}
		}

		const activeClip = currentClip();
		const sample = sampleEarthSpearClip(activeClip, localTime);

		// 計算角色高度縮放，確保 RootPositionOffset 與角色體型相符
		const tall = target.humanoid.FindFirstChild("BodyHeightScale");
		const heightScale = target.character.GetScale() * (tall?.IsA("NumberValue") ? tall.Value : 1);

		// 套用 12 個參考包關節（RootRotation 與 RootPositionOffset 僅套在 LowerTorso/Root 的 Motor6D.Transform，絕不旋轉 HRP）
		for (let i = 0; i < EARTH_SPEAR_JOINT_NAMES.size(); i++) {
			const name = EARTH_SPEAR_JOINT_NAMES[i];
			const joint = target.joints.get(name);
			if (!joint) continue;
			target.savedTransforms.push([joint, joint.Transform]);
			if (i === 0) {
				joint.Transform = new CFrame(sample.rootOffset.mul(heightScale)).mul(sample.jointRots[0]);
			} else {
				joint.Transform = sample.jointRots[i];
			}
		}

		// 其餘未在參考包中的末端關節於預覽期間歸零，避免預設動畫殘留干擾
		for (const extraName of EXTRA_ZERO_JOINTS) {
			const joint = target.joints.get(extraName);
			if (!joint) continue;
			target.savedTransforms.push([joint, joint.Transform]);
			joint.Transform = new CFrame();
		}

		// 更新獨立預覽長槍的單一 RightHand Weld.C0（gripRatio 沿 -X 槍尖 / +X 槍尾偏移）
		const gripOffsetX = (sample.gripRatio - 0.5) * SPEAR_SHAFT_LEN;
		target.gripWeld.C0 = new CFrame(0, -0.1, 0).mul(sample.gripRot).mul(new CFrame(gripOffsetX, 0, 0));

		const targetTrans = sample.equipped ? 0 : 1;
		for (const wp of target.weaponParts) {
			if (wp.Parent && wp.LocalTransparencyModifier !== targetTrans) {
				wp.LocalTransparencyModifier = targetTrans;
			}
		}

		refreshUi();
	}

	function enablePreview(): void {
		disablePreview();
		const character = player.Character;
		if (!character) return;
		const humanoid = character.FindFirstChildOfClass("Humanoid");
		const rightHand = character.FindFirstChild("RightHand");
		if (!humanoid || humanoid.Health <= 0 || !rightHand?.IsA("BasePart")) return;

		const joints = collectCharacterJoints(character);
		const hiddenParts = hideExistingWeapons(character);
		const built = buildPreviewSpear(character, rightHand);

		const diedConn = humanoid.Died.Connect(() => disablePreview());
		const ancestryConn = character.AncestryChanged.Connect((_, parent) => {
			if (!parent) disablePreview();
		});

		rig = {
			character,
			humanoid,
			joints,
			savedTransforms: [],
			hiddenParts,
			weaponModel: built.model,
			weaponParts: built.parts,
			gripWeld: built.gripWeld,
			diedConn,
			ancestryConn,
		};
		previewActive = true;

		// PreAnimation 歸還 Animator 原始 Transform，PreSimulation 在 Animator 寫完後覆寫預覽姿勢
		preAnimConn = RunService.PreAnimation.Connect(() => {
			if (rig) restoreTransforms(rig);
		});
		preSimConn = RunService.PreSimulation.Connect((dt) => {
			applyPoseFrame(dt);
		});
		refreshUi();
	}

	// 按鈕事件綁定
	togglePanelBtn.MouseButton1Click.Connect(() => {
		expanded = !expanded;
		panel.Visible = expanded;
		refreshUi();
	});

	powerBtn.MouseButton1Click.Connect(() => {
		if (previewActive) {
			disablePreview();
		} else {
			enablePreview();
		}
	});

	cycleBtn.MouseButton1Click.Connect(() => {
		autoCycle = !autoCycle;
		refreshUi();
	});

	playPauseBtn.MouseButton1Click.Connect(() => {
		playing = !playing;
		refreshUi();
	});

	const stepFrame = (deltaFrames: number) => {
		playing = false;
		const clip = currentClip();
		const stepSec = 1 / EARTH_SPEAR_PREVIEW_FPS;
		let nextT = localTime + deltaFrames * stepSec;
		if (nextT < 0) nextT = clip.duration;
		else if (nextT > clip.duration) nextT = 0;
		localTime = nextT;
		refreshUi();
	};

	prevFrameBtn.MouseButton1Click.Connect(() => stepFrame(-1));
	nextFrameBtn.MouseButton1Click.Connect(() => stepFrame(1));

	for (let i = 0; i < speedBtns.size(); i++) {
		const idx = i;
		speedBtns[i].MouseButton1Click.Connect(() => {
			speedIdx = idx;
			refreshUi();
		});
	}

	for (let i = 0; i < clipBtns.size(); i++) {
		const idx = i;
		clipBtns[i].MouseButton1Click.Connect(() => {
			clipIdx = idx;
			localTime = 0;
			if (!previewActive) {
				enablePreview();
			} else {
				refreshUi();
			}
		});
	}

	// 角色重生時自動還原並關閉預覽，確保不殘留任何物件或連線
	player.CharacterAdded.Connect(() => {
		if (previewActive) disablePreview();
	});

	refreshUi();
}

// 嚴格限定僅在 Roblox Studio 執行，發佈版與手機測試場零 UI、零執行、零開銷。
if (RunService.IsStudio()) {
	initEarthSpearPreview();
}
