import type {
	ButtonInteraction, Guild, ModalSubmitInteraction, StringSelectMenuInteraction,
} from "discord.js";

export interface FestivityAction {
	interaction: ButtonInteraction | ModalSubmitInteraction | StringSelectMenuInteraction;
	guild: Guild;
	owner: string;
	control: string;
	action: string;
	argument: string;
	viaMenu: boolean;
}
