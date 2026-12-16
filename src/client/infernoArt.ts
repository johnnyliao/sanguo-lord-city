const ARMOR_ATLAS = "rbxassetid://127789789849345";
const DETAIL_ATLAS = "rbxassetid://73099591774950";
const CELL_SIZE = new Vector2(512, 512);
const CELLS = {
	mask: [ARMOR_ATLAS, 0, 0],
	chest: [ARMOR_ATLAS, 512, 0],
	cape: [ARMOR_ATLAS, 0, 512],
	flag: [ARMOR_ATLAS, 512, 512],
	arm: [DETAIL_ATLAS, 0, 0],
	leg: [DETAIL_ATLAS, 512, 0],
	blade: [DETAIL_ATLAS, 0, 512],
	ball: [DETAIL_ATLAS, 512, 512],
} as const;

export function decorateInferno(part: BasePart, face: Enum.NormalId, motif: keyof typeof CELLS): void {
	const [atlas, x, y] = CELLS[motif];
	const surface = new Instance("SurfaceGui");
	surface.Name = `InfernoTexture_${motif}`;
	surface.Face = face;
	surface.CanvasSize = CELL_SIZE;
	surface.SizingMode = Enum.SurfaceGuiSizingMode.FixedSize;
	surface.LightInfluence = 0.38;
	surface.MaxDistance = 100;
	surface.Parent = part;

	const image = new Instance("ImageLabel");
	image.BackgroundTransparency = 1;
	image.Size = UDim2.fromScale(1, 1);
	image.Image = atlas;
	image.ImageRectOffset = new Vector2(x, y);
	image.ImageRectSize = CELL_SIZE;
	image.Parent = surface;
}
