const ATLAS = "rbxassetid://94936512288517";
const CELL = new Vector2(512, 512);
const CELLS = {
	thunder: new Vector2(0, 0),
	cloud: new Vector2(512, 0),
	phoenix: new Vector2(0, 512),
	dragon: new Vector2(512, 512),
};

export type ArmorOrnament = keyof typeof CELLS;

/** A shallow engraved or embroidered layer on an existing fitted face. */
export function addArmorOrnament(part: BasePart, face: Enum.NormalId, ornament: ArmorOrnament): void {
	const surface = new Instance("SurfaceGui");
	surface.Name = "ArmorOrnament";
	surface.Face = face;
	surface.CanvasSize = new Vector2(512, 512);
	surface.SizingMode = Enum.SurfaceGuiSizingMode.FixedSize;
	surface.LightInfluence = 0.5;
	surface.MaxDistance = 110;
	surface.Parent = part;

	const image = new Instance("ImageLabel");
	image.Name = ornament;
	image.BackgroundTransparency = 1;
	image.Size = UDim2.fromScale(1, 1);
	image.Image = ATLAS;
	image.ImageRectOffset = CELLS[ornament];
	image.ImageRectSize = CELL;
	image.Parent = surface;
}
