/** Pooled jagged lightning bolts built from Neon parts: a bright core inside a thicker violet glow. */

/** Hard cap on pooled parts (core + glow segments, live and idle). */
export const BOLT_POOL_CAP = 220;

const CORE_COLOR = Color3.fromRGB(235, 245, 255);
const GLOW_COLOR = Color3.fromRGB(160, 80, 255);
const GLOW_TRANSPARENCY = 0.55;
const GLOW_SCALE = 3;
const BRANCH_SCALE = 0.6;
const JITTER = 0.15;

export interface BoltOpts {
	/** Core thickness in studs. */
	core: number;
	/** Glow thickness in studs; defaults to 3 x core. */
	glow?: number;
	/** Lifetime in seconds; defaults to a random 0.06 to 0.15. */
	life?: number;
	/** Segment count; defaults to a random 6 to 12. */
	segments?: number;
	/** Branch count; defaults to a random 0 to 2. */
	forks?: number;
	/** Jitter only in the horizontal plane (ground crackle). */
	flat?: boolean;
}

export interface BoltPool {
	bolt(a: Vector3, b: Vector3, opts: BoltOpts): void;
	update(dt: number): void;
	destroy(): void;
}

interface Live {
	parts: Part[];
	expire: number;
}

export function rand(lo: number, hi: number): number {
	return lo + (hi - lo) * math.random();
}

/** Random unit direction; purely horizontal when `flat`. */
export function randomUnit(flat = false): Vector3 {
	const v = new Vector3(rand(-1, 1), flat ? 0 : rand(-1, 1), rand(-1, 1));
	return v.Magnitude > 0.001 ? v.Unit : new Vector3(1, 0, 0);
}

/** Polyline from a to b with perpendicular jitter that tapers to zero at both ends. */
function jaggedPath(a: Vector3, b: Vector3, segments: number, flat: boolean): Vector3[] {
	const delta = b.sub(a);
	const forward = delta.Magnitude > 0.001 ? delta.Unit : new Vector3(0, 0, -1);
	let across = forward.Cross(Vector3.yAxis);
	if (across.Magnitude < 0.001) across = Vector3.xAxis;
	across = across.Unit;
	const up = flat ? Vector3.zero : forward.Cross(across);
	const amplitude = JITTER * delta.Magnitude;
	const points: Vector3[] = [];
	for (let i = 0; i <= segments; i++) {
		const t = i / segments;
		const base = a.Lerp(b, t);
		if (i === 0 || i === segments) {
			points.push(base);
		} else {
			const offset = across.mul(rand(-1, 1)).add(up.mul(rand(-1, 1)));
			points.push(base.add(offset.mul(amplitude * math.sin(math.pi * t))));
		}
	}
	return points;
}

/** Stretches a neon part along the segment from `from` to `to`; its local Z spans the segment. */
function place(part: Part, from: Vector3, to: Vector3, width: number, color: Color3, transparency: number): void {
	const delta = to.sub(from);
	const direction = delta.Magnitude > 0.001 ? delta.Unit : new Vector3(0, 0, -1);
	const mid = from.add(to).div(2);
	const up = math.abs(direction.Y) > 0.9 ? Vector3.zAxis : Vector3.yAxis;
	part.Size = new Vector3(width, width, math.max(delta.Magnitude, 0.05));
	part.CFrame = CFrame.lookAt(mid, mid.add(direction), up);
	part.Color = color;
	part.Transparency = transparency;
}

/** Creates a pool folder under `parent`. Parts are reused; the total never exceeds BOLT_POOL_CAP. */
export function createBoltPool(parent: Instance): BoltPool {
	const folder = new Instance("Folder");
	folder.Name = "LightningBolts";
	folder.Parent = parent;
	const free: Part[] = [];
	let live: Live[] = [];
	let total = 0;
	let clock = 0;

	function newPart(): Part {
		total++;
		const part = new Instance("Part");
		part.Anchored = true;
		part.CanCollide = false;
		part.CanTouch = false;
		part.CanQuery = false;
		part.CastShadow = false;
		part.Material = Enum.Material.Neon;
		part.TopSurface = Enum.SurfaceType.Smooth;
		part.BottomSurface = Enum.SurfaceType.Smooth;
		part.Transparency = 1;
		part.Parent = folder;
		return part;
	}

	function release(parts: Part[]): void {
		for (const part of parts) {
			part.Transparency = 1;
			free.push(part);
		}
	}

	function acquire(): Part {
		const reuse = free.pop();
		if (reuse !== undefined) return reuse;
		if (total >= BOLT_POOL_CAP) {
			// Pool exhausted: recycle the oldest live bolt early instead of creating more parts.
			const oldest = live.shift();
			if (oldest !== undefined) release(oldest.parts);
			const recycled = free.pop();
			if (recycled !== undefined) return recycled;
		}
		return newPart();
	}

	function drawPath(points: Vector3[], core: number, glow: number, parts: Part[]): void {
		for (let i = 0; i < points.size() - 1; i++) {
			const glowPart = acquire();
			place(glowPart, points[i], points[i + 1], glow, GLOW_COLOR, GLOW_TRANSPARENCY);
			parts.push(glowPart);
			const corePart = acquire();
			place(corePart, points[i], points[i + 1], core, CORE_COLOR, 0);
			parts.push(corePart);
		}
	}

	function spawnBolt(a: Vector3, b: Vector3, opts: BoltOpts): void {
		const segments = opts.segments ?? math.random(6, 12);
		const flat = opts.flat === true;
		const glow = opts.glow ?? opts.core * GLOW_SCALE;
		const path = jaggedPath(a, b, segments, flat);
		const parts: Part[] = [];
		drawPath(path, opts.core, glow, parts);
		const forks = opts.forks ?? math.random(0, 2);
		const length = b.sub(a).Magnitude;
		for (let f = 0; f < forks && path.size() >= 3; f++) {
			const start = path[math.random(1, path.size() - 2)];
			const tip = start.add(randomUnit(flat).mul(length * rand(0.25, 0.45)));
			drawPath(jaggedPath(start, tip, math.random(3, 4), flat), opts.core * BRANCH_SCALE, glow * BRANCH_SCALE, parts);
		}
		live.push({ parts, expire: clock + (opts.life ?? rand(0.06, 0.15)) });
	}

	function advance(dt: number): void {
		clock += dt;
		const keep: Live[] = [];
		for (const entry of live) {
			if (entry.expire <= clock) release(entry.parts);
			else keep.push(entry);
		}
		live = keep;
	}

	return {
		bolt(a, b, opts) {
			spawnBolt(a, b, opts);
		},
		update(dt) {
			advance(dt);
		},
		destroy() {
			folder.Destroy();
		},
	};
}
