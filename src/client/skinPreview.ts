export const skinReady = new Instance("BindableEvent");
// Skin data: packed triangle positions, normals and UVs, plus RGBA pixels.
function unpackPreview(value: string): buffer {
	const encoding = game.GetService("EncodingService");
	return encoding.DecompressBuffer(encoding.Base64Decode(buffer.fromstring(value)), Enum.CompressionAlgorithm.Zstd);
}

export function skinPreview(source: { mesh: string; pixels: string }, width: number, name: string) {
	const assets = game.GetService("AssetService");
	const size = new Vector2(width, 1024);
	const image = assets.CreateEditableImage({ Size: size });
	assert(image);
	image.WritePixelsBuffer(Vector2.zero, size, unpackPreview(source.pixels));
	return previewMesh(source.mesh, Content.fromObject(image), name);
}

export function previewMesh(data: string, texture: Content, name: string) {
	const bytes = unpackPreview(data);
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
	const part = assets.CreateMeshPartAsync(Content.fromObject(mesh));
	part.Name = name;
	part.Color = new Color3(1, 1, 1);
	part.DoubleSided = true;
	part.TextureContent = texture;
	return { part, center: mesh.GetCenter() };
}
