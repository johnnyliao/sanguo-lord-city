// Studio-only try-on. The mouth shares the GLB geometry but deforms independently.
import { animateMouth, prepareMouth, type MouthData } from "./saltedFishMouth";
const offset = new Vector3(-1 / 185, 452 / 185, 0);
const studio = game.GetService("RunService").IsStudio();
const world = game.GetService("Workspace");
let template: MeshPart | undefined;

function unpackPreview(value: string): buffer {
	const encoding = game.GetService("EncodingService");
	return encoding.DecompressBuffer(encoding.Base64Decode(buffer.fromstring(value)), Enum.CompressionAlgorithm.Zstd);
}

function buildPreview(): MeshPart {
	const data = script.Parent!.WaitForChild("SaltedFishPreview") as StringValue;
	const source = game.GetService("HttpService").JSONDecode(data.Value) as { mesh: string; pixels: string; mouth: MouthData };
	prepareMouth(source.mouth);
	const bytes = unpackPreview(source.mesh);
	const count = buffer.len(bytes) / 32;
	const assets = game.GetService("AssetService");
	const mesh = assets.CreateEditableMesh();
	assert(mesh);
	function vector(offset: number) {
		return new Vector3(buffer.readf32(bytes, offset), buffer.readf32(bytes, offset + 4), buffer.readf32(bytes, offset + 8));
	}
	for (let i = 0; i < count; i += 3) {
		const vertices = new Array<number>();
		const uvs = new Array<number>();
		for (let j = i; j < i + 3; j++) {
			vertices.push(mesh.AddVertex(vector(j * 12)));
			const uv = count * 24 + j * 8;
			uvs.push(mesh.AddUV(new Vector2(buffer.readf32(bytes, uv), buffer.readf32(bytes, uv + 4))));
		}
		const face = mesh.AddTriangle(vertices[0], vertices[1], vertices[2]);
		mesh.SetFaceNormals(face, [0, 1, 2].map((j) => mesh.AddNormal(vector((count + i + j) * 12))));
		mesh.SetFaceUVs(face, uvs);
	}
	const size = new Vector2(320, 1024);
	const image = assets.CreateEditableImage({ Size: size });
	assert(image);
	image.WritePixelsBuffer(Vector2.zero, size, unpackPreview(source.pixels));
	const part = assets.CreateMeshPartAsync(Content.fromObject(mesh));
	part.Name = "SaltedFish";
	part.Color = new Color3(1, 1, 1);
	part.DoubleSided = true;
	part.TextureContent = Content.fromObject(image);
	// Original six-sided lip reached row 62 - 21*sin(60°). Keep the same
	// handle transform even though the moving lip now has its own bounds.
	const oldCenterRow = (965 + 62 - 21 * math.sin(math.rad(60))) / 2;
	part.CFrame = new CFrame(mesh.GetCenter().X, (804 - oldCenterRow) / 185 - 1.5, 0);
	return part;
}

export function saltedFishSword(): MeshPart | undefined {
	if (studio && world.GetAttribute("SwordLook") === "saltedFish") return template?.Clone();
}

export function startFishMouth(avatar: Model, fish: MeshPart): void {
	task.spawn(() => animateMouth(avatar, fish, offset));
}

let loading = false;
export function toggleFishSword(): void {
	if (!studio || loading) return;
	if (!template) {
		loading = true;
		const [ok, result] = pcall(buildPreview);
		loading = false;
		if (!ok) {
			warn("[SaltedFish] " + tostring(result));
			return;
		}
		template = result;
	}
	world.SetAttribute("SwordLook", world.GetAttribute("SwordLook") === "saltedFish" ? undefined : "saltedFish");
}
