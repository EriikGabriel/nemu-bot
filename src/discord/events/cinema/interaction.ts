import type {
	ButtonInteraction, Guild, InteractionEditReplyOptions, ModalSubmitInteraction, StringSelectMenuInteraction,
} from "discord.js";

export interface CinemaAction {
	interaction: ButtonInteraction | StringSelectMenuInteraction | ModalSubmitInteraction;
	guild: Guild;
	action: string;
	args: string[];
	actionControl: boolean;
	isOrganizer: boolean;
	requireUser(id: string): void;
	requireOrganizer(): void;
	respond(payload: string | InteractionEditReplyOptions): Promise<void>;
}
