// Grip fix for templates whose RightGrip is turned the wrong way (the .rbxl template itself is left as it is).

/** The grip CFrame to weld with: sunquan's template is turned 180 degrees (blade reversed), so it gets caocao's rotation at its own position. */
export function gripCFrame(charId: string, grip: CFrame): CFrame {
	if (charId !== "sunquan") return grip;
	const p = grip.Position;
	return new CFrame(p.X, p.Y, p.Z, 0, 0, -1, 0, -1, 0, -1, 0, 0);
}
