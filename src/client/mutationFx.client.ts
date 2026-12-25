// Client: shows the look of every mutated general (tag MutationFx, attribute MutationId set by displayService.ts). The looks are
// built here as local instances inside the model (mutationLooks.ts), so a stolen/escorted general carries them along and a redrawn
// stand takes them away with the model. One loop: about 4 times a second it re-checks the distance of every tagged model.
//   near  (<= NEAR)   particles, arcs and animation on (unless the quality setting is low)
//   mid   (<= FAR)    static shapes only
//   far   (> FAR)     nothing (the server's name badge stays)
import { buildLook, FX_FOLDER, type LookHandle } from "./mutationLooks";

const CollectionService = game.GetService("CollectionService");
const RunService = game.GetService("RunService");

const TAG = "MutationFx";
const NEAR = 70;
const NEAR_OUT = 80;
const FAR = 160;
const FAR_IN = 148;
const TICK = 0.25;
/** Tries (4 a second) after which a model whose body parts still have not streamed in is reported once; it is still retried. */
const WARN_TRIES = 60;

interface State {
	model: Model;
	id: string;
	handle?: LookHandle;
	full: boolean;
	tries: number;
	conn: RBXScriptConnection;
	weapon?: Instance;
	rightGrip?: Instance;
	leftGrip?: Instance;
	reveal?: () => void;
}

const states = new Map<Model, State>();
let lowQuality = false;

/**
 * Saved quality setting level 1-3 (Level01-Level03) is low-effects mode: static shapes only. Automatic (0) counts as full.
 * For tests, the Workspace attribute MutationFxLow = true forces low mode (set it in Play only, never in Edit).
 */
function readQuality(): void {
	if (game.Workspace.GetAttribute("MutationFxLow") === true) {
		lowQuality = true;
		return;
	}
	const [ok, level] = pcall(() => (UserSettings().GetService("UserGameSettings") as UserGameSettings).SavedQualityLevel.Value);
	lowQuality = ok && typeIs(level, "number") && level >= 1 && level <= 3;
}

const player = game.GetService("Players").LocalPlayer;
const playerGui = player.WaitForChild("PlayerGui");

// Suppress only the foreground model on this client. Preserve armour's hidden original limbs.
function obscure(s: State) {
	if (s.full) s.handle?.setFull(false);
	s.full = false;
	const undo: (() => void)[] = [];
	function hide(item: Instance) {
		if (item.IsA("BasePart")) {
			const old = item.LocalTransparencyModifier;
			item.LocalTransparencyModifier = 1;
			undo.push(() => { if (item.Parent) item.LocalTransparencyModifier = old; });
		} else if (item.IsA("Beam") || item.IsA("Trail") || item.IsA("ParticleEmitter") ||
			item.IsA("Highlight") || item.IsA("BillboardGui") || item.IsA("Light") || item.IsA("SurfaceGui")) {
			const old = item.Enabled;
			item.Enabled = false;
			if (item.IsA("ParticleEmitter")) item.Clear();
			else if (item.IsA("Trail")) item.Clear();
			undo.push(() => { if (item.Parent) item.Enabled = old; });
		}
	}
	for (const item of s.model.GetDescendants()) hide(item);
	const added = s.model.DescendantAdded.Connect(hide);
	s.reveal = () => {
		added.Disconnect();
		for (const restore of undo) restore();
		s.reveal = undefined;
	};
}

function clear(s: State): void {
	s.reveal?.();
	s.handle?.destroy();
	s.handle = undefined;
	s.full = false;
}

function track(inst: Instance): void {
	if (!inst.IsA("Model") || states.has(inst)) return;
	const id = inst.GetAttribute("MutationId");
	const initial = typeIs(id, "string") ? id : "normal";
	const conn = inst.GetAttributeChangedSignal("MutationId").Connect(() => {
		const s = states.get(inst);
		if (s === undefined) return;
		clear(s);
		const nid = inst.GetAttribute("MutationId");
		s.id = typeIs(nid, "string") ? nid : "normal";
		s.tries = 0;
	});
	states.set(inst, { model: inst, id: initial, full: false, tries: 0, conn });
}

function untrack(inst: Instance): void {
	if (!inst.IsA("Model")) return;
	const s = states.get(inst);
	if (s === undefined) return;
	clear(s);
	s.conn.Disconnect();
	states.delete(inst);
}

CollectionService.GetInstanceAddedSignal(TAG).Connect(track);
CollectionService.GetInstanceRemovedSignal(TAG).Connect(untrack);
for (const inst of CollectionService.GetTagged(TAG)) track(inst);

let acc = 0;
RunService.Heartbeat.Connect((dt) => {
	const t = os.clock();
	acc += dt;
	if (acc >= TICK) {
		acc = 0;
		readQuality();
		const cam = game.Workspace.CurrentCamera;
		for (const [model, s] of states) {
			if (model.Parent === undefined) {
				untrack(model);
				continue;
			}
			if (cam === undefined) continue;
			const d = cam.CFrame.Position.sub(model.GetPivot().Position).Magnitude;
			const weapon = model.FindFirstChild("Weapon");
			const right = weapon?.FindFirstChild("RightGrip", true);
			const left = weapon?.FindFirstChild("LeftGrip", true);
			if (s.handle && (weapon !== s.weapon || right !== s.rightGrip || left !== s.leftGrip)) clear(s);
			s.weapon = weapon;
			s.rightGrip = right;
			s.leftGrip = left;
			const built = s.handle !== undefined;
			if (d > FAR) {
				if (built) clear(s);
				continue;
			}
			if (built && (model.FindFirstChild("HumanoidRootPart") === undefined || model.FindFirstChild("UpperTorso") === undefined)) {
				// StreamingEnabled took the body away: the plates would fall off, so drop them and rebuild when the body is back.
				clear(s);
				continue;
			}
			if (!built && d < FAR_IN && s.id !== "normal") {
				s.tries++;
				s.handle = buildLook(s.id, model);
				if (s.handle === undefined && s.tries === WARN_TRIES) warn(`[mutationFx] ${model.Name}: body parts missing, no look for ${s.id}`);
			}
			if (s.handle === undefined) continue;
			// 副本關主半血狂暴時，讓出 Highlight 給 BossEnrageAura（同一模型只會顯示一個 Highlight），異變盔甲與粒子保留。
			if (model.GetAttribute("BossPhase2") === true) {
				const rim = model.FindFirstChild(FX_FOLDER)?.FindFirstChildOfClass("Highlight");
				if (rim !== undefined && rim.Enabled) rim.Enabled = false;
			}
			if (s.reveal) continue;
			const want = lowQuality ? false : s.full ? d <= NEAR_OUT : d <= NEAR;
			if (want !== s.full) {
				s.full = want;
				s.handle.setFull(want);
			}
		}
	}
	for (const [, s] of states) if (s.handle !== undefined && s.full) s.handle.step(t);
});

RunService.BindToRenderStep("MutationForeground", Enum.RenderPriority.Camera.Value + 2, () => {
	const cam = game.Workspace.CurrentCamera;
	if (!cam) return;
	const capture = playerGui.FindFirstChild("CaptureShow")?.GetAttribute("Playing") === true;
	const lord = player.Character?.PrimaryPart;
	const depth = lord ? -cam.CFrame.PointToObjectSpace(lord.Position).Z : 0;
	for (const [model, s] of states) {
		if (!s.handle) continue;
		const buddy = model.Name.sub(1, 10) === "Companion_";
		if (!buddy && !capture && !s.reveal) continue;
		const torso = model.FindFirstChild("UpperTorso");
		const pos = torso?.IsA("BasePart") ? cam.CFrame.PointToObjectSpace(torso.Position) : undefined;
		const pad = s.reveal ? 0.8 : 0;
		const blocked = pos && (capture ? pos.Magnitude < 16 :
			buddy && pos.Z < 2 && -pos.Z < math.min(7 + pad, depth - 0.4 + pad) &&
			math.abs(pos.X) < 2.6 + pad && math.abs(pos.Y) < 4 + pad);
		if (blocked && !s.reveal) obscure(s);
		else if (!blocked) s.reveal?.();
	}
});
