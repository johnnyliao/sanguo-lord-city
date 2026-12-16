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
}

const enemies = new Map<Model, Enemy>();
let nextId = 1;
let loop: RBXScriptConnection | undefined;

function bodyColors(d: HumanoidDescription): void {
	const skin = Color3.fromRGB(214, 170, 120);
	const cloth = Color3.fromRGB(226, 184, 40);
	const trousers = Color3.fromRGB(110, 74, 40);
	d.HeadColor = skin;
	d.TorsoColor = cloth;
	d.LeftArmColor = cloth;
	d.RightArmColor = cloth;
	d.LeftLegColor = trousers;
	d.RightLegColor = trousers;
}

function addHeadband(model: Model, head: BasePart): void {
	const band = new Instance("Part");
	band.Name = "YellowTurban";
	band.Size = new Vector3(head.Size.X + 0.12, 0.38, head.Size.Z + 0.12);
	band.Color = Color3.fromRGB(255, 214, 20);
	band.Material = Enum.Material.Fabric;
	band.CanCollide = false;
	band.CanQuery = false;
	band.CanTouch = false;
	band.Massless = true;
	band.CFrame = head.CFrame.mul(new CFrame(0, head.Size.Y * 0.28, 0));
	band.Parent = model;
	const weld = new Instance("WeldConstraint");
	weld.Part0 = head;
	weld.Part1 = band;
	weld.Parent = band;
}

function nearestLord(from: Vector3): BasePart | undefined {
	let best: BasePart | undefined;
	let bestDist = math.huge;
	for (const p of Players.GetPlayers()) {
		const ch = p.Character;
		const hum = ch?.FindFirstChildOfClass("Humanoid");
		const root = ch?.FindFirstChild("HumanoidRootPart");
		if (hum === undefined || hum.Health <= 0 || root === undefined || !root.IsA("BasePart")) continue;
		const d = root.Position.sub(from).Magnitude;
		if (d < bestDist) {
			bestDist = d;
			best = root;
		}
	}
	return best;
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
			e.target = nearestLord(e.root.Position);
			if (e.target !== undefined) e.humanoid.MoveTo(e.target.Position);
			else e.humanoid.MoveTo(e.root.Position);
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

/** Builds an R15 yellow-brown bandit with a yellow headband at `position` and returns its model. Yields once (rig build). */
export function spawnBandit(position: Vector3): Model {
	const desc = new Instance("HumanoidDescription");
	bodyColors(desc);
	const model = Players.CreateHumanoidModelFromDescription(desc, Enum.HumanoidRigType.R15);
	model.Name = "黃巾賊";
	const humanoid = model.FindFirstChildOfClass("Humanoid") as Humanoid;
	const root = model.FindFirstChild("HumanoidRootPart") as BasePart;
	humanoid.DisplayName = "黃巾賊";
	humanoid.MaxHealth = BANDIT_HP;
	humanoid.Health = BANDIT_HP;
	humanoid.WalkSpeed = BANDIT_SPEED;
	const head = model.FindFirstChild("Head");
	if (head !== undefined && head.IsA("BasePart")) addHeadband(model, head);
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
