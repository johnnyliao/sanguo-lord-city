// 伺服器：Studio 專用四兵種（弓兵／槍兵／重甲菁英／張遼）一鍵預覽生成工具（嚴格限定 RunService.IsStudio()，正式服與測試場完全不啟用）。
import { ANIM_PREVIEW_TAG, ANIM_PROFILE_ATTR, type EnemyAnimProfileId } from "shared/enemyAnimProfiles";
import { attachBanditSpear, attachEliteHammer } from "./enemies";
import { attachRangedVisual } from "./enemySkills";
import { generalModel } from "./generalModel";
import { attachZhangliaoHalberd } from "./zhangliaoHalberd";

const RunService = game.GetService("RunService");

if (RunService.IsStudio()) {
	const CollectionService = game.GetService("CollectionService");
	const Players = game.GetService("Players");
	const ReplicatedStorage = game.GetService("ReplicatedStorage");
	const ServerStorage = game.GetService("ServerStorage");
	const Workspace = game.GetService("Workspace");

	const REMOTE_NAME = "StudioAnimPreview";
	const IDLE_ANIM_ID = "rbxassetid://507766388";

	interface PreviewPreset {
		readonly id: EnemyAnimProfileId;
		readonly label: string;
		readonly avatarTemplate: string;
		readonly enemyKind: "normal" | "elite" | "general";
		readonly role: "ranged" | "melee";
		readonly charId?: string;
		readonly scale: number;
		readonly attachVisual: (model: Model) => void;
	}

	/** 四兵種 Studio 動作展示設定表。 */
	const PREVIEW_PRESETS: Record<EnemyAnimProfileId, PreviewPreset> = {
		bow_archer: {
			id: "bow_archer",
			label: "展示用黃巾弓兵",
			avatarTemplate: "xiaobing_huangjin",
			enemyKind: "normal",
			role: "ranged",
			scale: 1,
			attachVisual: attachRangedVisual,
		},
		spear_infantry: {
			id: "spear_infantry",
			label: "展示用黃巾長槍兵",
			avatarTemplate: "xiaobing_huangjin",
			enemyKind: "normal",
			role: "melee",
			scale: 1,
			attachVisual: attachBanditSpear,
		},
		heavy_elite: {
			id: "heavy_elite",
			label: "展示用重甲菁英",
			avatarTemplate: "xiaobing_huangjin_boss",
			enemyKind: "elite",
			role: "melee",
			scale: 1.3,
			attachVisual: attachEliteHammer,
		},
		polearm_boss: {
			id: "polearm_boss",
			label: "展示用關主張遼",
			avatarTemplate: "zhangliao",
			enemyKind: "general",
			role: "melee",
			charId: "zhangliao",
			scale: 1.5,
			attachVisual: (model) => {
				attachZhangliaoHalberd(model);
			},
		},
	};

	let remote = ReplicatedStorage.FindFirstChild(REMOTE_NAME) as RemoteEvent | undefined;
	if (!remote) {
		remote = new Instance("RemoteEvent");
		remote.Name = REMOTE_NAME;
		remote.Parent = ReplicatedStorage;
	}

	const activeByUserId = new Map<number, Model>();
	const activePresetByUserId = new Map<number, EnemyAnimProfileId>();

	function destroyPreview(userId: number): void {
		const existing = activeByUserId.get(userId);
		activeByUserId.delete(userId);
		activePresetByUserId.delete(userId);
		if (existing && existing.Parent) {
			existing.Destroy();
		}
	}

	function resolveGroundPosition(playerChar: Model, targetPos: Vector3, fallbackY: number): number {
		const params = new RaycastParams();
		params.FilterType = Enum.RaycastFilterType.Exclude;
		params.FilterDescendantsInstances = [playerChar];
		params.RespectCanCollide = true;
		const hit = Workspace.Raycast(new Vector3(targetPos.X, targetPos.Y + 12, targetPos.Z), new Vector3(0, -32, 0), params);
		return hit ? hit.Position.Y : fallbackY;
	}

	function clonePreviewAvatar(preset: PreviewPreset): Model | undefined {
		const tpl = ServerStorage.FindFirstChild("Avatars")?.FindFirstChild(preset.avatarTemplate);
		if (tpl && tpl.IsA("Model")) return tpl.Clone();
		if (preset.charId) return generalModel(preset.charId, Color3.fromRGB(160, 42, 42));
		return undefined;
	}

	function spawnPreviewModel(player: Player, preset: PreviewPreset): Model | undefined {
		const ch = player.Character;
		const playerRoot = ch?.FindFirstChild("HumanoidRootPart");
		if (!ch || !playerRoot?.IsA("BasePart")) return undefined;

		const model = clonePreviewAvatar(preset);
		if (!model) return undefined;
		model.Name = `StudioPreview_${preset.id}`;

		for (const d of model.GetDescendants()) {
			if (!d.IsA("BasePart")) continue;
			d.Anchored = d.Name === "HumanoidRootPart";
			d.CanCollide = false;
			d.CanQuery = false;
			d.CanTouch = false;
		}
		if (preset.scale !== 1) {
			model.ScaleTo(model.GetScale() * preset.scale);
		}

		const hum = model.FindFirstChildOfClass("Humanoid");
		const root = model.FindFirstChild("HumanoidRootPart");
		if (!hum || !root?.IsA("BasePart")) {
			model.Destroy();
			return undefined;
		}

		hum.MaxHealth = math.huge;
		hum.Health = math.huge;
		hum.WalkSpeed = 0;
		hum.JumpPower = 0;
		hum.AutoRotate = false;
		hum.DisplayDistanceType = Enum.HumanoidDisplayDistanceType.None;
		for (const st of [Enum.HumanoidStateType.FallingDown, Enum.HumanoidStateType.Ragdoll]) {
			hum.SetStateEnabled(st, false);
		}

		// 在玩家正前方約 9 格地面生成，面朝玩家右側方便近距離檢視四兵種動作與武器握點。
		const look = playerRoot.CFrame.LookVector;
		const flatFwd = new Vector3(look.X, 0, look.Z);
		const fwd = flatFwd.Magnitude > 0.05 ? flatFwd.Unit : new Vector3(0, 0, -1);
		const sideFace = fwd.Cross(Vector3.yAxis).Unit;
		const rawPos = playerRoot.Position.add(fwd.mul(preset.scale >= 1.4 ? 10 : 8));
		const playerHum = ch.FindFirstChildOfClass("Humanoid");
		const fallbackFloorY = playerRoot.Position.Y - (playerHum ? playerHum.HipHeight + playerRoot.Size.Y * 0.5 : 3);
		const floorY = resolveGroundPosition(ch, rawPos, fallbackFloorY);
		const spawnY = floorY + hum.HipHeight + root.Size.Y * 0.5;
		const spawnPos = new Vector3(rawPos.X, spawnY, rawPos.Z);
		model.PivotTo(CFrame.lookAt(spawnPos, spawnPos.add(sideFace)));

		model.SetAttribute(ANIM_PROFILE_ATTR, preset.id);
		model.SetAttribute("EnemyKind", preset.enemyKind);
		model.SetAttribute("EnemyRole", preset.role);
		if (preset.charId) model.SetAttribute("CharId", preset.charId);
		model.Parent = Workspace;

		// 先 Parent 到 Workspace 再掛武器並啟動 R15 基礎待機軌，與實戰敵人一致。
		preset.attachVisual(model);
		CollectionService.AddTag(model, ANIM_PREVIEW_TAG);

		let animator = hum.FindFirstChildOfClass("Animator");
		if (!animator) {
			animator = new Instance("Animator");
			animator.Parent = hum;
		}
		const idleAnim = new Instance("Animation");
		idleAnim.AnimationId = IDLE_ANIM_ID;
		const [ok, track] = pcall(() => animator!.LoadAnimation(idleAnim));
		if (ok && track) {
			const t = track as AnimationTrack;
			t.Looped = true;
			t.Play(0.1);
		}

		return model;
	}

	remote.OnServerEvent.Connect((player, action, presetArg) => {
		if (action === "remove") {
			destroyPreview(player.UserId);
			remote!.FireClient(player, undefined, undefined);
			return;
		}
		if (action !== "toggle") return;
		const presetId = (typeIs(presetArg, "string") ? presetArg : "bow_archer") as EnemyAnimProfileId;
		const preset = PREVIEW_PRESETS[presetId] ?? PREVIEW_PRESETS.bow_archer;

		const currentPreset = activePresetByUserId.get(player.UserId);
		if (currentPreset === preset.id && activeByUserId.has(player.UserId)) {
			destroyPreview(player.UserId);
			remote!.FireClient(player, undefined, undefined);
			return;
		}

		destroyPreview(player.UserId);
		const model = spawnPreviewModel(player, preset);
		if (!model) return;
		activeByUserId.set(player.UserId, model);
		activePresetByUserId.set(player.UserId, preset.id);
		remote!.FireClient(player, model, preset.id);
	});

	Players.PlayerRemoving.Connect((player) => {
		destroyPreview(player.UserId);
	});
}
