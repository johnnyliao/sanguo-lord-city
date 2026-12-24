import { healLord } from "./contribution";
import { scaleDisplay } from "shared/mutationVisual";
import { RAW_CHARACTERS } from "shared/combat/data";
import { factionColor } from "shared/factionColor";
import { STEAL_PROMPT } from "shared/stealRules";
import { STEAL_HOLD_SECONDS, type OwnedGeneral } from "shared/city";
import { freezeCarried, releaseCarried, isCarried, getProfile, isHolding } from "./profile";
import { meleeGap, MELEE_HEIGHT } from "shared/fieldCombat";
import { damageEnemy, knockEnemy, playMoveAnims, visibleTo } from "./enemies";
import { generalModel } from "./generalModel";
import { attachEnemyWeapon, npcHit, npcSweep } from "./enemyWeapon";
import { ENEMY_GROUP } from "./collisionGroups";
import { isStunned, removeCompanionSpeed } from "./stealService";

const Players = game.GetService("Players");
const world = game.GetService("Workspace");
const party = new Map<Player, Buddy>();
const loading = new Set<Player>();
interface Buddy {
	id: string;
	lord: Humanoid;
	model: Model;
	root: BasePart;
	hum: Humanoid;
	anim: ReturnType<typeof playMoveAnims>;
	target?: Model;
	until: number;
	ready: number;
	pulse: number;
	speed: number;
	hp: number;
}

function dismiss(player: Player, keep = false) {
	const b = party.get(player);
	if (!b) return;
	party.delete(player);
	if (!keep) b.model.Destroy();
	if (b.lord.Parent) {
		b.lord.MaxHealth -= b.hp;
		if (b.speed !== 0) removeCompanionSpeed(player, b.lord, b.speed);
	}
	player.SetAttribute("CompanionChar", undefined);
	player.SetAttribute("GuardHP", undefined);
}

function summon(player: Player, lord: Humanoid, g: OwnedGeneral) {
	const def = RAW_CHARACTERS.find((d) => d.id === g.charId);
	if (!def) return;
	const model = generalModel(g.charId, factionColor(def.country));
	const root = model.FindFirstChild("HumanoidRootPart");
	const hum = model.FindFirstChildOfClass("Humanoid");
	if (!root?.IsA("BasePart") || !hum || !lord.RootPart || player.Parent !== Players ||
		player.Character !== lord.Parent || getProfile(player)?.companionId !== g.instanceId) {
		model.Destroy();
		return;
	}
	model.Name = "Companion_" + player.UserId;
	model.PrimaryPart = root;
	scaleDisplay(model, g.mutationId, true);
	model.SetAttribute("CharId", g.charId);
	model.SetAttribute("GeneralUid", g.uid);
	if (g.mutationId !== "normal") {
		model.SetAttribute("MutationId", g.mutationId);
		model.AddTag("MutationFx");
	}
	attachEnemyWeapon(model, g.charId);
	for (const part of model.GetDescendants()) {
		if (!part.IsA("BasePart")) continue;
		part.Anchored = false;
		part.CanCollide = part === root;
		part.CanTouch = false;
		part.CanQuery = false;
		part.CollisionGroup = ENEMY_GROUP;
	}
	for (const state of [Enum.HumanoidStateType.FallingDown, Enum.HumanoidStateType.Ragdoll]) hum.SetStateEnabled(state, false);
	hum.DisplayName = "隨行・" + def.name;
	hum.HealthDisplayType = Enum.HumanoidHealthDisplayType.AlwaysOff;
	hum.NameDisplayDistance = 36;
	model.PivotTo(lord.RootPart.CFrame.mul(new CFrame(3, 1, 2)));
	model.Parent = world;
	root.SetNetworkOwner(undefined);
	const anim = playMoveAnims(hum, "rbxassetid://100367276490268");
	const hp = g.charId === "sunce" ? lord.MaxHealth * 0.1 : 0;
	lord.MaxHealth += hp;
	player.SetAttribute("CompanionChar", g.charId);
	party.set(player, { id: g.instanceId, lord, model, hum, root, anim, hp, speed: 0,
		until: 0, ready: 0, pulse: os.clock() + 5 });
}

export function focusEnemy(player: Player, model: Model) {
	const b = party.get(player);
	if (!b) return;
	player.SetAttribute("FieldCombatAt", os.clock());
	b.target = model;
	b.until = os.clock() + 5;
}

const COMPANION_TURN_RATE = 12;

function turnTowards(root: BasePart, dir: Vector3, dt: number): void {
	const goal = new Vector3(dir.X, 0, dir.Z);
	if (goal.Magnitude < 0.01) return;
	const goalUnit = goal.Unit;
	const look = new Vector3(root.CFrame.LookVector.X, 0, root.CFrame.LookVector.Z);
	if (look.Magnitude < 0.01) {
		root.CFrame = CFrame.lookAt(root.Position, root.Position.add(goalUnit));
		return;
	}
	const cur = look.Unit;
	const angle = math.atan2(cur.Z * goalUnit.X - cur.X * goalUnit.Z, cur.Dot(goalUnit));
	if (math.abs(angle) < 0.005) return;
	const stepAngle = math.clamp(angle, -COMPANION_TURN_RATE * dt, COMPANION_TURN_RATE * dt);
	const nextDir = CFrame.Angles(0, stepAngle, 0).VectorToWorldSpace(cur);
	root.CFrame = CFrame.lookAt(root.Position, root.Position.add(nextDir));
}

function step(player: Player, now: number, dt: number) {
	const p = getProfile(player);
	const lord = player.Character?.FindFirstChildOfClass("Humanoid");
	const origin = lord?.RootPart;
	const b = party.get(player);
	if (b && b.lord.Health <= 0 && b.id === p?.companionId && !isCarried(b.id) && b.root.IsDescendantOf(world) &&
		p.generals.some(g => g.instanceId === b.id && !g.bound && !g.isStarter)) {
		dismiss(player, true);
		b.root.Anchored = true;
		const ray = new RaycastParams();
		ray.FilterType = Enum.RaycastFilterType.Exclude;
		ray.FilterDescendantsInstances = [b.model, ...(player.Character ? [player.Character] : [])];
		ray.RespectCanCollide = true;
		const floor = world.Raycast(b.root.Position.add(Vector3.yAxis.mul(3)), Vector3.yAxis.mul(-32), ray);
		if (!floor) {
			b.model.Destroy();
			return;
		}
		const height = b.hum.HipHeight + b.root.Size.Y / 2;
		b.root.CFrame = b.root.CFrame.Rotation.add(floor.Position.add(Vector3.yAxis.mul(height)));
		b.model.SetAttribute("Dropped", true);
		b.model.SetAttribute("OwnerUserId", player.UserId);
		const prompt = new Instance("ProximityPrompt");
		prompt.Name = STEAL_PROMPT;
		prompt.ActionText = "抱走隨行武將";
		prompt.RequiresLineOfSight = false;
		prompt.HoldDuration = STEAL_HOLD_SECONDS;
		prompt.Parent = b.root;
		freezeCarried(b.id, 0);
		task.delay(12, () => {
			if (b.model.GetAttribute("StealState") === "carried") return;
			releaseCarried(b.id);
			b.model.Destroy();
		});
		return;
	}
	if (!lord || !origin || lord.Health <= 0 || !p?.companionId || isCarried(p.companionId) || b && (b.id !== p.companionId ||
		lord !== b.lord || b.hum.Health <= 0 || !b.root.IsDescendantOf(world))) {
		dismiss(player);
		return;
	}
	if (!b) {
		if (loading.has(player)) return;
		const g = p.generals.find((item) => item.instanceId === p.companionId);
		if (!g) return;
		loading.add(player);
		task.spawn(() => {
			const [ok, err] = pcall(() => summon(player, lord, g));
			if (!ok) { warn(err); task.wait(5); }
			loading.delete(player);
		});
		return;
	}
	if (isStunned(player) || isHolding(player.UserId)) {
		b.target = undefined;
		b.hum.Move(Vector3.zero);
		b.anim.run?.Stop();
		return;
	}
	const id = player.GetAttribute("CompanionChar");
	const rested = now - ((player.GetAttribute("FieldCombatAt") as number | undefined) ?? -10) > 5;
	const bonus = id === "zhaoyun" ? 0.05 : id === "machao" && rested ? 0.1 : 0;
	const base = lord.WalkSpeed - b.speed;
	if (math.abs(b.speed - base * bonus) > 0.001) {
		b.speed = base * bonus;
		lord.WalkSpeed = base + b.speed;
	}
	if (now >= b.pulse) {
		b.pulse = now + 5;
		if (id === "zhenji") healLord(player, lord, 5);
		if (id === "sunquan") player.SetAttribute("GuardHP", 5);
	}
	const target = b.target;
	const enemy = target?.FindFirstChildOfClass("Humanoid");
	const victim = enemy?.RootPart;
	let goal = origin.CFrame.PointToWorldSpace(new Vector3(3, 0, 2));
	const pos = b.root.Position;
	const distToLord = pos.sub(origin.Position).Magnitude;
	if (distToLord > 55) {
		b.model.PivotTo(origin.CFrame.mul(new CFrame(3, 1, 2)));
		b.root.AssemblyLinearVelocity = Vector3.zero;
		b.target = undefined;
		return;
	}
	if (target && enemy && enemy.Health > 0 && victim && now < b.until && visibleTo(target, player) &&
		victim.Position.sub(origin.Position).Magnitude <= 24) {
		const delta = victim.Position.sub(pos);
		const horizontal = new Vector3(delta.X, 0, delta.Z);
		const axis = horizontal.Magnitude > 0.1 ? horizontal.Unit : Vector3.zAxis;
		const gap = meleeGap(target.GetAttribute("EnemyKind"));
		// Allow for MoveTo's arrival tolerance, then brake against an oncoming target.
		goal = victim.Position.sub(axis.mul(gap - 0.8));
		if (horizontal.Magnitude <= 6 && math.abs(delta.Y) <= MELEE_HEIGHT) {
			if (horizontal.Magnitude >= gap - 0.25) goal = pos;
			else goal = victim.Position.sub(axis.mul(gap + 1.1));
			if (horizontal.Magnitude > 0.1) turnTowards(b.root, horizontal, dt);
			if (now >= b.ready && !player.GetAttribute("Capturing")) {
				b.ready = now + 1.15;
				npcSweep(b.model);
				b.anim.attack?.Play();
				const before = enemy.Health;
				damageEnemy(target, 8, player);
				npcHit(player, b.model, enemy, before);
				if (enemy.Health < before) knockEnemy(target, axis.mul(16));
			}
		}
	} else b.target = undefined;
	const gap = goal.sub(pos).mul(new Vector3(1, 0, 1)).Magnitude;
	if (gap > (b.target ? 0.8 : 1.4)) {
		const catchup = gap > 16 ? math.min(28, gap * 1.4) : math.min(14, gap);
		const speed = math.max(18, lord.WalkSpeed + catchup);
		b.hum.WalkSpeed = b.target ? math.min(speed, math.max(7, gap * 4)) : speed;
		b.hum.MoveTo(goal);
		if (!b.anim.run?.IsPlaying) b.anim.run?.Play();
	} else {
		b.hum.Move(Vector3.zero);
		if (b.anim.run?.IsPlaying) b.anim.run.Stop();
		if (!b.target) {
			const look = origin.CFrame.LookVector;
			const flat = new Vector3(look.X, 0, look.Z);
			if (flat.Magnitude > 0.1 && b.root.CFrame.LookVector.Dot(flat.Unit) < 0.995)
				turnTowards(b.root, flat, dt);
		}
	}
}

Players.PlayerRemoving.Connect(player => dismiss(player));
let last = os.clock();
game.GetService("RunService").Heartbeat.Connect(() => {
	const now = os.clock();
	const dt = now - last;
	if (dt < 0.05) return;
	last = now;
	for (const player of Players.GetPlayers()) step(player, now, dt);
});
