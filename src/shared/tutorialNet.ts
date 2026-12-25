// Remotes of the first-minute tutorial. The server owns the state machine (faction -> trial -> choose -> recruit -> city) and validates every
// choice; the client only draws the screen of the phase it is told and sends the player's choices.
import { ARMORY_KINDS } from "shared/armory";
import type { Country, LordWeapon } from "shared/net";
const ReplicatedStorage = game.GetService("ReplicatedStorage");
const RunService = game.GetService("RunService");

export const TUTORIAL_NET_FOLDER = "TutorialNet";

export type TutorialPhase = "faction" | "trial" | "choose" | "recruit" | "cityPrompt" | "city";

/** Server -> client: what to show now. */
export const ADVISORS = {
	shu: { id: "zhugeliang", name: "諸葛亮" },
	wei: { id: "simayi", name: "司馬懿" },
	wu: { id: "zhouyu", name: "周瑜" },
};

/** The red-tier weapon being tried. It exists only on the server for the length of the tutorial and is never saved. */
export interface TrialState {
	weapon: LordWeapon;
	/** Armory id of the weapon in hand (red tier). */
	arm: string;
	/** Whether an ordinary attack / the ultimate of this weapon has hit an enemy. */
	attack: boolean;
	ultimate: boolean;
	/** Back from the choose screen: nothing moves on by itself, the client shows a button that sends OpenChoice. */
	retry: boolean;
}

export const TRIAL_TIER = 4;
export function trialArmId(weapon: LordWeapon): string {
	return weapon + "_" + TRIAL_TIER;
}

/** The next weapon to try, in armory order; undefined when all three are done. */
export function nextTrial(done: readonly LordWeapon[]): LordWeapon | undefined {
	return ARMORY_KINDS.find((kind) => !done.includes(kind));
}

export interface TutorialState {
	/** trial: the weapon in hand and what is left to do with it. */
	trial?: TrialState;
	/** trial / choose: weapons already tried (attack and ultimate have both hit). */
	done?: LordWeapon[];
	plot?: number; // 1-based, only after returning to the world
	phase: TutorialPhase;
	country?: Country;
	weapon?: LordWeapon;
	/** recruit / cityPrompt / city: the player's first (本命) general. */
	charId?: string;
}

export interface TutorialRemotes {
	Ready: RemoteEvent; // client -> server: () the UI is built, send the current state
	PickFaction: RemoteEvent; // client -> server: (country: "shu" | "wei" | "wu")
	TryWeapon: RemoteEvent; // client -> server: (weapon) choose screen only: try this one again
	OpenChoice: RemoteEvent; // client -> server: () back to the choose screen, once all three are done
	ConfirmWeapon: RemoteEvent; // client -> server: (weapon: "sword" | "spear" | "fan") choose screen only: saves the starter weapon
	CityGo: RemoteEvent; // client -> server: () teleport to the city
	Guide: RemoteEvent; // server -> client: successful travel or bandit payout
	State: RemoteEvent; // server -> client: (state: TutorialState)
}

const NAMES = ["Ready", "PickFaction", "TryWeapon", "OpenChoice", "ConfirmWeapon", "CityGo", "State", "Guide"] as const;

export function isCountry(v: unknown): v is Country {
	return v === "shu" || v === "wei" || v === "wu";
}

export function isLordWeapon(v: unknown): v is LordWeapon {
	return v === "sword" || v === "spear" || v === "fan";
}

export function getTutorialRemotes(): TutorialRemotes {
	const server = RunService.IsServer();
	let folder = ReplicatedStorage.FindFirstChild(TUTORIAL_NET_FOLDER) as Folder | undefined;
	if (server) {
		if (!folder) {
			folder = new Instance("Folder");
			folder.Name = TUTORIAL_NET_FOLDER;
			folder.Parent = ReplicatedStorage;
		}
		for (const name of NAMES) {
			if (!folder.FindFirstChild(name)) {
				const r = new Instance("RemoteEvent");
				r.Name = name;
				r.Parent = folder;
			}
		}
	} else {
		folder = ReplicatedStorage.WaitForChild(TUTORIAL_NET_FOLDER) as Folder;
	}
	const get = (n: string): RemoteEvent => (server ? folder!.FindFirstChild(n) : folder!.WaitForChild(n)) as RemoteEvent;
	return { Ready: get("Ready"), PickFaction: get("PickFaction"), TryWeapon: get("TryWeapon"), OpenChoice: get("OpenChoice"), ConfirmWeapon: get("ConfirmWeapon"), CityGo: get("CityGo"), State: get("State"), Guide: get("Guide") };
}
