import type { FanStyle } from "./swordFanElement";
import { SWORD_FAN } from "shared/swordFan";

const world = game.GetService("Workspace");
const ash = Color3.fromRGB(33, 23, 48);

function fragment(size: Vector3, cf: CFrame, color: Color3, material: Enum.Material) {
	const p = new Instance("Part");
	p.Size = size;
	p.CFrame = cf;
	p.Color = color;
	p.Material = material;
	p.Anchored = true;
	p.CastShadow = p.CanCollide = p.CanTouch = p.CanQuery = false;
	return p;
}

export function groundWake(origin: CFrame, bases: CFrame[], { thunder, metal }: FanStyle) {
	const hot = metal?.edge ?? (thunder ? Color3.fromRGB(222, 253, 255) : Color3.fromRGB(255, 211, 255));
	const ember = metal?.light ?? (thunder ? Color3.fromRGB(42, 160, 255) : Color3.fromRGB(177, 104, 255));
	const folder = new Instance("Folder");
	folder.Name = "SwordFanWake";
	folder.Parent = world;
	const rng = new Random(3721);
	const lines = new Array<{ part: Part; start: number; dark: boolean }>();
	const stones = new Array<{ part: Part; start: number; pos: Vector3; velocity: Vector3; spin: number }>();
	const lanes = bases.map((base, i) => ({ base, distance: 1.5 + i * 0.21, x: 0, side: i % 2 === 0 ? 1 : -1 }));
	const near = world.CurrentCamera!.CFrame.Position.sub(origin.Position).Magnitude < 65;

	function crack(a: Vector3, b: Vector3, width: number, start: number, dark = false) {
		const part = fragment(new Vector3(width, 0.02, a.sub(b).Magnitude + 0.035), CFrame.lookAt(a.Lerp(b, 0.5), b),
			dark ? ash : hot, dark ? Enum.Material.Slate : Enum.Material.Neon);
		part.Parent = folder;
		lines.push({ part, start, dark });
	}

	return (age: number, distance: number) => {
		if (age >= SWORD_FAN.flight + 0.84) {
			folder.Destroy();
			return true;
		}
		for (const lane of lanes) {
			const { base } = lane;
			while (lane.distance < distance) {
				const d = lane.distance;
				lane.distance += rng.NextNumber(near ? 1.05 : 1.8, near ? 1.8 : 2.6);
				const segmentEnd = math.min(lane.distance, SWORD_FAN.range);
				const x = rng.NextNumber(-0.32, 0.32);
				const side = lane.side;
				lane.side *= -1;
				// 從腳踝向下取地面，避免在懸空處畫裂紋。
				const hit = world.Raycast(base.PointToWorldSpace(new Vector3(0, -1.9, -d)), Vector3.yAxis.mul(-2.3));
				const prev = lane.x;
				lane.x = x;
				if (!hit || hit.Normal.Y < 0.85) continue;
				const ground = CFrame.fromMatrix(hit.Position, base.LookVector.Cross(hit.Normal).Unit, hit.Normal);
				const a = ground.PointToWorldSpace(new Vector3(prev, 0.052, 0));
				const b = ground.PointToWorldSpace(new Vector3(x, 0.052, d - segmentEnd));
				const drop = hit.Normal.mul(0.025);
				crack(a.sub(drop), b.sub(drop), 0.24, age, true);
				crack(a, b, 0.073, age);
				const joint = ground.PointToWorldSpace(new Vector3(side * rng.NextNumber(0.44, 0.87), 0.05, rng.NextNumber(-0.52, 0.18)));
				crack(a, joint, 0.066, age);
				if (near) {
					crack(joint, ground.PointToWorldSpace(new Vector3(side * rng.NextNumber(0.6, 1.36), 0.05, -1.04)), 0.042, age);
					if (rng.NextNumber() < 0.55) crack(joint, ground.PointToWorldSpace(new Vector3(side * 1.48, 0.05, 0.23)), 0.035, age);
				}
				const size = rng.NextNumber(0.16, 0.62);
				const part = fragment(new Vector3(size, size * 0.74, size * 1.35), new CFrame(a), ash.Lerp(hit.Instance.Color, 0.46), Enum.Material.Slate);
				part.Shape = rng.NextNumber() < 0.55 ? Enum.PartType.Wedge : Enum.PartType.CornerWedge;
				part.CastShadow = true;
				part.Parent = folder;
				const velocity = base.VectorToWorldSpace(new Vector3(side * rng.NextNumber(2, 5), rng.NextNumber(8, 17), rng.NextNumber(-3, 2)));
				stones.push({ part, start: age, pos: a, velocity, spin: rng.NextNumber(6, 16) * side });
			}
		}
		for (let i = stones.size() - 1; i >= 0; i--) {
			const s = stones[i];
			const t = age - s.start;
			const h = s.velocity.Y * t - 26 * t * t;
			if (h < 0) {
				s.part.Destroy();
				stones.remove(i);
				continue;
			}
			s.part.CFrame = new CFrame(s.pos.add(s.velocity.mul(t)).sub(Vector3.yAxis.mul(26 * t * t))).mul(CFrame.Angles(t * s.spin, s.spin, t * 8));
		}
		for (const l of lines) {
			const t = age - l.start;
			if (!l.dark && t < 0.3) l.part.Color = hot.Lerp(ember, math.min(t / 0.24, 1));
			l.part.Transparency = math.clamp((t - (l.dark ? 0.42 : 0.32)) / 0.4, 0, 1);
		}
		return false;
	};
}
