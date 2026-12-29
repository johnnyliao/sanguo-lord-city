import { FLIGHT } from "shared/flyingSlash";
import { waterDrop, flyingStyle, FlyingStyle } from "./flyingArt";
// 00GameDevs Energy Blade Flying Slash 的五方向濺射，授權見 docs/THIRD-PARTY.md。
// 依畫面中的飛行方向分開五道筆觸。角度、滾轉、距離、粗細、延遲。
const fan = [
	[-11, 0.85, 8.2, 0.74, 0.012],
	[9, -0.92, 11.4, 0.94, 0],
	[30, 0.22, 9.1, 0.78, 0.019],
	[52, -1.38, 11.9, 1.02, 0.006],
	[76, 1.42, 7.8, 0.72, 0.015],
];
const shapes = [
	[0.72, 1.55, 1.35], [0.42, 1.35, 1.85], [0.62, 1.15, 1.65],
	[0.88, 1.75, 1.1], [0.5, 0.98, 1.45],
];
const world = game.GetService("Workspace");
const run = game.GetService("RunService");
const normalLife = FLIGHT.spacing * 3.5;

function makeShard(root: Part) {
	const drop = waterDrop(root);
	const chip = new Instance("Part");
	chip.Anchored = true;
	chip.CanCollide = chip.CanTouch = chip.CanQuery = chip.CastShadow = false;
	chip.Material = Enum.Material.Slate;
	let ratio = 1;
	chip.Transparency = 1;
	chip.Parent = root;
	let life = normalLife;
	let age = life;
	let frame = CFrame.identity;
	let distance = 0;
	let size = 0;
	let shape = shapes[0];
	return {
		fire(cf: CFrame, speed: number, width: number, delay: number, index: number, last: boolean, style: FlyingStyle) {
			ratio = style.ratio;
			chip.Color = style.chip;
			drop.color(style);
			frame = cf;
			distance = speed * ratio;
			size = width * ratio;
			shape = shapes[index];
			life = last ? 0.31 : normalLife;
			age = -delay;
			chip.Transparency = 1;
			drop.hide();
		},
		step(dt: number) {
			if (age >= life) return false;
			age += dt;
			if (age < 0) return true;
			if (age >= life) {
				chip.Transparency = 1;
				drop.hide();
				return false;
			}
			const u = age / life;
			const travel = 1 - (1 - u) ** 1.45;
			const d = 0.7 * ratio + distance * travel;
			const w = size * (0.78 + 0.28 * travel) * math.min(1, (1 - u) * 2.5);
			const [tail, span, arch] = shape;
			const half = w * span;
			const depth = w * arch;
			const len = math.min(d * 0.65, tail * 6.7 * w);
			// 較低的碎屑在命中點外側彈落，跟飛刃共用回收時機。
			if (frame.LookVector.Y < 0.6) {
				const side = frame.RightVector.mul(size * travel);
				const fall = new Vector3(0, 2.4 * u * (1 - u) - 3.1 * u * u, 0).mul(ratio);
				const pos = frame.Position.add(frame.LookVector.mul(d * 0.38)).add(side).add(fall);
				chip.CFrame = root.CFrame.mul(new CFrame(pos)).mul(CFrame.Angles(u * 9, distance, u * 12));
				chip.Size = new Vector3(0.24, 0.15, 0.32).mul(w);
				chip.Transparency = 0;
			}
			const tip = frame.mul(new CFrame(0, 0, -d));
			drop.draw(tip, len, half, depth, math.clamp((u - 0.46) / 0.54, 0, 1), d);
			return true;
		},
	};
}

// 同畫面共用，最多保留最近九次命中。最後一批消失就解除逐幀更新。
const pool = new Array<ReturnType<typeof makeShard>>();
let cursor = 0;
let anchor: Part | undefined;
let connection: RBXScriptConnection | undefined;
export function flyingBurst(point: Vector3, forward: Vector3, index: number, tier: string) {
	const camera = world.CurrentCamera;
	if (!camera || camera.CFrame.Position.sub(point).Magnitude > 110) return;
	if (!anchor) {
		anchor = new Instance("Part");
		anchor.Name = "FlyingBurst";
		anchor.Anchored = true;
		anchor.CanCollide = anchor.CanQuery = anchor.CanTouch = false;
		anchor.Transparency = 1;
		anchor.Position = point;
		anchor.Parent = world;
		connection = run.PreRender.Connect(dt => {
			let active = false;
			for (const shard of pool) if (shard.step(dt)) active = true;
			if (active) return;
			connection?.Disconnect();
			connection = undefined;
			anchor?.Destroy();
			anchor = undefined;
			pool.clear();
			cursor = 0;
		});
	}
	const style = flyingStyle(tier);
	const view = camera.CFrame;
	const side = forward.Dot(view.RightVector);
	const sign = side < 0 ? -1 : 1;
	const start = point.sub(anchor.Position);
	const rng = new Random(202607 + index);
	const last = index === FLIGHT.count - 1;
	for (let i = 0; i < fan.size(); i++) {
		const [angle, roll, speed, scale, delay] = fan[i];
		// 前後擊交錯，短細的副刃穿過主刃間隙。末擊保留完整扇面。
		const accent = last || (index + i) % 2 === 0;
		const offset = last ? 0 : (index % 2 ? 5 : -5);
		const phi = math.rad(angle + offset + rng.NextNumber(-1.6, 1.6));
		const lateral = view.RightVector.mul(sign * math.cos(phi));
		const direction = lateral.add(view.UpVector.mul(math.sin(phi))).add(forward.mul(0.22));
		const cf = CFrame.lookAt(start, start.add(direction)).mul(CFrame.Angles(0, 0, roll));
		if (cursor === pool.size()) pool.push(makeShard(anchor));
		const reach = speed * (last ? 1.2 : accent ? 1.12 : 0.82) * rng.NextNumber(0.94, 1.06);
		pool[cursor].fire(cf, reach, scale * (last ? 1.1 : accent ? 0.97 : 0.47), delay, (i + index) % shapes.size(), last, style);
		cursor = (cursor + 1) % 45;
	}
}
