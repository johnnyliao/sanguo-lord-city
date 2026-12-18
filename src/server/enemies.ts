// Field enemies. One type so far: 黃巾賊 (Yellow Turban bandit), an R15 dummy that runs at the nearest lord and hits on contact.
// Damage to players goes through the player's Humanoid. Damage to enemies goes through damageEnemy so the killer is remembered.
const Players = game.GetService("Players");
const Workspace = game.GetService("Workspace");
const ServerStorage = game.GetService("ServerStorage");
const CollectionService = game.GetService("CollectionService");
const RunService = game.GetService("RunService");
const TweenService = game.GetService("TweenService");

export const ENEMY_TAG = "FieldEnemy";
export const BANDIT_HP = 60;
export const BANDIT_SPEED = 12;
export const BANDIT_CONTACT_RANGE = 4;
export const BANDIT_CONTACT_COOLDOWN = 1.2;
export const BANDIT_CONTACT_DAMAGE = 8;
const RETARGET_EVERY = 0.3;
const FADE_TIME = 1.5;
const CLEANUP_AFTER = 2;
const KNOCK_STUN = 0.35;

/** Fired as (enemy: Model, killer: Player | undefined) when an enemy dies. Server side only (ServerStorage.EnemyDefeated). */
export const EnemyDefeated: BindableEvent = (() => {
	let ev = ServerStorage.FindFirstChild("EnemyDefeated") as BindableEvent | undefined;
	if (ev === undefined) {
		ev = new Instance("BindableEvent");
		ev.Name = "EnemyDefeated";
		ev.Parent = ServerStorage;
	}
	return ev;
})();

interface Enemy {
	id: number;
	model: Model;
	humanoid: Humanoid;
	root: BasePart;
	lastAttacker: Player | undefined;
	nextRetarget: number;
	nextContact: number;
	stunUntil: number;
	target: BasePart | undefined;
	dead: boolean;
	/** Camp centre: when set, the bandit only chases lords within BANDIT_LEASH of it and walks back otherwise. */
	home: Vector3 | undefined;
	/** Tutorial bandit: the UserId of the only player it chases and can be hit by. */
	owner: number | undefined;
}

/** Camp bandits chase a lord only while that lord is within this many studs of the camp centre. */
export const BANDIT_LEASH = 45;

const enemies = new Map<Model, Enemy>();
let nextId = 1;
let loop: RBXScriptConnection | undefined;

// The 黃巾兵 look of the old game: ServerStorage.Avatars.xiaobing_huangjin (a stored R15 mesh model, copied with the place) holding the
// generic soldier weapon ServerStorage.Weapons.zhaoyun (the old weaponNameFor gives every xiaobing_* the zhaoyun spear).
const IDLE_ID = "rbxassetid://507766388";
const RUN_ID = "rbxassetid://913376220";

function attachSpear(model: Model): void {
	const tpl = ServerStorage.FindFirstChild("Weapons")?.FindFirstChild("zhaoyun");
	if (tpl === undefined || !tpl.IsA("Model")) return;
	const weapon = tpl.Clone();
	weapon.Name = "Weapon";
	for (const d of weapon.GetDescendants()) {
		if (!d.IsA("Attachment") || (d.Name !== "RightGrip" && d.Name !== "LeftGrip")) continue;
		const part = d.Parent;
		const right = d.Name === "RightGrip";
		const hand = model.FindFirstChild(right ? "RightHand" : "LeftHand");
		const grip = hand?.FindFirstChild(right ? "RightGripAttachment" : "LeftGripAttachment");
		if (part === undefined || !part.IsA("BasePart") || hand === undefined || !hand.IsA("BasePart") || grip === undefined || !grip.IsA("Attachment")) continue;
		const weld = new Instance("Weld");
		weld.Name = "WeaponGrip";
		weld.Part0 = hand;
		weld.Part1 = part;
		weld.C0 = grip.CFrame;
		weld.C1 = d.CFrame;
		weld.Parent = part;
	}
	for (const d of weapon.GetDescendants()) {
		if (d.IsA("BasePart")) {
			d.Anchored = false;
			d.CanCollide = false;
			d.CanQuery = false;
			d.CanTouch = false;
			d.Massless = true;
		}
	}
	weapon.Parent = model;
}

/** Clones the stored 黃巾兵 model and makes it a walking NPC. */
function buildBanditModel(): Model {
	const tpl = ServerStorage.FindFirstChild("Avatars")?.FindFirstChild("xiaobing_huangjin");
	if (tpl === undefined || !tpl.IsA("Model")) error("ServerStorage.Avatars.xiaobing_huangjin is missing (the old 黃巾兵 model)");
	const model = tpl.Clone();
	for (const d of model.GetDescendants()) {
		if (d.IsA("BasePart")) {
			d.Anchored = false;
			d.CanCollide = d.Name === "HumanoidRootPart";
			d.CanQuery = true;
			d.CanTouch = true;
		}
	}
	attachSpear(model);
	return model;
}

function playMoveAnims(humanoid: Humanoid): { run: AnimationTrack | undefined; idle: AnimationTrack | undefined } {
	let animator = humanoid.FindFirstChildOfClass("Animator");
	if (animator === undefined) {
		animator = new Instance("Animator");
		animator.Parent = humanoid;
	}
	const load = (id: string): AnimationTrack | undefined => {
		const a = new Instance("Animation");
		a.AnimationId = id;
		const [ok, track] = pcall(() => (animator as Animator).LoadAnimation(a));
		if (!ok) return undefined;
		const t = track as AnimationTrack;
		t.Looped = true;
		return t;
	};
	const idle = load(IDLE_ID);
	const run = load(RUN_ID);
	idle?.Play();
	return { run, idle };
}

function nearestLord(from: Vector3, home?: Vector3): BasePart | undefined {
	let best: BasePart | undefined;
	let bestDist = math.huge;
	for (const p of Players.GetPlayers()) {
		const ch = p.Character;
		const hum = ch?.FindFirstChildOfClass("Humanoid");
		const root = ch?.FindFirstChild("HumanoidRootPart");
		if (hum === undefined || hum.Health <= 0 || root === undefined || !root.IsA("BasePart")) continue;
		if (home !== undefined && root.Position.sub(home).Magnitude > BANDIT_LEASH) continue;
		const d = root.Position.sub(from).Magnitude;
		if (d < bestDist) {
			bestDist = d;
			best = root;
		}
	}
	return best;
}

/** The live root of the tutorial owner (by UserId); undefined when that player is gone or dead. */
function ownerRoot(userId: number): BasePart | undefined {
	const p = Players.GetPlayerByUserId(userId);
	if (p === undefined) return undefined;
	const ch = p.Character;
	const hum = ch?.FindFirstChildOfClass("Humanoid");
	const root = ch?.FindFirstChild("HumanoidRootPart");
	if (hum === undefined || hum.Health <= 0 || root === undefined || !root.IsA("BasePart")) return undefined;
	return root;
}

/** Whether a player may see and hit this enemy: tutorial enemies (TutorialOwner set) belong to one player only. */
export function visibleTo(model: Model, player: Player): boolean {
	const owner = model.GetAttribute("TutorialOwner");
	return owner === undefined || owner === player.UserId;
}

function fadeAndRemove(model: Model): void {
	const info = new TweenInfo(FADE_TIME, Enum.EasingStyle.Linear);
	for (const d of model.GetDescendants()) {
		if (d.IsA("BasePart")) TweenService.Create(d, info, { Transparency: 1 }).Play();
	}
	task.delay(CLEANUP_AFTER, () => model.Destroy());
}

function onDied(e: Enemy): void {
	if (e.dead) return;
	e.dead = true;
	enemies.delete(e.model);
	CollectionService.RemoveTag(e.model, ENEMY_TAG);
	const killer = e.lastAttacker !== undefined && e.lastAttacker.Parent === Players ? e.lastAttacker : undefined;
	EnemyDefeated.Fire(e.model, killer);
	fadeAndRemove(e.model);
}

function step(): void {
	const now = os.clock();
	for (const [, e] of enemies) {
		if (e.dead || e.humanoid.Health <= 0) continue;
		if (now < e.stunUntil) continue;
		if (e.humanoid.PlatformStand) e.humanoid.PlatformStand = false;
		if (now >= e.nextRetarget) {
			e.nextRetarget = now + RETARGET_EVERY;
			e.target = e.owner !== undefined ? ownerRoot(e.owner) : nearestLord(e.root.Position, e.home);
			if (e.target !== undefined) e.humanoid.MoveTo(e.target.Position);
			else e.humanoid.MoveTo(e.home ?? e.root.Position);
		}
		const t = e.target;
		if (t === undefined || t.Parent === undefined) continue;
		const dist = t.Position.sub(e.root.Position).Magnitude;
		if (dist <= BANDIT_CONTACT_RANGE && now >= e.nextContact) {
			const hum = t.Parent.FindFirstChildOfClass("Humanoid");
			if (hum !== undefined && hum.Health > 0) {
				e.nextContact = now + BANDIT_CONTACT_COOLDOWN;
				hum.TakeDamage(BANDIT_CONTACT_DAMAGE);
			}
		}
	}
}

/** Builds an R15 yellow-brown bandit with a yellow headband at `position` (camp bandits pass `home`, see BANDIT_LEASH; tutorial bandits pass `owner`, their UserId) and returns its model. Yields once (rig build). */
export function spawnBandit(position: Vector3, home?: Vector3, owner?: number): Model {
	const model = buildBanditModel();
	model.Name = "黃巾賊";
	if (owner !== undefined) {
		model.SetAttribute("TutorialOwner", owner);
	}
	const humanoid = model.FindFirstChildOfClass("Humanoid") as Humanoid;
	const root = model.FindFirstChild("HumanoidRootPart") as BasePart;
	humanoid.DisplayName = "黃巾賊";
	humanoid.MaxHealth = BANDIT_HP;
	humanoid.Health = BANDIT_HP;
	humanoid.WalkSpeed = BANDIT_SPEED;
	const anims = playMoveAnims(humanoid);
	humanoid.Running.Connect((speed) => {
		if (speed > 1) {
			anims.idle?.Stop(0.15);
			if (anims.run?.IsPlaying === false) anims.run.Play(0.15);
		} else {
			anims.run?.Stop(0.15);
			if (anims.idle?.IsPlaying === false) anims.idle.Play(0.15);
		}
	});
	model.PivotTo(new CFrame(position));
	model.Parent = Workspace;
	root.SetNetworkOwner(undefined);
	CollectionService.AddTag(model, ENEMY_TAG);
	const e: Enemy = {
		id: nextId++,
		model,
		humanoid,
		root,
		lastAttacker: undefined,
		nextRetarget: 0,
		nextContact: 0,
		stunUntil: 0,
		target: undefined,
		dead: false,
		home,
		owner,
	};
	enemies.set(model, e);
	humanoid.Died.Connect(() => onDied(e));
	if (loop === undefined) loop = RunService.Heartbeat.Connect(step);
	return model;
}

export interface EnemyView {
	model: Model;
	pos: Vector3;
	id: number;
}

/** Living enemies with their server positions (the root part). */
export function livingEnemies(): EnemyView[] {
	const out: EnemyView[] = [];
	for (const [, e] of enemies) {
		if (e.dead || e.humanoid.Health <= 0) continue;
		out.push({ model: e.model, pos: e.root.Position, id: e.id });
	}
	return out;
}

/** Applies damage (through the Humanoid) and remembers the attacker so EnemyDefeated can name the killer. */
export function damageEnemy(model: Model, amount: number, attacker: Player): void {
	const e = enemies.get(model);
	if (e === undefined || e.dead) return;
	e.lastAttacker = attacker;
	e.humanoid.TakeDamage(amount);
}

/** Launches the enemy (server owns the NPC): it stops chasing for a moment and flies with `velocity` (studs/s). */
export function knockEnemy(model: Model, velocity: Vector3): void {
	const e = enemies.get(model);
	if (e === undefined || e.dead || e.humanoid.Health <= 0) return;
	e.stunUntil = os.clock() + KNOCK_STUN;
	e.humanoid.PlatformStand = true;
	e.root.AssemblyLinearVelocity = velocity;
}

/** Removes every living enemy at once (dev / test cleanup). */
export function clearEnemies(): void {
	for (const [model, e] of enemies) {
		e.dead = true;
		model.Destroy();
	}
	enemies.clear();
}
