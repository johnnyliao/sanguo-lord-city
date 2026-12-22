// Client: the chain of an escorted general clinks as it walks (called every frame by escortChain.ts, for a thief's and an NPC
// lord's chain alike). The sounds hang on the wrap's attachment, so they are positional and go away with the chain. They follow
// the ground covered: one knock per stride, louder and closer together when walking faster, silent when standing.
const Workspace = game.GetService("Workspace");

/** Pro Sound Effects clips. from / to: the loud part of the file (measured with PlaybackLoudness). Volumes even out their peaks. */
const CLINKS = [
	{ id: 9113763590, from: 0.36, to: 0.68, volume: 0.32 }, // Chain Rattle Glassy Metal Rattle 3
	{ id: 9125434606, from: 0.5, to: 0.85, volume: 0.38 }, // Chain-Link Fence Metal Rattle
	{ id: 9113759326, from: 0.55, to: 1.0, volume: 0.85 }, // Chain Mail 6
	{ id: 9125434606, from: 1.1, to: 1.45, volume: 0.29 },
	{ id: 9113759326, from: 1.04, to: 1.4, volume: 0.9 },
];
const STRIDE = 3;
const MIN_GAP = 0.2;
const MIN_SPEED = 1.5;
/** A longer step within one frame is a teleport, not walking. */
const JUMP = 6;

interface Rattle {
	sounds: Sound[];
	at: Vector3;
	time: number;
	speed: number;
	walked: number;
	last: number;
	step: number;
}
const rattles = new Map<Attachment, Rattle>();

function build(parent: Attachment): Rattle {
	const sounds = CLINKS.map((clip) => {
		const s = new Instance("Sound");
		s.Name = "ChainClink";
		s.SoundId = `rbxassetid://${clip.id}`;
		s.PlaybackRegionsEnabled = true;
		s.PlaybackRegion = new NumberRange(clip.from, clip.to);
		s.RollOffMode = Enum.RollOffMode.InverseTapered;
		s.RollOffMinDistance = 14;
		s.RollOffMaxDistance = 80;
		s.Parent = parent;
		return s;
	});
	const made: Rattle = { sounds, at: parent.WorldPosition, time: os.clock(), speed: 0, walked: 0, last: 0, step: 0 };
	rattles.set(parent, made);
	parent.Destroying.Once(() => rattles.delete(parent));
	return made;
}

export function rattle(start: Attachment): void {
	if (!start.IsDescendantOf(Workspace)) return;
	const r = rattles.get(start) ?? build(start);
	const now = os.clock();
	const dt = now - r.time;
	if (dt <= 0) return;
	const at = start.WorldPosition;
	const moved = at.sub(r.at).mul(new Vector3(1, 0, 1)).Magnitude;
	r.at = at;
	r.time = now;
	if (moved > JUMP) return;
	r.speed += (moved / dt - r.speed) * math.min(1, dt * 8);
	if (r.speed < MIN_SPEED) {
		// The next walk starts with a knock at once.
		r.walked = STRIDE;
		return;
	}
	r.walked += moved;
	if (r.walked < STRIDE || now - r.last < MIN_GAP) return;
	r.walked = 0;
	r.last = now;
	r.step = (r.step + math.random(1, CLINKS.size() - 1)) % CLINKS.size();
	const sound = r.sounds[r.step];
	sound.Volume = CLINKS[r.step].volume * math.clamp(0.55 + r.speed / 25, 0.55, 1) * (0.85 + math.random() * 0.3);
	sound.PlaybackSpeed = 0.9 + math.random() * 0.2;
	sound.Play();
}
