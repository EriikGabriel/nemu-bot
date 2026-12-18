import { panelCard } from "@shared/panels.js";

export const privateMentions = { parse: [] as never[] };
export const cinemaActionsId = "cinema/actions";
export const cinemaCard = panelCard.bind(null, 0x9b2035);

export function manageOption(
	userId: string,
	action: string,
	label: string,
	emoji: string,
) {
	return {
		value: `cinema/manage/${action}/${userId}`,
		label,
		emoji: { name: emoji },
	};
}
