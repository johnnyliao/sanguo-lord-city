import { FAN_RELEASE_RADIUS, ULTIMATES, ULT_OPENING, ULT_SWORD_DELAY, ULT_SPEAR_SPEED, ULT_SPEAR_WINDUP, ULT_FAN_BURST, ULT_FAN_WAVE } from "shared/fieldCombat";
import type { LordWeapon } from "shared/net";
import { STREAK, FEATHER, SWIRL } from "./galeWind";
import { playUltimateScore } from "./armoryFx";
import { palette } from "./fieldImpact";

const run = game.GetService("RunService");
const tau = math.pi * 2;
const white = Color3.fromRGB(255,249,221);
const up = Vector3.yAxis;

// One anchored effect per cast. The server tests the same fixed origin and timing.
export function ultimateFx(kind: LordWeapon, origin: Vector3, aim: Vector3, own: boolean) {
	const cam = game.Workspace.CurrentCamera;
	if (!own && cam && cam.CFrame.Position.sub(origin).Magnitude > 150) return;
	const host = new Instance("Part");
	host.Name = "FieldUltimate_" + kind;
	host.Size = Vector3.one.mul(0.1);
	host.Anchored = true;
	host.CanCollide = host.CanQuery = host.CanTouch = host.CastShadow = false;
	host.Transparency = 1;
	host.CFrame = CFrame.lookAt(origin,origin.add(aim));
	host.Parent = game.Workspace;
	const color = palette[kind];
	const def = ULTIMATES[kind];
	const steps: ((age: number) => void)[] = [];
	function ribbon(texture = STREAK) {
		const a = new Instance("Attachment");
		const b = new Instance("Attachment");
		a.Parent = b.Parent = host;
		const beam = new Instance("Beam");
		beam.Attachment0 = a;
		beam.Attachment1 = b;
		beam.FaceCamera = true;
		beam.LightInfluence = 0;
		beam.LightEmission = 0.57;
		beam.Brightness = 2;
		beam.Color = new ColorSequence(color, white);
		beam.Texture = texture;
		beam.TextureMode = Enum.TextureMode.Stretch;
		beam.TextureSpeed = 0;
		beam.Segments = 12;
		beam.Enabled = false;
		beam.Parent = host;
		return (from: Vector3, to: Vector3, width: number, curve = 0, tangentA = up, tangentB = up) => {
			beam.Enabled = width > 0.01;
			if (!beam.Enabled) return;
			a.Position = from;
			b.Position = to;
			a.Axis = tangentA;
			b.Axis = tangentB;
			beam.CurveSize0 = beam.CurveSize1 = curve;
			beam.Width0 = width * 0.28;
			beam.Width1 = width;
		};
	}
	const polar = (a: number, r: number, h: number) => new Vector3(math.cos(a)*r,h,math.sin(a)*r);
	function arc(offset: number, radius: number, height: number, tilt: number, width: number, spin: number, begin: number, duration: number) {
		const draw = ribbon();
		steps.push((age) => {
			const t = math.clamp((age-begin)/duration,0,1);
			const angle = offset + t * spin;
			const r = radius * (kind === "fan" ? math.clamp((age-begin)/ULT_FAN_WAVE,0,1) : 1 - (1-t)**3);
			const h = height;
			draw(polar(angle,r,h-tilt),polar(angle+math.pi/2,r,h+tilt),width*math.sin(math.pi*t)**0.5,
				r*0.5523,polar(angle+math.pi/2,1,0),polar(angle+math.pi,1,0));
		});
	}
	function burst(at: number, center: Vector3, texture: string) {
		const p = new Instance("ParticleEmitter");
		const a = new Instance("Attachment");
		a.Position = center;
		a.Parent = host;
		p.Texture = texture;
		p.Rate = 0;
		p.Lifetime = new NumberRange(0.26,0.52);
		p.Speed = new NumberRange(12,29);
		p.Drag = 3;
		p.SpreadAngle = new Vector2(105,105);
		p.Rotation = new NumberRange(0,360);
		p.RotSpeed = new NumberRange(-210,210);
		const wind = kind === "fan";
		p.Size = new NumberSequence(wind ? 1.65 : 0.58, 0);
		p.Transparency = new NumberSequence(0.22, 1);
		p.Orientation = Enum.ParticleOrientation.VelocityParallel;
		p.Color = new ColorSequence(white,color);
		p.LightEmission = 0.34;
		p.LightInfluence = 0;
		p.Parent = a;
		task.delay(at, () => { if (host.Parent) p.Emit(wind ? 20 : 11); });
	}
	// Keep the authored surface maps, but never clone joints or gameplay scripts.
	function summon(template: string, scale: number) {
		const model = game.GetService("ReplicatedStorage").FindFirstChild("LookMeshes")?.FindFirstChild(template);
		const pieces: { part: BasePart; offset: CFrame }[] = [];
		if (model?.IsA("Model")) {
			for (const source of model.GetDescendants()) {
				if (!source.IsA("BasePart")) continue;
				const part = source.Clone();
				for (const child of part.GetChildren()) {
					if (!child.IsA("SurfaceAppearance") && !child.IsA("SpecialMesh")) child.Destroy();
				}
				part.Anchored = true;
				part.CanCollide = part.CanTouch = part.CanQuery = part.CastShadow = false;
				const wide = template === "lightning_weapon" ? 1.65 : 1;
				part.Size = source.Size.mul(new Vector3(wide,1,wide)).mul(scale);
				part.Transparency = 1;
				part.Parent = host;
				const cf = model.GetPivot().ToObjectSpace(source.CFrame);
				pieces.push({part, offset: new CFrame(cf.Position.mul(new Vector3(wide,1,wide)).mul(scale)).mul(cf.Rotation)});
			}
		}
		return (pivot: CFrame, fade: number) => {
			const base = host.CFrame.mul(pivot);
			for (const piece of pieces) {
				piece.part.CFrame = base.mul(piece.offset);
				piece.part.Transparency = fade;
			}
		};
	}
	function fracture(center: Vector3, at: number, index: number) {
		const rock = new Instance("Part");
		rock.Name = "Ejecta";
		rock.Anchored = true;
		rock.CanCollide = rock.CanTouch = rock.CanQuery = rock.CastShadow = false;
		rock.Material = Enum.Material.Slate;
		rock.Color = Color3.fromRGB(58,57,74);
		rock.Transparency = 1;
		rock.Parent = host;
		const a = index * 2.4;
		const size = 0.45 + index%3 * 0.18;
		steps.push((age) => {
			const t = math.clamp((age-at)/0.48,0,1);
			if (t <= 0 || t >= 1) { rock.Transparency = 1; return; }
			rock.Transparency = t*t;
			rock.Size = new Vector3(1.4,0.76,1).mul(size*(1-t*0.8));
			const offset = polar(a,1+t*4, t*(1-t)*(10+index%4*3));
			rock.CFrame = host.CFrame.mul(new CFrame(center.add(offset))).mul(CFrame.Angles(a,t*7,t*4));
		});
	}
	if (own) playUltimateScore(kind);
	if (kind === "sword") {
		// Two opposing sweeps followed by a crown of descending blades.
		for (let i=0; i<8; i++) {
			const a = tau*i/8;
			const second = i>=4;
			arc(a,def.radius,second ? -0.6 : 0,second ? -2 : 1.7,second ? 4 : 2.4,second ? -5 : 5,
				(second ? ULT_SWORD_DELAY : ULT_OPENING)-0.16,0.38);
			const blade = ribbon("");
			const guard = ribbon("");
			const glow = ribbon();
			steps.push((age) => {
				const t = math.clamp((age-0.22)/0.26,0,1);
				const tip = polar(a,def.radius*0.79,9-11*t*t);
				const fade = math.clamp((0.78-age)*5,0,t);
				const hilt = tip.add(up.mul(5));
				const cross = polar(a+math.pi/2,1.05,0);
				glow(tip,hilt,2.5*fade);
				blade(tip,hilt,0.56*fade);
				guard(hilt.sub(cross),hilt.add(cross),0.32*fade);
			});
			burst(ULT_SWORD_DELAY,polar(a,def.radius*0.79,-2),STREAK);
		}
	} else if (kind === "spear") {
		// Align the descent of each lion spear to the server's advancing strike.
		for (let i=1; i<=5; i++) {
			const z = def.length*i/5;
			const at = ULT_SPEAR_WINDUP+z/ULT_SPEAR_SPEED;
			const base = new Vector3(0,-2.8,-z);
			const side = i%2 === 0 ? -1 : 1;
			const scale = i===5 ? 1.78 : 1.23;
			const place = summon("lightning_weapon",scale);
			const shaft = ribbon();
			const trail = ribbon();
			const spark = ribbon("");
			const rot = CFrame.Angles(0.29,0,math.pi+side*0.29).mul(CFrame.Angles(0,1.1,0));
			const axis = rot.UpVector.mul(-1);
			steps.push((age) => {
				const t = math.clamp(1+(age-at)/0.31,0,1);
				const exit = math.clamp((age-at-0.28)/0.3,0,1);
				const tip = base.add(axis.mul(19*(1-t*t*t)-1.25-exit*3));
				const fade = math.max(1-t*2,exit);
				place(new CFrame(tip.add(axis.mul(scale*8.45))).mul(rot),fade);
				shaft(tip,tip.add(axis.mul(14)),(1-fade)*3.4);
				trail(base,base.add(new Vector3(0,0,5)),age<at ? 0 : 3.8*math.clamp(1-(age-at)/0.5,0,1));
				spark(tip,tip.add(axis.mul(6)),(1-fade)*0.65);
			});
			for (let j=0; j<4; j++) {
				const ring = ribbon();
				const a = j*tau/4;
				steps.push((age) => {
					const t = math.clamp((age-at)/0.34,0,1);
					const r = 3.8*math.sqrt(t);
					ring(base.add(polar(a,r,0.2)),base.add(polar(a+tau/4,r,0.35)),2.65*math.sin(t*math.pi),
						r*0.5523,polar(a+tau/4,1,0),polar(a+math.pi,1,0));
				});
				fracture(base,at,j+i);
			}
			let start = base;
			for (let j=1; j<=7; j++) {
				const from = start;
				const to = base.add(axis.mul(j*2.8)).add(polar(j*2.3+i,2.1,0));
				const bolt = ribbon("");
				steps.push((age) => bolt(from,to,age < at-0.05 ? 0 : 0.64*math.clamp(1-(age-at)/0.44,0,1)));
				start = to;
			}
			burst(at,base,STREAK);
		}
	} else {
		// A folded crown opens behind the combatants, then folds into the vortex.
		for (let i=-4; i<=4; i++) {
			const place = summon("gale_weapon",1.9-0.11*math.abs(i));
			const glow = ribbon();
			steps.push((age) => {
				const opening = math.clamp((age-math.abs(i)*0.026)/0.41,0,1);
				const release = math.clamp((age-ULT_FAN_BURST)/0.33,0,1);
				const spread = (1-(1-opening)**3);
				const a = -i*0.37*spread;
				const center = new Vector3(0,0.5+release*4,-4.8);
				const cf = new CFrame(center).mul(CFrame.Angles(0,0,a)).mul(new CFrame(0,7.2*spread+release*4,math.abs(i)*0.48));
				const fade = math.max(1-spread,release);
				place(cf,fade);
				const tip = cf.Position.add(cf.UpVector.mul(3.8));
				glow(center,tip,(1-fade)*2);
			});
		}
		for (let i=0; i<16; i++) {
			const a = tau*i/16;
			const funnel = ribbon();
			const plume = ribbon(FEATHER);
			steps.push((age) => {
				const t = math.clamp(age/ULT_FAN_BURST,0,1);
				const k = math.clamp((age-ULT_FAN_BURST)/0.48,0,1);
				const turn = a+age*8;
				const r = def.radius*(1-0.78*t)+k*12;
				const top = 3+i%4*2;
				const width = math.min(t*4,1)*(1-k);
				funnel(polar(turn,r,-2.65),polar(turn+2,r+3,top),width*2.1,
					r+1,polar(turn+math.pi/2,1,0),polar(turn+2+math.pi/2,1,0));
				const pos = polar(turn,r+2,top*t-2+k*6);
				plume(pos,pos.add(polar(turn+1,3,2)),width*2.5);
			});
			if (i%2===0) arc(a,FAN_RELEASE_RADIUS,-1,0.8,3.6,3,ULT_FAN_BURST,ULT_FAN_WAVE*2.6);
		}
		burst(ULT_FAN_BURST,Vector3.zero,FEATHER);
		burst(ULT_FAN_BURST,Vector3.zero,SWIRL);
	}
	const start = os.clock();
	const conn = run.RenderStepped.Connect(() => {
		const age = os.clock()-start;
		if (!host.Parent || age >= 1.24) {
			conn.Disconnect();
			host.Destroy();
			return;
		}
		for (const step of steps) step(age);
	});
}
