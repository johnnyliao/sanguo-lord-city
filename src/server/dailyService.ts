// Pays the daily login reward. The client only asks; the day, the gift and the balance are all decided here.
import { claimDaily, DAILY_REMOTE } from "shared/daily";
import { canShop, getProfile, saveProfile, updateProfile } from "./profile";

const remote = new Instance("RemoteFunction");
remote.Name = DAILY_REMOTE;

/** Returns the claimed gift's index, or undefined when nothing is due. */
remote.OnServerInvoke = (player) => {
	if (!getProfile(player) || !canShop(player)) return undefined;
	let index: number | undefined;
	updateProfile(player, (p) => { index = claimDaily(p, os.time()); });
	// Saved at once in the background: gift and day are in one record, so a crash loses both or neither.
	if (index !== undefined) task.spawn(saveProfile, player);
	return index;
};
remote.Parent = game.GetService("ReplicatedStorage");
