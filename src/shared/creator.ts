// The experience's owner. Read from the engine (game.CreatorId / CreatorType), so no account id lives in the repo and a
// client cannot claim to be the owner. A user-owned place: that user. A group-owned place: the group's owner (rank 255).
// An unpublished local file has CreatorId 0, so nobody is the creator there.
export function isCreator(player: Player): boolean {
	if (game.CreatorId === 0) return false;
	if (game.CreatorType === Enum.CreatorType.User) return player.UserId === game.CreatorId;
	if (game.CreatorType === Enum.CreatorType.Group) {
		const [ok, rank] = pcall(() => player.GetRankInGroup(game.CreatorId));
		return ok && rank === 255;
	}
	return false;
}
