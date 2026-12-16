// 3D R15 avatar models for match players. Templates are cloned from ReplicatedStorage.Avatars (copied there by server/avatars.server.ts).
import { TICK_RATE, type LordWeapon } from "shared/net";
import { CHAR_ANIMS, SHARED_ANIMS, animsFor, isLordId, isSoldierId } from "./animIds";
import { attachWeapons } from "./weapons";

const ReplicatedStorage = game.GetService("ReplicatedStorage");
const ContentProvider = game.GetService("ContentProvider");

/** Fallback idle/run clips for characters without their own CHAR_ANIMS entry. */
export const DEFAULT_IDLE_ID = "rbxassetid://507766388";
export const DEFAULT_RUN_ID = "rbxassetid://913376220";
/** Smoothed horizontal foot speed (studs/s) above which an avatar switches to run. */
const MOVE_ON_SPEED = 4;
/** Smoothed speed (studs/s) below which an avatar switches back to idle. */
const MOVE_OFF_SPEED = 1.5;
/** Time constant (s) of the foot-speed low-pass filter. */
const SPEED_TAU = 0.05;
/** Minimum time (s) the run state must hold before it can flip back to idle. */
const STATE_HOLD = 0.25;
/** Minimum time (s) the idle state must hold before it can flip to run (short so starts feel instant). */
const START_HOLD = 0.04;
/** Foot speed (studs/s) at which the run animation plays at normal speed. */
const RUN_REF_SPEED = 7;
const FADE_TIME = 0.15;
/** Cross-fade (s) when an idle avatar starts running: short so the feet don't slide before the run clip takes over. */
const RUN_START_FADE = 0.05;
/**
 * Run clips with a built-in start-up and wind-down (legs nearly still for ~0.5-1.5 s at each end): loop only the
 * full-stride middle [start, end] (seconds), else the avatar freezes and slides each time the clip wraps.
 * Loop points were picked where leg/arm poses (and their motion) match, measured from the KeyframeSequences.
 */
const RUN_LOOP: Record<string, [number, number]> = {
	"rbxassetid://95464768606214": [0.567, 4.1], // caocao
	"rbxassetid://103448790801455": [0.9, 3.567], // guanyu
	"rbxassetid://134081281871778": [1.4, 4.067], // sunce
	"rbxassetid://85893275626604": [1.067, 3.833], // sunquan
	"rbxassetid://72455011180662": [0.8, 4.633], // xiaoqiao
	"rbxassetid://71478303740848": [1.5, 3.967], // zhangfei
	"rbxassetid://104333416659621": [1.633, 4.7], // zhangliao
	"rbxassetid://101320311313061": [0.967, 3.833], // zhouyu + zhugeliang
};
const LYING_LIFT = 0.6;
const SHAKE_AMP = 0.25;
/** Seconds in hitstun after which the avatar switches from the hit flinch to the stun loop. */
const STUN_AFTER = 0.45;
const SIT_ANIM = "rbxassetid://2506281703";
/** Attack clip recovery (s) after the strike: the clip is eased down so the whole punch reads ~0.36 s (tackle ~0.42 s). */
export const PUNCH_RECOVER = 0.28;
export const TACKLE_RECOVER = 0.32;
/** Attack clip playback eases down once it passes this fraction of its length. */
const ATTACK_SLOW_AT = 0.45;
/** Hit stop (s): an attacker's swing freezes this long when a punch / tackle lands. */
export const HITSTOP_SECONDS = 0.045;

/** Local to one preview. Advances only the ordinary lord attack and its effects. */
export interface PreviewAttackClock {
	time: number;
	speed: number;
}

export interface AvatarView {
	previewAttackClock?: PreviewAttackClock;
	model: Model;
	root: BasePart;
	footOffset: number;
	animator: Animator | undefined;
	idle: AnimationTrack | undefined;
	run: AnimationTrack | undefined;
	/** Idle animation asset id used by this avatar (per-character or default). */
	idleId: string;
	/** Run animation asset id used by this avatar (per-character or default). */
	runId: string;
	/** Clock time (os.clock) the current idle track was loaded or last started. */
	idleLoadedAt: number;
	/** Clock time (os.clock) the current run track was loaded or last started. */
	runLoadedAt: number;
	/** Clock time (os.clock) of the last track reload on this avatar (rate limit). */
	lastReloadAt: number;
	lastFoot: Vector3 | undefined;
	lastClock: number;
	/** Smoothed horizontal foot speed (studs/s). */
	speed: number;
	moving: boolean;
	/** Clock time at which `moving` last changed. */
	stateSince: number;
	/** Whether the run track is currently requested to play (drives Play/Stop transitions). */
	runState: boolean;
	/** Last horizontal facing (unit vector). Kept when a zero facing arrives. */
	facing: Vector3;
	charId: string;
	/** A lord's weapon (sword / spear / fan); undefined for every other avatar. */
	lordWeapon: LordWeapon | undefined;
	/** Set for the inferno outfit lord: the punch / tackle clip is not played (the dragon blade's attack animation replaces it). */
	noAttackClip: boolean;
	/** Action clips (attack / special / hit / knockdown / ...) loaded once per asset id. */
	tracks: Map<string, AnimationTrack>;
	/** Current action key ("" = none): attack | lordPunch | hit | stun | down | dive | getup | charge | special. */
	curKey: string;
	curTrack: AnimationTrack | undefined;
	curSince: number;
	curSecs: number;
	curHold: number;
	curSpeedSet: boolean;
	curHeld: boolean;
	/** Attack clip: seconds of recovery after the strike (0 = not an attack clip). */
	curRecover: number;
	/** Attack clip: playback speed last applied to curTrack. */
	curAppliedSpeed: number;
	/** Attack clip: os.clock() time until which it stays frozen (hit stop). */
	hitStopUntil: number;
	/** Bumped by the renderer on every attack event so the attack clip restarts. */
	attackSeq: number;
	/** False for outfit spear lords: their attack clip keeps its original pace. */
	attackSoft: boolean;
	seenAttack: number;
	specialPending: boolean;
	sit: AnimationTrack | undefined;
	sitOn: boolean;
	/** True when the shared knockdown clip exists, so the root is not rotated to fake lying down. */
	hasClips: boolean;
}

let avatarFolder: Instance | undefined;
let avatarFolderLooked = false;

/** Returns the cached ReplicatedStorage.Avatars folder; waits once (10 s), then gives up for good. */
function getAvatarFolder(): Instance | undefined {
	if (!avatarFolderLooked) {
		avatarFolderLooked = true;
		avatarFolder = ReplicatedStorage.WaitForChild("Avatars", 10);
	}
	return avatarFolder;
}

function makeAnimation(id: string): Animation {
	const anim = new Instance("Animation");
	anim.AnimationId = id;
	return anim;
}

/** One cached Animation instance per asset id, shared by all avatars. */
const animCache = new Map<string, Animation>();

function getAnim(id: string): Animation {
	const cached = animCache.get(id);
	if (cached !== undefined) return cached;
	const anim = makeAnimation(id);
	animCache.set(id, anim);
	return anim;
}

let preloadStarted = false;

/** Preloads the default and every per-character animation once per session. Runs in a spawned thread so callers never yield. */
function preloadAnimations(): void {
	if (preloadStarted) return;
	preloadStarted = true;
	task.spawn(() => {
		const ids: string[] = [DEFAULT_IDLE_ID, DEFAULT_RUN_ID];
		for (const [, anims] of pairs(CHAR_ANIMS)) {
			if (anims !== undefined) {
				if (anims.idle !== undefined) ids.push(anims.idle);
				if (anims.run !== undefined) ids.push(anims.run);
				if (anims.attack !== undefined) ids.push(anims.attack);
				if (anims.special !== undefined) ids.push(anims.special);
			}
		}
		for (const id of [SHARED_ANIMS.hit, SHARED_ANIMS.knockdown, SHARED_ANIMS.getup, SHARED_ANIMS.stun, SIT_ANIM]) {
			if (id !== undefined) ids.push(id);
		}
		const assets: Instance[] = [];
		for (const id of ids) {
			assets.push(getAnim(id));
		}
		pcall(() => {
			ContentProvider.PreloadAsync(assets);
		});
	});
}

/** Seconds a lord_ template may take to replicate before the generic fallback is used. */
const LORD_TEMPLATE_WAIT = 5;
/** Generic template cloned for lord_ and xiaobing_ charIds whose own model is missing (the caller tints it by team). */
const GENERIC_TEMPLATE = "zhaoyun";
/** Lord body height as a fraction of the normal character height (accessories come on top). */
const LORD_HEIGHT_FACTOR = 1.0;

/** Lord width limit: bbox width may be at most this fraction of its height (wider models are scaled down uniformly). */
const LORD_MAX_WIDTH_RATIO = 0.7;
/** charIds that already had their one-time wait for a missing lord template. */
const waitedIds = new Set<string>();
/** charIds already logged as using a fallback template. */
const loggedIds = new Set<string>();

/**
 * Returns the template for a charId. A lord_ id waits up to LORD_TEMPLATE_WAIT seconds once for its model to replicate.
 * lord_ / xiaobing_ ids without a model fall back to the GENERIC_TEMPLATE model (returned as-is; makeAvatar tints it).
 * Other ids without a model return undefined (the caller draws its placeholder).
 */
export function getAvatarTemplate(charId: string): Model | undefined {
	const folder = getAvatarFolder();
	if (folder === undefined) return undefined;
	let found = folder.FindFirstChild(charId);
	if (found === undefined && isLordId(charId) && !waitedIds.has(charId)) {
		waitedIds.add(charId);
		found = folder.WaitForChild(charId, LORD_TEMPLATE_WAIT);
	}
	if (found !== undefined && found.IsA("Model")) return found;
	if (!isLordId(charId) && !isSoldierId(charId)) return undefined;
	if (!loggedIds.has(charId)) {
		loggedIds.add(charId);
		print(`[avatars] no model for ${charId}, using ${GENERIC_TEMPLATE} fallback`);
	}
	const generic = folder.FindFirstChild(GENERIC_TEMPLATE);
	if (generic !== undefined && generic.IsA("Model")) return generic;
	return undefined;
}

/**
 * Axis-aligned size of the body parts only (Accessory handles excluded). A freshly built avatar's accessories are not
 * welded yet and can float several studs away from the body (e.g. hair 5 studs behind), which inflates GetBoundingBox.
 */
function bodyExtents(model: Model): Vector3 {
	let minV: Vector3 | undefined;
	let maxV: Vector3 | undefined;
	for (const d of model.GetDescendants()) {
		if (!d.IsA("BasePart") || d.FindFirstAncestorOfClass("Accessory") !== undefined) continue;
		const half = d.Size.div(2);
		const lo = d.Position.sub(half);
		const hi = d.Position.add(half);
		minV = minV === undefined ? lo : minV.Min(lo);
		maxV = maxV === undefined ? hi : maxV.Max(hi);
	}
	if (minV === undefined || maxV === undefined) return model.GetBoundingBox()[1];
	return maxV.sub(minV);
}

/** Scales a lord model down uniformly when its bbox is wider than LORD_MAX_WIDTH_RATIO x its height (height measured incl. accessories). */
function clampLordWidth(model: Model): void {
	const size = bodyExtents(model);
	const width = math.max(size.X, size.Z);
	const maxWidth = LORD_MAX_WIDTH_RATIO * size.Y;
	if (width > maxWidth && width > 0) {
		model.ScaleTo(model.GetScale() * (maxWidth / width));
	}
}

function loadTrack(animator: Animator, anim: Animation): AnimationTrack | undefined {
	const [ok, track] = pcall(() => {
		return animator.LoadAnimation(anim);
	});
	if (ok && track !== undefined) return track;
	return undefined;
}

/** A track still at Length 0 this long after it was loaded/started is treated as broken and reloaded. */
const STALE_TRACK_TIME = 0.5;
/** Minimum gap (s) between track reloads on one avatar. */
const RELOAD_MIN_GAP = 1.0;

/** Returns a usable run track, reloading it first if it is missing or stuck at Length 0. */
function ensureRun(v: AvatarView): AnimationTrack | undefined {
	const animator = v.animator;
	const old = v.run;
	if (animator === undefined) return old;
	const now = os.clock();
	const stale = old !== undefined && old.Length === 0 && now - v.runLoadedAt > STALE_TRACK_TIME;
	if ((old === undefined || stale) && now - v.lastReloadAt >= RELOAD_MIN_GAP) {
		if (old !== undefined) {
			old.Stop(0);
			old.Destroy();
		}
		const track = loadTrack(animator, getAnim(v.runId));
		if (track !== undefined) {
			track.Looped = true;
			track.Priority = Enum.AnimationPriority.Movement;
		}
		v.run = track;
		v.runLoadedAt = now;
		v.lastReloadAt = now;
	}
	return v.run;
}

/** Returns a usable idle track, reloading it first if it is missing or stuck at Length 0. */
function ensureIdle(v: AvatarView): AnimationTrack | undefined {
	const animator = v.animator;
	const old = v.idle;
	if (animator === undefined) return old;
	const now = os.clock();
	const stale = old !== undefined && old.Length === 0 && now - v.idleLoadedAt > STALE_TRACK_TIME;
	if ((old === undefined || stale) && now - v.lastReloadAt >= RELOAD_MIN_GAP) {
		if (old !== undefined) {
			old.Stop(0);
			old.Destroy();
		}
		const track = loadTrack(animator, getAnim(v.idleId));
		if (track !== undefined) {
			track.Looped = true;
			track.Priority = Enum.AnimationPriority.Idle;
		}
		v.idle = track;
		v.idleLoadedAt = now;
		v.lastReloadAt = now;
	}
	return v.idle;
}

/**
 * Builds the avatar view. `tint` (team colour) is applied only when `template` is a generic fallback (its name differs from charId).
 */
export function makeAvatar(template: Model, parent: Instance, height: number, charId: string, tint?: Color3, lordWeapon?: LordWeapon): AvatarView {
	preloadAnimations();
	const charAnims = animsFor(charId, lordWeapon);
	const idleId = charAnims?.idle ?? DEFAULT_IDLE_ID;
	const runId = charAnims?.run ?? DEFAULT_RUN_ID;
	const fallbackModel = template.Name !== charId;

	const model = template.Clone();
	// Measure the template's own rest height first: AI-generated templates have different native scales.
	// Lords (real player avatars) are measured without accessories: unwelded hats/hair would skew the size.
	const h0 = isLordId(charId) ? bodyExtents(model).Y : model.GetBoundingBox()[1].Y;
	if (h0 > 0) {
		// Lords are drawn at full height: their hair / hats (not measured) add height above the body.
		const target = isLordId(charId) ? height * LORD_HEIGHT_FACTOR : height;
		model.ScaleTo(model.GetScale() * (target / h0));
	}
	if (isLordId(charId)) clampLordWidth(model);

	const root = model.FindFirstChild("HumanoidRootPart") as BasePart;
	for (const d of model.GetDescendants()) {
		if (d.IsA("BasePart")) {
			if (tint !== undefined && fallbackModel) d.Color = tint;
			d.Anchored = d === root;
			d.CanCollide = false;
			d.CanQuery = false;
			d.CanTouch = false;
			d.CastShadow = true;
		} else if (d.IsA("Humanoid")) {
			d.DisplayDistanceType = Enum.HumanoidDisplayDistanceType.None;
			pcall(() => {
				d.EvaluateStateMachine = false;
			});
		}
	}

	const humanoid = model.FindFirstChildOfClass("Humanoid");
	let animator: Animator | undefined;
	if (humanoid !== undefined) {
		animator = humanoid.FindFirstChildOfClass("Animator");
		if (animator === undefined) {
			animator = new Instance("Animator");
			animator.Parent = humanoid;
		}
	}

	model.Parent = parent;

	const [boxCF, boxSize] = model.GetBoundingBox();
	const footOffset = root.Position.Y - (boxCF.Y - boxSize.Y / 2);
	// Weapons go on after the body measurements so the sword/spear does not change the foot offset.
	const templateScale = template.GetScale();
	attachWeapons(model, charId, templateScale > 0 ? model.GetScale() / templateScale : 1, lordWeapon);

	const view: AvatarView = {
		model,
		root,
		footOffset,
		animator,
		idle: undefined,
		run: undefined,
		idleId,
		runId,
		idleLoadedAt: 0,
		runLoadedAt: 0,
		lastReloadAt: -10,
		lastFoot: undefined,
		lastClock: 0,
		speed: 0,
		moving: false,
		stateSince: 0,
		runState: false,
		facing: new Vector3(1, 0, 0),
		charId,
		tracks: new Map<string, AnimationTrack>(),
		curKey: "",
		curTrack: undefined,
		curSince: 0,
		curSecs: 0,
		curHold: 0,
		curSpeedSet: false,
		curHeld: false,
		curRecover: 0,
		curAppliedSpeed: 1,
		hitStopUntil: 0,
		attackSeq: 0,
		attackSoft: true,
		seenAttack: 0,
		specialPending: false,
		sit: undefined,
		sitOn: false,
		hasClips: animator !== undefined && SHARED_ANIMS.knockdown !== undefined,
		lordWeapon,
		noAttackClip: false,
	};

	if (animator !== undefined) {
		const idle = loadTrack(animator, getAnim(idleId));
		if (idle !== undefined) {
			idle.Looped = true;
			idle.Priority = Enum.AnimationPriority.Idle;
			idle.Play(FADE_TIME);
			view.idleLoadedAt = os.clock();
		}
		view.idle = idle;
	}
	return view;
}

/** Loads (once) the action clip with this asset id. */
function actTrack(v: AvatarView, id: string | undefined, looped: boolean): AnimationTrack | undefined {
	if (id === undefined || v.animator === undefined) return undefined;
	const cached = v.tracks.get(id);
	if (cached !== undefined) return cached;
	const t = loadTrack(v.animator, getAnim(id));
	if (t === undefined) return undefined;
	t.Looped = looped;
	t.Priority = Enum.AnimationPriority.Action;
	v.tracks.set(id, t);
	return t;
}

function stopCur(v: AvatarView): void {
	const t = v.curTrack;
	if (t !== undefined && t.IsPlaying) t.Stop(0.12);
	v.curTrack = undefined;
	v.curKey = "";
}

/** Starts an action clip. secs > 0 stretches / squeezes it to that many seconds; hold > 0 freezes it at that fraction of its length. */
function startCur(v: AvatarView, key: string, id: string | undefined, looped: boolean, secs: number, hold: number, now: number): void {
	stopCur(v);
	const t = actTrack(v, id, looped);
	v.curKey = key;
	v.curSince = now;
	v.curSecs = secs;
	v.curHold = hold;
	v.curSpeedSet = false;
	v.curHeld = false;
	v.curRecover = 0;
	v.curAppliedSpeed = 1;
	v.curTrack = t;
	if (t === undefined) return;
	t.Looped = looped;
	if (t.IsPlaying) t.Stop(0);
	t.Play(0.06);
	t.AdjustSpeed(1);
}

/** Attack clip speed now: the strike runs at the normal attack pace, the recovery after ATTACK_SLOW_AT is eased down to curRecover. */
function attackSpeed(v: AvatarView, t: AnimationTrack): number {
	if (t.TimePosition < t.Length * ATTACK_SLOW_AT) return math.max(0.5, math.min(8, t.Length / v.curSecs));
	return math.max(0.2, (t.Length * (1 - ATTACK_SLOW_AT)) / v.curRecover);
}

/** Drive the existing lord clips from the same 60 Hz timeline as their strikes. */
export const LORD_PUNCH_TICKS: Record<LordWeapon, number> = { sword: 21, spear: 22, fan: 19 };

function lordPunchPhase(kind: LordWeapon, frame: number): number {
	const ease = (from: number, to: number) => {
		const x = math.clamp((frame - from) / (to - from), 0, 1);
		return x * x * (3 - 2 * x);
	};
	if (kind === "sword") {
		// Cross the contact frame in both directions at ticks 4 and 12. Ease into the reversal.
		if (frame < 8) return 0.9 * ease(0, 8);
		if (frame < 12) return 0.9 - 0.45 * ease(8, 12);
		return 0.45 * (1 - ease(12, LORD_PUNCH_TICKS.sword));
	}
	if (kind === "spear") {
		// Draw, extend, briefly stay at full reach, then pull the hand back.
		return 0.12 * ease(0, 3) + 0.33 * ease(3, 5) + 0.07 * ease(5, 10) + 0.47 * ease(10, LORD_PUNCH_TICKS.spear);
	}
	// Release the gust on tick 4. The fan follows through before settling.
	return 0.45 * ease(0, 4) + 0.32 * ease(4, 9) + 0.22 * ease(9, LORD_PUNCH_TICKS.fan);
}

/** bodyDriven: the lord's body pose layer (lordBodyPose) animates this strike, so the attack clip is not played at all. */
export function playLordPunch(v: AvatarView, kind: LordWeapon, bodyDriven = false): void {
	v.seenAttack = v.attackSeq;
	v.hitStopUntil = 0;
	startCur(v, "lordPunch", bodyDriven ? undefined : animsFor(v.charId, kind)?.attack, false, LORD_PUNCH_TICKS[kind] / TICK_RATE, 0, v.previewAttackClock?.time ?? os.clock());
	v.curTrack?.AdjustSpeed(0);
}

const LORD_HIT_STOP = 1.5 / TICK_RATE;

/** The weapon and hand share one clock. A real impact briefly holds it, then rejoins the original timeline. */
export function lordPunchAge(v: AvatarView, now: number): number {
	if (v.previewAttackClock !== undefined) return math.max(0, v.previewAttackClock.time - v.curSince);
	const age = math.max(0, now - v.curSince);
	const after = now - v.hitStopUntil;
	if (after >= 2.5 / TICK_RATE) return age;
	if (after < 0) return math.max(0, age - after - LORD_HIT_STOP);
	const u = after * TICK_RATE / 2.5;
	return math.max(0, age - LORD_HIT_STOP * (1 - u * u * (3 - 2 * u)));
}

function tickCur(v: AvatarView): void {
	const t = v.curTrack;
	if (t === undefined || t.Length <= 0) return;
	if (v.curKey === "attack" && v.curRecover > 0) {
		const spd = os.clock() < v.hitStopUntil ? 0 : attackSpeed(v, t);
		if (spd !== v.curAppliedSpeed) {
			v.curAppliedSpeed = spd;
			t.AdjustSpeed(spd);
		}
		return;
	}
	if (!v.curSpeedSet) {
		v.curSpeedSet = true;
		if (v.curSecs > 0) t.AdjustSpeed(math.max(0.5, math.min(8, t.Length / v.curSecs)));
	}
	if (v.curHold > 0 && !v.curHeld && t.TimePosition >= t.Length * v.curHold) {
		v.curHeld = true;
		t.AdjustSpeed(0);
	}
}

/** Longest time (s) a finished-action clip is allowed to linger after the sim action has ended. */
function lingerFor(key: string): number {
	if (key === "special") return 2.5;
	if (key === "attack" || key === "hit" || key === "getup") return 0.5;
	return 0;
}

export function isReacting(act: string): boolean {
	return act === "down" || act === "hitstun" || act === "recover" || act === "fear";
}

/** Maps the snapshot action to an action clip (priority over idle / run) and starts / stops it on changes. */
function updateAction(v: AvatarView, act: string, now: number): void {
	if (v.curKey === "lordPunch" && v.attackSeq === v.seenAttack && !v.specialPending && (act === "punch" || act === "normal")) {
		const age = lordPunchAge(v, now);
		if (age < v.curSecs) {
			const track = v.curTrack;
			if (track !== undefined && track.Length > 0) track.TimePosition = track.Length * lordPunchPhase(v.lordWeapon ?? "sword", age * TICK_RATE);
		} else stopCur(v);
		return;
	}
	const ca = animsFor(v.charId, v.lordWeapon);
	let want = "";
	if (act === "down") want = "down";
	else if (act === "hitstun") want = v.curKey === "stun" || (v.curKey === "hit" && now - v.curSince > STUN_AFTER) ? "stun" : "hit";
	else if (act === "recover") want = "getup";
	else if (act === "fear") want = "stun";
	else if (act === "punch" || act === "tackle") want = v.noAttackClip ? "" : "attack";
	else if (act === "dive") want = "dive";
	else if (act === "charge") want = "charge";
	const reacting = isReacting(act);
	if (want === "" && v.specialPending && !reacting) {
		want = "special";
		v.specialPending = false;
	} else if (reacting || want !== "") {
		v.specialPending = false;
	}
	let force = false;
	if (v.attackSeq !== v.seenAttack) {
		v.seenAttack = v.attackSeq;
		if (want === "attack" || want === "") {
			want = "attack";
			force = true;
		}
	}
	// Moving with free legs (plain running / dribbling / charging a shot) always shows the run: drop any lingering or
	// leftover action clip right away instead of letting it finish while the avatar slides.
	const runOver = v.moving && (act === "normal" || act === "charge");
	if (runOver) {
		want = "";
		force = false;
		v.specialPending = false;
	}
	if (want === "" && !runOver && v.curKey !== "" && v.curTrack !== undefined) {
		const lim = lingerFor(v.curKey);
		if (lim > 0 && v.curTrack.IsPlaying && now - v.curSince < lim) want = v.curKey;
	}
	if (want === v.curKey && !force) {
		tickCur(v);
		return;
	}
	if (want === "") stopCur(v);
	else if (want === "attack") {
		startCur(v, "attack", ca?.attack, false, act === "tackle" ? 0.21 : 0.15, 0, now);
		if (v.attackSoft) v.curRecover = act === "tackle" ? TACKLE_RECOVER : PUNCH_RECOVER;
	}
	else if (want === "hit") startCur(v, "hit", SHARED_ANIMS.hit, false, 0.35, 0, now);
	else if (want === "stun") startCur(v, "stun", SHARED_ANIMS.stun, true, 0, 0, now);
	else if (want === "down") startCur(v, "down", SHARED_ANIMS.knockdown, false, 0.5, 0.94, now);
	else if (want === "dive") startCur(v, "dive", SHARED_ANIMS.knockdown, false, 0.3, 0.94, now);
	else if (want === "getup") startCur(v, "getup", SHARED_ANIMS.getup, false, 0.35, 0, now);
	else if (want === "charge") startCur(v, "charge", ca?.attack, false, 0.3, 0.35, now);
	else startCur(v, "special", ca?.special, false, 0, 0, now);
	tickCur(v);
}

/** Loops the R15 sit clip over everything else while mounted. */
function setSit(v: AvatarView, on: boolean): void {
	if (on === v.sitOn) return;
	v.sitOn = on;
	if (on) {
		let t = v.sit;
		if (t === undefined && v.animator !== undefined) {
			t = loadTrack(v.animator, getAnim(SIT_ANIM));
			if (t !== undefined) {
				t.Looped = true;
				t.Priority = Enum.AnimationPriority.Action4;
			}
			v.sit = t;
		}
		if (t !== undefined) t.Play(0.1);
	} else if (v.sit !== undefined && v.sit.IsPlaying) {
		v.sit.Stop(0.15);
	}
}

/** Restarts the attack clip on the next draw (call on every attack event). */
export function triggerAttack(v: AvatarView, soft = true): void {
	v.attackSoft = soft;
	v.attackSeq += 1;
}

/** Hit stop: freezes the attack clip for HITSTOP_SECONDS (its speed comes back on the draws after that). No-op for other clips. */
export function hitStop(v: AvatarView): void {
	if (v.curKey === "lordPunch") {
		const now = os.clock();
		if (now >= v.hitStopUntil + 2.5 / TICK_RATE) v.hitStopUntil = now + LORD_HIT_STOP;
		return;
	}
	const t = v.curTrack;
	if (v.curKey !== "attack" || t === undefined) return;
	v.hitStopUntil = os.clock() + HITSTOP_SECONDS;
	v.curAppliedSpeed = 0;
	t.AdjustSpeed(0);
}

/** Plays the character's special clip once on the next draw (when the sim action is not a reaction). */
export function triggerSpecial(v: AvatarView): void {
	v.specialPending = true;
}

export function drawAvatar(v: AvatarView, foot: Vector3, fx: number, fz: number, act: string, now: number, rootOverride?: CFrame, mount?: string): void {
	const last = v.lastFoot;
	if (last !== undefined) {
		const dt = now - v.lastClock;
		if (dt > 0) {
			const dx = foot.X - last.X;
			const dz = foot.Z - last.Z;
			const raw = math.sqrt(dx * dx + dz * dz) / dt;
			v.speed += (raw - v.speed) * (1 - math.exp(-dt / SPEED_TAU));
		}
	}
	v.lastFoot = foot;
	v.lastClock = now;

	// Hysteresis with a minimum hold time so the state cannot chatter frame to frame.
	const held = now - v.stateSince;
	if (!v.moving && held >= START_HOLD && v.speed > MOVE_ON_SPEED) {
		v.moving = true;
		v.stateSince = now;
	} else if (v.moving && held >= STATE_HOLD && v.speed < MOVE_OFF_SPEED) {
		v.moving = false;
		v.stateSince = now;
	}

	const len = math.sqrt(fx * fx + fz * fz);
	if (len > 1e-6) {
		v.facing = new Vector3(fx / len, 0, fz / len);
	}
	const base = CFrame.lookAt(foot, foot.add(v.facing));

	let rootCF: CFrame;
	if (rootOverride !== undefined) {
		rootCF = rootOverride;
	} else if (act === "down" && !v.hasClips) {
		rootCF = base.mul(new CFrame(0, LYING_LIFT, 0)).mul(CFrame.Angles(-math.pi / 2, 0, 0));
	} else {
		const shake = !v.hasClips && (act === "hitstun" || act === "fear") ? math.sin(now * 40) * SHAKE_AMP : 0;
		rootCF = base.mul(new CFrame(0, v.footOffset, 0)).mul(new CFrame(shake, 0, 0));
	}
	v.root.CFrame = rootCF;
	setSit(v, mount === "sit");
	updateAction(v, act, now);

	// Only touch the tracks when the desired state actually changes.
	// Attacks / charging keep the legs running underneath (the action clip overrides the upper body); otherwise a short
	// attack clip ends while the sim still carries the player forward and the idle pose slides across the pitch.
	const legsFree = act === "normal" || act === "punch" || act === "tackle" || act === "charge";
	const wantRun = v.moving && legsFree && rootOverride === undefined;
	if (wantRun !== v.runState) {
		v.runState = wantRun;
		if (wantRun) {
			const runAtSwitch = ensureRun(v);
			if (runAtSwitch !== undefined && !runAtSwitch.IsPlaying) {
				runAtSwitch.Play(RUN_START_FADE);
				v.runLoadedAt = os.clock();
			}
			const idleAtSwitch = v.idle;
			if (idleAtSwitch !== undefined && idleAtSwitch.IsPlaying) {
				idleAtSwitch.Stop(RUN_START_FADE);
			}
		} else {
			const runAtSwitch = v.run;
			if (runAtSwitch !== undefined && runAtSwitch.IsPlaying) {
				runAtSwitch.Stop(FADE_TIME);
			}
			const idleAtSwitch = ensureIdle(v);
			if (idleAtSwitch !== undefined && !idleAtSwitch.IsPlaying) {
				idleAtSwitch.Play(FADE_TIME);
				v.idleLoadedAt = os.clock();
			}
		}
	}
	// Per-frame stale check: reload (and restart) whichever track should be playing.
	if (wantRun) {
		const runBefore = v.run;
		const run = ensureRun(v);
		if (run !== undefined && run !== runBefore) {
			run.Play(FADE_TIME);
			v.runLoadedAt = os.clock();
		}
		if (run !== undefined) {
			run.AdjustSpeed(math.max(1.6, math.min(2.8, v.speed / RUN_REF_SPEED)));
			const loop = RUN_LOOP[v.runId];
			if (loop !== undefined && run.IsPlaying && run.Length > 0) {
				const [l0, l1] = loop;
				const tp = run.TimePosition;
				if (tp < l0 - 0.01) run.TimePosition = l0;
				else if (tp >= l1) run.TimePosition = l0 + ((tp - l1) % (l1 - l0));
			}
		}
	} else {
		const idleBefore = v.idle;
		const idle = ensureIdle(v);
		if (idle !== undefined && idle !== idleBefore) {
			idle.Play(FADE_TIME);
			v.idleLoadedAt = os.clock();
		}
	}
}
