// The "收服！" recruit card: portrait, name, one line and the title that pops in. The tutorial recruit moment and the
// wild general recruit panel (recruitShow.client.ts) both draw it; the buttons and effects are each screen's own.
import { RAW_CHARACTERS } from "shared/combat/data";
import { factionColor } from "shared/factionColor";
import { mutationDef } from "shared/mutationRules";
import type { Country } from "shared/net";
import { PORTRAIT } from "./artIds";
import { picture } from "./artUi";
import { BLACK, frame, GOLD, text } from "./ui";

const TweenService = game.GetService("TweenService");

const CARD = Color3.fromRGB(34, 30, 40);

function stroke(parent: Instance, color: Color3, thickness: number): UIStroke {
	const s = new Instance("UIStroke");
	s.Color = color;
	s.Thickness = thickness;
	s.ApplyStrokeMode = Enum.ApplyStrokeMode.Border;
	s.Parent = parent;
	return s;
}

function round(f: GuiObject, r = 0.06): void {
	const c = new Instance("UICorner");
	c.CornerRadius = new UDim(r, 0);
	c.Parent = f;
}

/** A transparent full-screen frame to build a panel in. */
export function panelRoot(parent: Instance): Frame {
	return frame(parent, UDim2.fromScale(1, 1), UDim2.fromScale(0, 0), BLACK, 1);
}

/**
 * Adds the recruit card (portrait, name, `line`) and the popping 收服！ title to `root`. mutationId (optional, wild recruits):
 * the name is shown with that version's name, in the version's colour ("黃金 趙雲").
 */
export function buildRecruitCard(root: Frame, charId: string, country: Country, line: string, mutationId?: string): void {
	const color = factionColor(country);
	const def = RAW_CHARACTERS.find((d) => d.id === charId);
	const card = frame(root, UDim2.fromScale(mutationId ? 0.38 : 0.3, 0.62), UDim2.fromScale(mutationId ? 0.31 : 0.35, 0.18), CARD, 0);
	card.Name = "RecruitCard";
	round(card);
	stroke(card, color, 8);
	const portrait = PORTRAIT[charId];
	if (portrait !== undefined) {
		const art = picture(card, portrait, UDim2.fromScale(0.9, 0.62), UDim2.fromScale(0.05, 0.03));
		art.ZIndex = card.ZIndex + 1;
	}
	const version = mutationId !== undefined ? mutationDef(mutationId) : undefined;
	const shownName = version !== undefined && version.id !== "normal" ? `${version.name} ${def?.name ?? charId}` : (def?.name ?? charId);
	const nameLabel = text(card, shownName, UDim2.fromScale(0.7, 0.14), UDim2.fromScale(0.15, 0.66));
	const badge = version?.badge;
	if (badge !== undefined) {
		const accent = Color3.fromRGB(badge[0], badge[1], badge[2]);
		nameLabel.TextColor3 = accent;
		// A thin inner frame line in the version's colour that breathes slowly: the card of a mutated general stands out, subtly.
		const inner = frame(card, UDim2.fromScale(0.96, 0.97), UDim2.fromScale(0.02, 0.015), BLACK, 1);
		inner.Name = "VersionFrame";
		round(inner, 0.05);
		const line = stroke(inner, accent, 2);
		line.Transparency = 0.55;
		TweenService.Create(line, new TweenInfo(1.4, Enum.EasingStyle.Sine, Enum.EasingDirection.InOut, -1, true), { Transparency: 0.1 }).Play();
	}
	const lineLabel = text(card, line, UDim2.fromScale(0.9, 0.13), UDim2.fromScale(0.05, 0.82));
	lineLabel.TextColor3 = Color3.fromRGB(235, 225, 200);
	// Phones: about 10% smaller and a little higher, clear of the card's frame.
	const phone = (game.GetService("Workspace").CurrentCamera as Camera).ViewportSize.Y < 440;
	const title = text(root, "收服！", UDim2.fromScale(phone ? 0.45 : 0.5, phone ? 0.18 : 0.22), UDim2.fromScale(phone ? 0.275 : 0.25, phone ? -0.015 : -0.02));
	title.TextColor3 = GOLD;
	title.Name = "RecruitTitle";
	const pop = new Instance("UIScale");
	pop.Scale = 0.2;
	pop.Parent = title;
	TweenService.Create(pop, new TweenInfo(0.45, Enum.EasingStyle.Back, Enum.EasingDirection.Out), { Scale: 1 }).Play();
}
