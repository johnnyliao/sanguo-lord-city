import { getCityRemotes } from "shared/cityNet";
import { MELEE_HEIGHT } from "shared/fieldCombat";
import { PLAYER_GROUP } from "./collisionGroups";
import { attachEnemyWeapon } from "./enemyWeapon";

const remotes = getCityRemotes();
const world = game.GetService("Workspace");
const RunService = game.GetService("RunService");
const GUARD_TURN_RATE = 14;
const tweens = game.GetService("TweenService");
const clips = {
	xuchu: ["83986224991269", "76014857359773"],
	zhaoyun: ["100367276490268", "89918665306088"],
};
const REACH = 7;
const WARNING = 1.1;
/** NPC lord by city tier (弱、中、強): health, escape speed, rest after a swing and after a ground slam, slam radius. */
export const RAID_TIERS = [
	{ hp: 80, speed: 8, rest: 1.2, slamRest: 7, radius: 12 },
	{ hp: 180, speed: 9.5, rest: 0.95, slamRest: 5.5, radius: 13 },
	{ hp: 320, speed: 11, rest: 0.7, slamRest: 4, radius: 14 },
];

function action(animator: Animator, id: string) {
	const animation = new Instance("Animation");
	animation.AnimationId = "rbxassetid://" + id;
	animation.Parent = animator;
	const track = animator.LoadAnimation(animation);
	track.Priority = Enum.AnimationPriority.Action;
	track.Looped = false;
	return track;
}

// Parent the warning to the guard so recovery or retirement also cancels the effect.
function warnZone(guard: Model, center: Vector3, ray: RaycastParams, radius: number) {
	const floor = world.Raycast(center, Vector3.yAxis.mul(-10), ray);
	const y = floor?.Position.Y ?? center.Y - 3;
	const zone = new Instance("Part");
	zone.Name = "RaidWarning";
	zone.Shape = Enum.PartType.Cylinder;
	zone.Anchored = true;
	zone.CanCollide = zone.CanTouch = zone.CanQuery = false;
	zone.Material = Enum.Material.Neon;
	zone.Color = Color3.fromRGB(255, 42, 34);
	zone.Transparency = 0.68;
	zone.Size = new Vector3(0.12, radius * 2, radius * 2);
	zone.CFrame = new CFrame(center.X, y + 0.1, center.Z).mul(CFrame.Angles(0, 0, math.pi / 2));
	zone.Parent = guard;
	const pulse = zone.Clone();
	pulse.Size = new Vector3(0.16, 1, 1);
	pulse.Color = Color3.fromRGB(255, 133, 27);
	pulse.Parent = zone;
	tweens.Create(pulse, new TweenInfo(WARNING, Enum.EasingStyle.Linear), {
		Size: new Vector3(0.16, radius * 2, radius * 2),
	}).Play();
	return zone;
}

export type Stun = (uid: string, player: Player, root: BasePart, origin: Vector3, look: Vector3) => void;

export function raidCombat(player: Player, uid: string, tier: number, guard: Model, id: keyof typeof clips, stun: Stun) {
	const stats = RAID_TIERS[tier - 1];
	const root = guard.PrimaryPart!;
	const hum = guard.FindFirstChildOfClass("Humanoid")!;
	const animator = hum.FindFirstChildOfClass("Animator")!;
	attachEnemyWeapon(guard, id);
	const basic = action(animator, clips[id][0]);
	const skill = action(animator, clips[id][1]);
	const ray = new RaycastParams();
	ray.CollisionGroup = PLAYER_GROUP;
	ray.RespectCanCollide = true;
	ray.FilterType = Enum.RaycastFilterType.Include;
	ray.FilterDescendantsInstances = [world.FindFirstChild("World")!, world.Terrain];
	let ready = 0;
	let skillReady = 0;
	let first = true;
	let cast: { special: boolean; target: BasePart; center: Vector3; facing: Vector3; impact: number; zone?: Part } | undefined;
	let turnConn: RBXScriptConnection | undefined;
	const stopTurn = () => {
		turnConn?.Disconnect();
		turnConn = undefined;
	};
	guard.Destroying.Once(stopTurn);

	function targetAt(center: Vector3, radius: number) {
		const char = player.Character;
		const target = char?.PrimaryPart;
		if (!char || !target || (char.FindFirstChildOfClass("Humanoid")?.Health ?? 0) <= 0
			|| player.GetAttribute("Capturing") || char.FindFirstChildOfClass("ForceField")) return;
		const gap = target.Position.sub(center);
		if (math.abs(gap.Y) > MELEE_HEIGHT || new Vector3(gap.X, 0, gap.Z).Magnitude > radius) return;
		if (world.Raycast(center, gap, ray)) return;
		return target;
	}

	// True only while winding up. The caller resumes the escape route immediately after impact.
	return (allowSkill: boolean): boolean => {
		const now = os.clock();
		if (cast) {
			if (now < cast.impact) return true;
			const swing = cast;
			cast = undefined;
			stopTurn();
			hum.AutoRotate = true;
			// Blend back to the walk before the next escape waypoint.
			(swing.special ? skill : basic).Stop(0.22);
			if (swing.zone) {
				swing.zone.Color = Color3.fromRGB(255, 208, 55);
				tweens.Create(swing.zone, new TweenInfo(0.22), { Transparency: 1 }).Play();
				game.GetService("Debris").AddItem(swing.zone, 0.23);
			}
			const target = targetAt(swing.center, swing.special ? stats.radius : REACH + 1);
			if (target !== swing.target) return false;
			const diff = target.Position.sub(swing.center);
			const flat = new Vector3(diff.X, 0, diff.Z);
			const dir = flat.Magnitude > 0.05 ? flat.Unit : swing.facing;
			if (swing.special) stun(uid, player, target, swing.center, swing.facing);
			else if (dir.Dot(swing.facing) > 0.3) remotes.StealHit.FireAllClients(player.UserId, "guard", dir.mul(16 + 3 * tier));
			return false;
		}
		if (now < ready) return false;
		const center = root.Position;
		const close = targetAt(center, REACH);
		const special = allowSkill && now >= skillReady && (!first || !close);
		const target = close ?? (special ? targetAt(center, stats.radius) : undefined);
		if (!target) return false;
		first = false;
		const delta = target.Position.sub(center);
		const flat = new Vector3(delta.X, 0, delta.Z);
		const facing = flat.Magnitude > 0.05 ? flat.Unit : root.CFrame.LookVector;
		hum.MoveTo(center);
		hum.AutoRotate = false;
		stopTurn();
		const goalUnit = facing.Unit;
		turnConn = RunService.Heartbeat.Connect((dt) => {
			if (!guard.Parent || !root.Parent || cast === undefined) {
				stopTurn();
				return;
			}
			const look = new Vector3(root.CFrame.LookVector.X, 0, root.CFrame.LookVector.Z);
			if (look.Magnitude < 0.01) {
				root.CFrame = CFrame.lookAt(root.Position, root.Position.add(goalUnit));
				stopTurn();
				return;
			}
			const cur = look.Unit;
			const angle = math.atan2(cur.Z * goalUnit.X - cur.X * goalUnit.Z, cur.Dot(goalUnit));
			if (math.abs(angle) < 0.01) {
				root.CFrame = CFrame.lookAt(root.Position, root.Position.add(goalUnit));
				stopTurn();
				return;
			}
			const stepAngle = math.clamp(angle, -GUARD_TURN_RATE * dt, GUARD_TURN_RATE * dt);
			const nextDir = CFrame.Angles(0, stepAngle, 0).VectorToWorldSpace(cur);
			root.CFrame = CFrame.lookAt(root.Position, root.Position.add(nextDir));
		});
		const delay = special ? WARNING : 0.4;
		cast = { special, target, center, facing, impact: now + delay, zone: special ? warnZone(guard, center, ray, stats.radius) : undefined };
		ready = now + delay + (special ? stats.rest + 0.5 : stats.rest);
		if (special) {
			skillReady = now + delay + stats.slamRest;
			remotes.StealAlert.FireClient(player, "bad", "太守要震地了！快跑出紅圈！", "-");
			skill.Play(0.08, 1, skill.Length > 0 ? skill.Length * 0.72 / WARNING : 1.2);
		} else basic.Play(0.05);
		return true;
	};
}
