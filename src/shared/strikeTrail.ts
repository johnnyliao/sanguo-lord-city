/** Narrow ribbon at the blade or plume tip, independent of paid effects. */
export function strikeTrail(part: BasePart, from: Vector3, to: Vector3, color: Color3) {
	const ribbon = new Instance("Trail");
	ribbon.Name = "StrikeTrail";
	ribbon.Enabled = false;
	const socket = (pos: Vector3) => {
		const a = new Instance("Attachment");
		a.Position = pos;
		a.Parent = part;
		return a;
	};
	ribbon.Attachment0 = socket(from);
	ribbon.Attachment1 = socket(to);
	ribbon.Color = new ColorSequence(Color3.fromRGB(255, 250, 220), color);
	ribbon.FaceCamera = true;
	ribbon.LightEmission = 0.8;
	ribbon.Transparency = new NumberSequence(0.32, 1);
	ribbon.WidthScale = new NumberSequence(1, 0);
	ribbon.Lifetime = 0.15;
	ribbon.Parent = part;
	return ribbon;
}

const expiry = new Map<Trail, number>();
export function sweep(ribbon: Trail, duration: number) {
	const endAt = os.clock() + duration;
	expiry.set(ribbon, endAt);
	ribbon.Enabled = true;
	task.delay(duration, () => {
		if (expiry.get(ribbon) !== endAt) return;
		expiry.delete(ribbon);
		if (ribbon.Parent) ribbon.Enabled = false;
	});
}
