// Stationary scenery. All collision and gameplay references remain in worldMap.
import { MAP_RADIUS, MARKET_RADIUS, PLOT_COUNT, PLOT_DEPTH, PLOT_WIDTH, ROAD_WIDTH,
	plotCFrame, polarAt, campPositions, WILD_ZONES, bossCampPosition } from "shared/mapLayout";

const rgb = (r: number, g: number, b: number) => Color3.fromRGB(r,g,b);
const tile = rgb(35, 65, 81), jade = rgb(61, 123, 130), ink = rgb(40, 36, 47);
const gold = rgb(240, 177, 74), red = rgb(174, 51, 38), timber = rgb(99, 49, 39);
const paper = rgb(255, 212, 139), stone = rgb(101, 115, 123), ivory = rgb(223, 206, 174);
const mat = Enum.Material;
const sides = [-1, 1];
const turn = (angle: number) => CFrame.Angles(0, math.rad(angle), 0);
const at = (cf: CFrame, x: number, y: number, z: number) => cf.mul(new CFrame(x, y, z));

export function piece(parent: Instance, cf: CFrame, x: number, y: number, z: number, color: Color3, material: Enum.Material = mat.SmoothPlastic) {
	const p = new Instance("Part");
	p.Name = "Detail";
	p.Anchored = true;
	p.CanCollide = p.CanTouch = p.CanQuery = false;
	p.Size = new Vector3(x, y, z);
	p.CFrame = cf;
	p.Material = material;
	p.Color = color;
	// Only large pieces (buildings, walls, towers) cast shadows; railings, trim, stairs and small props skip ShadowMap cost.
	p.CastShadow = y > 3;
	p.Parent = parent;
	return p;
}

export function plaque(root: Instance, cf: CFrame, width: number, height: number, title: string) {
	piece(root, cf, width + 0.4, height + 0.4, 0.32, gold);
	const panel = piece(root, at(cf, 0, 0, -0.15), width, height, 0.25, ink, mat.Wood);
	const gui = new Instance("SurfaceGui");
	gui.Face = Enum.NormalId.Front;
	gui.CanvasSize = new Vector2(width * 48, height * 48);
	gui.LightInfluence = 0.15;
	gui.MaxDistance = 130;
	gui.Parent = panel;
	const text = new Instance("TextLabel");
	text.BackgroundTransparency = 1;
	text.Size = UDim2.fromScale(1, 0.88);
	text.Position = UDim2.fromScale(0, 0.04);
	text.Font = Enum.Font.GothamBold;
	text.TextScaled = true;
	text.TextColor3 = paper;
	text.Text = title;
	text.Parent = gui;
}

function lantern(root: Instance, cf: CFrame) {
	piece(root, cf, 1.55, 2, 1.55, rgb(255, 91, 35), mat.Neon).Shape = Enum.PartType.Ball;
	piece(root, cf, 0.22, 4.2, 0.22, red);
	for (const s of sides) piece(root, at(cf, 0, s * 0.91, 0), 1, 0.26, 1, gold);
}

// Progressively steeper courses and kicked-up corner rafters.
function roof(root: Instance, cf: CFrame, width: number, depth: number, rise: number) {
	piece(root, at(cf, 0, -0.53, 0), width - 2, 0.95, depth - 2, timber, mat.Wood);
	piece(root, at(cf, 0, -0.14, 0), width, 0.32, depth, gold);
	const count = rise > 4 ? 9 : 5;
	for (let i = 0; i < count; i++) {
		const f = i / count;
		const y = rise * f * f;
		piece(root, at(cf, 0, y + 0.25, 0), width - (depth - 2) * f, 0.5 + rise * (2*i+1) / (count*count),
			depth - (depth - 2) * f, i % 2 === 0 ? tile : rgb(46, 87, 99), mat.Slate);
	}
	piece(root, at(cf, 0, rise + 0.72, 0), width - depth + 6, 0.7, 1.2, jade);
	for (const s of sides) {
		for (const t of sides) {
			const tip = at(cf, s * (width/2 - 1), 0.52, t * (depth/2 - 1)).mul(turn(-s*t*42))
				.mul(CFrame.Angles(0, 0, s*0.43));
			piece(root, tip, 5.6, 0.76, 1.1, jade);
			piece(root, at(tip, s*2.8, 0.18, 0), 0.84, 1.12, 1.14, gold);
		}
	}
}

function tower(root: Instance) {
	const base = new CFrame(0, 0.4, 0);
	for (const h of [0.6, 7.7]) piece(root, at(base, 0, h, 0), 41, 0.72, 41, ivory, mat.Limestone);
	for (let i = 0; i < 4; i++) {
		const face = base.mul(turn(90*i));
		const entry = at(face, 0, 3.9, -20.1);
		piece(root, entry, 10, 7, 0.3, timber, mat.WoodPlanks);
		for (const s of sides) {
			piece(root, at(entry, s*5.2, 0, 0), 1, 7, 1, stone, mat.Slate);
			for (const h of [-2, 0, 2]) piece(root, at(entry, s*2.45, h, -0.21), 4.7, 0.26, 0.2, gold);
			piece(root, at(entry, s*1.1, 0.6, -0.46), 0.8, 0.8, 0.36, gold).Shape = Enum.PartType.Ball;
		}
		for (let j = -3; j <= 3; j++) piece(root, at(face, j*6, 9.4, -18), 0.76, 3, 0.76, ivory, mat.Limestone);
		piece(root, at(face, 0, 10.35, -18), 37, 0.48, 0.64, ivory);
		for (let level = 0; level < 3; level++) {
			const upper = level === 2;
			const row = at(face, 0, 13 + level*11, upper ? -8 : -12);
			const stride = upper ? 5 : 8;
			for (let j = -1; j <= 1; j++) {
				const bay = at(row, j*stride, 0, -0.16);
				piece(root, bay, stride-1, 5.6, 0.36, timber, mat.Wood);
				piece(root, at(bay, 0, 0.4, -0.22), stride-1.7, 3.8, 0.18, paper);
				for (const k of [-1,0,1]) piece(root, at(bay, k*stride*0.21, 0.4, -0.35), 0.24, 4, 0.2, timber);
				piece(root, at(bay, 0, 1.3, -0.36), stride-1, 0.24, 0.2, timber);
			}
			for (const j of [-1.5,-0.5,0.5,1.5]) {
				piece(root, at(row, j*stride, 0, 0), 1.1, 8, 1.1, red, mat.Wood);
				piece(root, at(row, j*stride, 3, 0), 2.2, 0.65, 1.8, gold);
			}
			if (!upper) for (const s of sides) lantern(root, at(row, s*13.5, 1, -2));
		}
		plaque(root, at(face, 0, 13.45, -13), 9, 3.5, "銅 雀 臺");
	}
	piece(root, at(base, 0, 34, 0), 16, 9, 16, red, mat.Wood);
	roof(root, at(base, 0, 17, 0), 35, 35, 4);
	roof(root, at(base, 0, 28, 0), 31, 31, 4);
	roof(root, at(base, 0, 39, 0), 25, 25, 7);
	for (const i of [0,1,2]) piece(root, at(base, 0, 47+i*1.4, 0), 3-i, 2, 3-i, gold, mat.Metal).Shape = Enum.PartType.Ball;
}

function oval(root: Instance, cf: CFrame, x: number, y: number, z: number, shade: Color3) {
	const mesh = new Instance("SpecialMesh");
	mesh.MeshType = Enum.MeshType.Sphere;
	const part = piece(root, cf, x, y, z, shade);
	mesh.Parent = part;
	return part;
}

function tree(root: Instance, cf: CFrame, size: number, pink: boolean, existing = false) {
	const trunk = cf.mul(CFrame.Angles(0, 0, 0.13));
	if (!existing) piece(root, at(trunk, 0, size*0.44, 0), 1.4, size, 1.5, timber, mat.Wood);
	for (const s of sides) {
		const branch = at(cf, s*size*0.22, size*0.69, 0).mul(CFrame.Angles(0,0,-s*0.87));
		piece(root, branch, 1, size*0.64, 1, timber, mat.Wood);
	}
	for (let i = 0; i < 6; i++) {
		const angle = i * 2.4;
		const r = i === 0 ? 0 : size*0.51;
		const shade = pink ? rgb(211, 88, 122).Lerp(rgb(255, 208, 198), 1-i/6)
			: rgb(34, 104, 86).Lerp(rgb(156, 199, 85), 1-i/6);
		const pos = at(cf, r*math.cos(angle), size*(1.24-i*0.062), r*math.sin(angle));
		oval(root, pos.mul(turn(137*i)), size*1.04, size*0.52, size*0.89, shade);
	}
}

function gate(root: Instance, cf: CFrame) {
	roof(root, at(cf,0,14,0), 30, 9, 2.5);
	for (const s of sides) {
		for (const h of [1.1, 10.6]) piece(root, at(cf, s*9.5,h,0), 3.7, h === 1.1 ? 2 : 0.55, 3.7, h === 1.1 ? stone : gold, mat.Slate);
		lantern(root, at(cf,s*12,11,0));
		piece(root, at(cf,s*9.5,12.5,-1.6), 1.6,1.6,0.36,gold).Shape = Enum.PartType.Ball;
	}
	piece(root, at(cf,0,11.25,0), 23,0.33,3.3,gold);
}

export function decorateStand(root: Instance, cf: CFrame) {
	piece(root, at(cf,0,0.74,0),9,0.86,7,tile,mat.Slate);
	piece(root, at(cf,0,2.7,0),8.5,0.38,6.5,gold);
	piece(root, at(cf,0,1.88,-3.1).mul(CFrame.Angles(0,0,math.pi/4)),1,1,0.3,gold);
}

function avenue(root: Instance, index: number) {
	const cf = plotCFrame(index);
	const entry = at(cf,0,0,-PLOT_DEPTH/2);
	gate(root, entry);
	const length = entry.Position.Magnitude - MARKET_RADIUS;
	for (const s of sides) {
		piece(root, at(entry,s*(ROAD_WIDTH/2+0.5),0.34,-length/2),1,0.44,length,stone,mat.Cobblestone);
		piece(root, at(cf,s*(PLOT_WIDTH/2-1),0.32,0),2,0.16,PLOT_DEPTH,stone,mat.Slate);
		piece(root, at(cf,0,0.32,s*39),68,0.16,2,stone,mat.Slate);
		for (const h of [0.6, 1.2, 1.8]) {
			piece(root, at(entry,s*22,0.28,h*0.7),25,0.3,0.33,ivory);
		}
		const post = at(entry,s*7.5,0,-length+6);
		piece(root, at(post,0,2.9,0),0.55,5.8,0.55,timber,mat.Wood);
		piece(root, at(post,0,0.95,0),1.45,1.9,1.45,stone,mat.Slate);
		piece(root, at(post,0,5.3,0),1.36,1.92,1.36,paper,mat.Neon);
		piece(root, at(post,0,6.4,0),2.15,0.5,2.15,tile);
		piece(root, at(post,0,6.88,0),0.84,0.48,0.84,gold);
	}
	for (const x of [-20,0,20]) decorateStand(root, at(cf,x,0,8));
	piece(root,at(cf,0,0.35,-17),10,0.14,42,red,mat.Fabric);
	for (const s of sides) piece(root,at(cf,s*4.45,0.44,-17),0.22,0.06,42,gold);
	// Open gallery behind the stands. Players can still enter from every side.
	const hall = at(cf,0,0,29);
	roof(root,at(hall,0,11,0),42,13,3.2);
	for (const x of [-17,-9,9,17]) {
		piece(root,at(hall,x,5,0),1.25,10,1.25,red,mat.Wood);
		piece(root,at(hall,x,1,0),1.8,1.5,1.8,stone,mat.Slate);
		lantern(root,at(hall,x,8,-3));
	}
	for (const s of sides) {
		const wall = at(entry,s*23,0,0);
		piece(root,at(wall,0,1,0),23,1.6,1.6,stone,mat.Cobblestone);
		piece(root,at(wall,0,2,0),23,0.42,2,ivory,mat.Limestone);
		piece(root,at(wall,0,3.65,0),23,0.45,0.55,red,mat.Wood);
		for (const x of [-11,0,11]) {
			piece(root,at(wall,x,3,0),0.86,2.5,0.86,timber,mat.Wood);
			piece(root,at(wall,x,4.36,0),1.1,0.4,1.1,gold);
		}
		// The tree on the tower's side stands further out, so it does not hide the arrow tower.
		tree(root,at(cf,s < 0 ? -33 : 28,0,s < 0 ? -15 : -23),10,index%2 === 0);
	}
	const garden = new CFrame(polarAt(98,index*30+15));
	tree(root, garden, 12+index%3, index%3 !== 1);
	tree(root, at(garden,10,0,5), 8, false);
	for (let i = 0; i < 7; i++) {
		const rock = at(garden,9*math.cos(i),0.18,8*math.sin(i)).mul(turn(57*i));
		piece(root, rock,6,2+i%3,5,i%3 === 0 ? stone : rgb(77,141,76),i%3 === 0 ? mat.Rock : mat.Grass).Shape = Enum.PartType.Ball;
	}
	// Leave the landmark approaches and river bank clear.
	for (let j = 0; j < 4; j++) {
		if ((index % 4 === 2 && j < 2) || (index % 4 === 1 && j >= 2)) continue;
		const pos = polarAt(238 + j%2*13, index*30+j*7.5+3);
		tree(root, new CFrame(pos), 10+(index+j)%6, pos.X < -110);
	}
}

function frontier(world: Folder, root: Instance) {
	const fort = world.FindFirstChild("XuchangGate")!;
	const wall = fort.FindFirstChild("Wall") as Part;
	const cf = at(wall.CFrame,0,-4,0);
	roof(root,at(cf,0,31,0),50,16,5);
	roof(root,at(cf,0,14,0),27,11,3);
	plaque(root,at(cf,0,11,-4.5),9,3,"許 昌");
	piece(root,at(cf,0,4,-4.1),16,8,0.4,timber,mat.WoodPlanks);
	for (const s of sides) {
		const wing = at(cf,s*16,0,0);
		piece(root,at(wing,0,24,0),10.6,8,10.6,red,mat.Wood);
		piece(root,at(wing,0,24,-5.4),7,4,0.4,ink);
		for (let j=-2; j<=2; j++) piece(root,at(wing,j*1.4,24,-5.7),0.4,4,0.4,gold);
		roof(root,at(wing,0,19,0),16,14,2);
		lantern(root,at(cf,s*9,10,-5));
		const banner = at(wing,11*s,0,-2);
		piece(root,at(banner,0,10,0),0.5,20,0.5,timber);
		piece(root,at(banner,0,19,0),7,0.55,0.55,gold);
		piece(root,at(banner,0,13,0),6,12,0.3,tile,mat.Fabric);
		plaque(root,at(banner,0,14,-0.2),4,5,"魏");
		for (let k=0;k<4;k++) oval(root,at(banner,s*4*k,0.2,k),8,3+k,7,k%2 === 0 ? stone : rgb(62,125,78));
		for (let j=0; j<4; j++) piece(root,at(cf,s*(1+j*2),4,-4.38),0.44,7.9,0.2,red);
	}
	for (const p of world.FindFirstChild("TaoyuanGrove")!.GetChildren()) {
		if (p.IsA("Part") && p.Name.sub(1,5) === "Trunk") {
			const foot = new CFrame(p.Position.X,0,p.Position.Z);
			tree(root,foot,13,true,true);
			for (let i=0;i<9;i++) {
				const drift = at(foot.mul(turn(137*i)),4+i%4,0.33,0);
				oval(root,drift,1+i%3,0.12,0.65,i%2 === 0 ? rgb(255,171,183) : rgb(239,123,146));
				if (i%3 === 0) oval(root,at(drift,-2,0.3,0),4,2,3,rgb(93,151,73));
			}
			lantern(root,new CFrame(p.Position.X+3,7,p.Position.Z));
		}
	}
	const river = (world.FindFirstChild("ChibiRiver") as Part).CFrame;
	for (let j=-7; j<=7; j++) {
		const height = 12 + 6*math.sin(j*1.8) + 3*math.cos(j);
		const cliff = at(river,-24,height/2-1,j*10);
		const tilt = CFrame.Angles(0,j*0.13,-0.13);
		piece(root,cliff.mul(tilt),11,height+2,15,rgb(154+3*j,77,53),mat.Rock);
		piece(root,at(cliff,height*0.065,height/2+1,0).mul(tilt),11.4,1.8,15.5,rgb(95,135,67),mat.Grass);
		for (const s of sides) piece(root,at(river,s*(8+6*math.sin(j)),0.34,j*10+s*3),2+j%2,0.06,0.25,rgb(154,232,220));
	}
	for (let i=0;i<44;i++) {
		const z = i*3.6-78;
		const bank = at(river,18+1.8*math.sin(i*0.7),0.1,z).mul(turn(i*31));
		oval(root,bank,5+i%4,1.4+i%3,4+i%2,i%3 === 0 ? stone : rgb(96,132,67));
		if (i%4 === 0) oval(root,at(river,-18,0,z),7,4,8,rgb(124,71,58));
	}
	for (const z of [-68,-43,39,62]) {
		const pier = at(river,14,0.56,z);
		piece(root,pier,15,0.58,6,timber,mat.WoodPlanks);
		for (const side of sides) {
			piece(root,at(pier,-6,1,side*2.8),0.64,4,0.64,timber,mat.Wood);
			piece(root,at(pier,-6,3.2,side*2.8),0.85,0.35,0.85,gold);
		}
	}
	for (const center of campPositions()) {
		const camp = new CFrame(center);
		for (const offset of [[-6,0],[5,-3],[0,6]]) {
			const tent = at(camp,offset[0],4,offset[1]);
			for (const s of sides) piece(root,at(tent,s*1.8,1,0).mul(CFrame.Angles(0,0,-s*0.58)),4.5,0.4,7,rgb(209,137,59),mat.Fabric);
			piece(root,at(tent,0,-2,-3.08),2.5,4,0.2,ink);
		}
	}
	for (const zone of WILD_ZONES) {
		const boss = new CFrame(bossCampPosition(zone.id));
		for (let i=0;i<12;i++) {
			const post = at(boss.mul(turn(i*30)),14,6,0);
			piece(root,post,1.3,0.6,1.3,gold);
			if (i%3 === 0) {
				piece(root,at(post,0,4,0),0.5,9,0.5,timber);
				piece(root,at(post,0,5,2),0.25,6,4,red,mat.Fabric);
			}
		}
	}
}

export function dressCity(world: Folder) {
	const root = new Instance("Folder");
	root.Name = "CityArt";
	tower(root);
	for (const key of ["LeaderboardBoard","AnnounceBoard"]) {
		const board = (world.FindFirstChild(key) as Part).CFrame;
		roof(root,at(board,0,4.3,0),15,5,1.4);
		plaque(root,at(board,0,0,-0.5),10,4,key === "LeaderboardBoard" ? "群 英 榜" : "城 中 告 示");
		for (const s of sides) piece(root,at(board,s*5.9,0,0),0.7,8,1,red,mat.Wood);
	}
	for (let j=0;j<48;j++) {
		const axis = turn(j*7.5);
		for (const r of [32,57,59]) piece(root,at(axis,0,0.45,r),r*0.132,0.08,r === 57 ? 1.6 : 0.45,r === 57 ? tile : gold);
		if (j%4 === 2) piece(root,at(axis,0,0.46,57).mul(turn(45)),3,0.1,3,gold);
	}
	const arena = world.FindFirstChild("ArenaEntrance")!;
	gate(root,at((arena.FindFirstChild("Lintel") as Part).CFrame,0,-12.5,0));
	for (let i=0;i<PLOT_COUNT;i++) avenue(root,i);
	frontier(world,root);
	// Keep the skyline visible even when nearby plots stream out.
	const peaks = new Instance("Model");
	peaks.Name = "Skyline";
	peaks.ModelStreamingMode = Enum.ModelStreamingMode.Persistent;
	for (let i=0;i<56;i++) {
		const h = 96 + 37*math.sin(3.7*i) + 31*math.cos(0.8*i);
		const peak = at(turn(i*360/56),0,-15,MAP_RADIUS+170+i%3*49);
		for (let j=0;j<3;j++) {
			const height = j === 0 ? h : 38+18*math.sin(i+j);
			const radius = j === 0 ? 53+22*math.sin(i) : 88;
			const slope = at(peak,28*j,height*0.2,-j*42).mul(CFrame.Angles(0,0,0.29*math.cos(i+j)));
			const shade = rgb(93,135,151).Lerp(rgb(51,109,102),j*0.38);
			// Distant backdrop: always streamed in (Persistent), so never spend shadow passes on its 168 giant spheres.
			oval(peaks,slope,radius*2,height*1.9,120,shade).CastShadow = false;
		}
	}
	peaks.Parent = root;
	root.Parent = world;
	const light = game.GetService("Lighting");
	light.ClockTime = 15.3;
	light.OutdoorAmbient = rgb(144,151,171);
	light.Ambient = rgb(110,101,114);
	light.ColorShift_Top = rgb(255,222,176);
	const mist = light.FindFirstChildOfClass("Atmosphere") ?? new Instance("Atmosphere");
	mist.Density = 0.38;
	mist.Haze = 2.5;
	mist.Color = rgb(207,227,237);
	mist.Decay = rgb(157,183,207);
	mist.Parent = light;
}

