// Client: the feedback of a steal hit (原主與偷的人互打). The server fires StealHit(victimUserId, kind, knockVelocity) to every client.
// Everyone sees the victim's spark, punch sound, hit clip and a red flash. A lord hit by a thief also gets a dizzy marker over the head
// for the stun. The victim's own client takes the knock: a velocity set on the server is overwritten there (the character is owned by
// its player), so a LinearVelocity drives it for KNOCK_SECONDS. kind "owner" = a lord hit by a thief, "thief" = a thief hit by the lord.
import { OWNER_STUN_SECONDS } from "shared/city";
import { getCityRemotes } from "shared/cityNet";
import { SHARED_ANIMS } from "./animIds";
import { hitSpark } from "./fxUtil";
import * as sfx from "./sfx";

const Debris = game.GetService("Debris");
const Players = game.GetService("Players");
const RunService = game.GetService("RunService");
const TweenService = game.GetService("TweenService");

/** Seconds the victim's client drives the knock for. Speeds are set in src/server/stealService.ts (OWNER_KNOCK_SPEED, THIEF_KNOCK_SPEED). */
const KNOCK_SECONDS = 0.2;
const FLASH_SECONDS = 0.15;
const FLASH_COLOR = Color3.fromRGB(255, 40, 40);
const SPARK_COLOR = Color3.fromRGB(255, 220, 140);
const STAR_COLOR = Color3.fromRGB(255, 214, 64);
const DIZZY_W = 72;
const DIZZY_H = 36;
const DIZZY_OFFSET_Y = 2.6;
const DIZZY_RX = 22;
const DIZZY_RY = 9;
const DIZZY_SPEED = 4;
const DIZZY_STARS = 3;
const STAR_SIZE = 9;

interface Dizzy {
	gui: BillboardGui;
	stars: Frame[];
}

const remotes = getCityRemotes();
const player = Players.LocalPlayer;
/** Dizzy markers by victim userId: one at a time per player (a new hit restarts it). */
const dizzies = new Map<number | Instance, Dizzy>();

/** A red flash over the whole character, fading out. */
function flash(char: Model): void {
	// Hits can follow each other quickly: the newest flash and knock replace the ones still running.
	char.FindFirstChild("StealHitFlash")?.Destroy();
	const hl = new Instance("Highlight");
	hl.Name = "StealHitFlash";
	hl.FillColor = FLASH_COLOR;
	hl.FillTransparency = 0.3;
	hl.OutlineTransparency = 1;
	hl.Adornee = char;
	hl.Parent = char;
	TweenService.Create(hl, new TweenInfo(FLASH_SECONDS), { FillTransparency: 1 }).Play();
	Debris.AddItem(hl, FLASH_SECONDS + 0.05);
}

/** How long the hit reaction plays before it is stopped. */
const HIT_CLIP_SECONDS = 0.45;

/** The shared hit reaction clip on the victim's Animator. Every client plays it, so everyone sees it. */
function hitClip(char: Model): void {
	const id = SHARED_ANIMS.hit;
	if (id === undefined) return;
	const hum = char.FindFirstChildOfClass("Humanoid");
	if (hum === undefined) return;
	let animator = hum.FindFirstChildOfClass("Animator");
	if (animator === undefined) {
		animator = new Instance("Animator");
		animator.Parent = hum;
	}
	const anim = new Instance("Animation");
	anim.AnimationId = id;
	anim.Parent = animator;
	const track = animator.LoadAnimation(anim);
	track.Priority = Enum.AnimationPriority.Action;
	// The clip asset is saved as looping: play it once and stop it ourselves, or the victim keeps flinching.
	track.Looped = false;
	track.Play(0.05);
	task.delay(HIT_CLIP_SECONDS, () => {
		track.Stop(0.15);
		track.Destroy();
		anim.Destroy();
	});
}

export function clearDizzy(key: number | Instance): void {
	dizzies.get(key)?.gui.Destroy();
	dizzies.delete(key);
}

/** Three yellow stars circling above the head, for `seconds` or until clearDizzy. The key is a userId or a beaten general's model. */
export function showDizzy(userId: number | Instance, head: BasePart, seconds?: number, lift = DIZZY_OFFSET_Y): void {
	const old = dizzies.get(userId);
	if (old !== undefined) old.gui.Destroy();
	const gui = new Instance("BillboardGui");
	gui.Name = "StealDizzy";
	gui.Size = UDim2.fromOffset(DIZZY_W, DIZZY_H);
	gui.StudsOffset = new Vector3(0, lift, 0);
	gui.AlwaysOnTop = true;
	gui.Adornee = head;
	gui.Parent = head;
	const stars: Frame[] = [];
	for (let i = 0; i < DIZZY_STARS; i++) {
		const star = new Instance("Frame");
		star.Name = `Star${i + 1}`;
		star.Size = UDim2.fromOffset(STAR_SIZE, STAR_SIZE);
		star.AnchorPoint = new Vector2(0.5, 0.5);
		star.BackgroundColor3 = STAR_COLOR;
		star.BorderSizePixel = 0;
		const corner = new Instance("UICorner");
		corner.CornerRadius = new UDim(1, 0);
		corner.Parent = star;
		star.Parent = gui;
		stars.push(star);
	}
	const entry: Dizzy = { gui, stars };
	dizzies.set(userId, entry);
	if (seconds === undefined) return;
	task.delay(seconds, () => {
		if (dizzies.get(userId) !== entry) return;
		dizzies.delete(userId);
		gui.Destroy();
	});
}

RunService.RenderStepped.Connect(() => {
	const t = os.clock();
	for (const [userId, d] of dizzies) {
		if (d.gui.Parent === undefined) {
			dizzies.delete(userId);
			continue;
		}
		for (let i = 0; i < DIZZY_STARS; i++) {
			const a = t * DIZZY_SPEED + (i * 2 * math.pi) / DIZZY_STARS;
			d.stars[i].Position = UDim2.fromOffset(DIZZY_W / 2 + DIZZY_RX * math.cos(a), DIZZY_H / 2 + DIZZY_RY * math.sin(a));
		}
	}
});

/** The victim's own client moves its character: a LinearVelocity for KNOCK_SECONDS (flat, so the knock does not lift it). */
function knock(char: Model, velocity: Vector3): void {
	const root = char.FindFirstChild("HumanoidRootPart");
	if (root === undefined || !root.IsA("BasePart")) return;
	root.FindFirstChild("StealKnock")?.Destroy();
	const att = new Instance("Attachment");
	att.Name = "StealKnock";
	att.Parent = root;
	const lv = new Instance("LinearVelocity");
	lv.Attachment0 = att;
	lv.RelativeTo = Enum.ActuatorRelativeTo.World;
	lv.VelocityConstraintMode = Enum.VelocityConstraintMode.Vector;
	lv.VectorVelocity = velocity;
	lv.MaxForce = math.huge;
	lv.Parent = att;
	Debris.AddItem(lv, KNOCK_SECONDS);
	Debris.AddItem(att, KNOCK_SECONDS);
}

remotes.StealHit.OnClientEvent.Connect((victimUserId: unknown, kind: unknown, velocity: unknown) => {
	if (!typeIs(victimUserId, "number") || !typeIs(kind, "string") || !typeIs(velocity, "Vector3")) return;
	const victim = Players.GetPlayerByUserId(victimUserId);
	const char = victim?.Character;
	if (char === undefined) return;
	const root = char.FindFirstChild("HumanoidRootPart");
	if (root === undefined || !root.IsA("BasePart")) return;
	hitSpark(root.Position.add(new Vector3(0, 1, 0)), SPARK_COLOR, 1);
	const listener = player.Character?.FindFirstChild("HumanoidRootPart");
	if (victim === player || (listener?.IsA("BasePart") && listener.Position.sub(root.Position).Magnitude < 48)) sfx.play("punch");
	flash(char);
	// Only the victim's own client plays the clip: a player's animations replicate from their own client to everyone, so
	// playing it on every client too would stack a second, unstoppable copy on the other screens.
	if (victim === player) hitClip(char);
	const head = char.FindFirstChild("Head");
	if (kind === "owner" && head !== undefined && head.IsA("BasePart")) showDizzy(victimUserId, head, OWNER_STUN_SECONDS);
	if (victim === player) knock(char, velocity);
});
