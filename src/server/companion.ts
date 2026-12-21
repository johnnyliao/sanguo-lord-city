import { healLord } from "./contribution";
import { scaleDisplay } from "shared/mutationVisual";
import { RAW_CHARACTERS } from "shared/combat/data";
import { factionColor } from "shared/factionColor";
import type { OwnedGeneral } from "shared/city";
import { getProfile, isHolding } from "./profile";
import { damageEnemy, playMoveAnims, visibleTo } from "./enemies";
import { generalModel } from "./generalModel";
import { attachEnemyWeapon } from "./enemyWeapon";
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

function dismiss(player: Player) {
	const b = party.get(player);
	if (!b) return;
	party.delete(player);
	b.model.Destroy();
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
	scaleDisplay(model, g.mutationId);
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

function step(player: Player, now: number) {
	const p = getProfile(player);
	const lord = player.Character?.FindFirstChildOfClass("Humanoid");
	const origin = lord?.RootPart;
	const b = party.get(player);
	if (!lord || !origin || lord.Health <= 0 || !p?.companionId || b && (b.id !== p.companionId ||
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
	if (pos.sub(origin.Position).Magnitude > 28) {
		b.model.PivotTo(origin.CFrame.add(Vector3.yAxis));
		b.root.AssemblyLinearVelocity = Vector3.zero;
		b.target = undefined;
		return;
	}
	if (target && enemy && enemy.Health > 0 && victim && now < b.until && visibleTo(target, player) &&
		victim.Position.sub(origin.Position).Magnitude <= 24) {
		const delta = victim.Position.sub(pos);
		if (delta.Magnitude <= 6) {
			goal = pos;
			const horizontal = new Vector3(delta.X, 0, delta.Z);
			if (horizontal.Magnitude > 0.1) b.root.CFrame = CFrame.lookAt(pos, pos.add(horizontal));
			if (now >= b.ready && !player.GetAttribute("Capturing")) {
				b.ready = now + 1.15;
				b.anim.attack?.Play();
				damageEnemy(target, 8, player);
			}
		} else goal = victim.Position;
	} else b.target = undefined;
	const gap = goal.sub(pos).mul(new Vector3(1, 0, 1)).Magnitude;
	if (gap > 1.4) {
		b.hum.WalkSpeed = math.max(18, lord.WalkSpeed + math.min(14, gap));
		b.hum.MoveTo(goal);
		if (!b.anim.run?.IsPlaying) b.anim.run?.Play();
	} else {
		b.hum.Move(Vector3.zero);
		if (b.anim.run?.IsPlaying) b.anim.run.Stop();
		if (!b.target) {
			const look = origin.CFrame.LookVector;
			const flat = new Vector3(look.X, 0, look.Z);
			if (flat.Magnitude > 0.1 && b.root.CFrame.LookVector.Dot(flat) < 0.99)
				b.root.CFrame = CFrame.lookAt(pos, pos.add(flat));
		}
	}
}

Players.PlayerRemoving.Connect(dismiss);
let last = 0;
game.GetService("RunService").Heartbeat.Connect(() => {
	const now = os.clock();
	if (now - last < 0.1) return;
	last = now;
	for (const player of Players.GetPlayers()) step(player, now);
});
