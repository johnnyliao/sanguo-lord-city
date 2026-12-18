// Client: shows the look of every mutated general (tag MutationFx, attribute MutationId set by displayService.ts). The looks are
// built here as local instances inside the model (mutationLooks.ts), so a stolen/escorted general carries them along and a redrawn
// stand takes them away with the model. One loop: about 4 times a second it re-checks the distance of every tagged model.
//   near  (<= NEAR)   particles, arcs and animation on (unless the quality setting is low)
//   mid   (<= FAR)    static shapes only
//   far   (> FAR)     nothing (the server's name badge stays)
import { buildLook, type LookHandle } from "./mutationLooks";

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

function clear(s: State): void {
	s.handle?.destroy();
	s.handle = undefined;
	s.full = false;
}

function track(inst: Instance): void {
	if (!inst.IsA("Model") || states.has(inst)) return;
	const id = inst.GetAttribute("MutationId");
	if (!typeIs(id, "string")) return;
	const conn = inst.GetAttributeChangedSignal("MutationId").Connect(() => {
		const s = states.get(inst);
		if (s === undefined) return;
		clear(s);
		const nid = inst.GetAttribute("MutationId");
		s.id = typeIs(nid, "string") ? nid : "normal";
		s.tries = 0;
	});
	states.set(inst, { model: inst, id, full: false, tries: 0, conn });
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
			if (!built && d < FAR_IN) {
				s.tries++;
				s.handle = buildLook(s.id, model);
				if (s.handle === undefined && s.tries === WARN_TRIES) warn(`[mutationFx] ${model.Name}: body parts missing, no look for ${s.id}`);
			}
			if (s.handle === undefined) continue;
			const want = lowQuality ? false : s.full ? d <= NEAR_OUT : d <= NEAR;
			if (want !== s.full) {
				s.full = want;
				s.handle.setFull(want);
			}
		}
	}
	for (const [, s] of states) if (s.handle !== undefined && s.full) s.handle.step(t);
});
