import { finishCinemaPoll, latestCinemaPoll, openCinemaPoll } from "@features/cinema/polls.js";
import { publishCinemaPoll } from "@features/cinema/publication.js";
import { cinemaPanel } from "@features/cinema/ui/panel.js";
import { chooseView, endConfirmation, openConfirmation } from "@features/cinema/ui/polls.js";
import { batchRemovalView, selectionView } from "@features/cinema/ui/selection.js";
import type { CinemaAction } from "./interaction.js";

export async function handlePollAction({ interaction, guild, action, args, actionControl, requireUser, requireOrganizer, respond }: CinemaAction) {
	if (action === "open" && interaction.isModalSubmit()) {
		requireUser(args[0]);
		requireOrganizer();
		await respond(
			await openConfirmation(
				guild.id,
				interaction.user.id,
				interaction.fields.getTextInputValue("duration"),
				interaction.fields.fields.has("session")
					? interaction.fields.getTextInputValue("session")
					: `${interaction.fields.getTextInputValue("session_date").trim()} ${interaction.fields.getTextInputValue("session_time").trim()}`,
			),
		);
	} else if (action === "publish" && interaction.isButton()) {
		requireUser(args[0]);
		requireOrganizer();
		if (!Number.isFinite(Number(args[4])) || Number(args[4]) < Date.now())
			throw new Error(
				"Esta prévia expirou. Prepare a votação novamente pelo painel.",
			);
		const session = new Date(Number(args[2]));
		if (!Number.isFinite(session.getTime()))
			throw new Error("Data inválida. Prepare a votação novamente.");
		const poll = await openCinemaPoll(
			guild,
			Number(args[1]),
			session,
			args[3],
		);
		await publishCinemaPoll(guild, poll.id);
		await respond(
			"🍿 **As cortinas estão abertas!**\nA votação foi publicada no cinema. Os membros já podem escolher o filme pelo menu e indicar títulos para sessões futuras pelo botão do cartaz.",
		);
	} else if (action === "end" && interaction.isButton()) {
		requireUser(args[0]);
		requireOrganizer();
		if (!["close", "cancel"].includes(args[2]))
			throw new Error("Ação inválida.");
		const latest = await latestCinemaPoll(guild.id);
		if (latest?.id !== args[1])
			throw new Error(
				"A votação mudou. Abra o painel novamente antes de confirmar.",
			);
		const result = await finishCinemaPoll(
			guild.id,
			args[1],
			undefined,
			args[2] === "cancel",
		);
		await publishCinemaPoll(guild, args[1]);
		await respond(
			result.status === "TIE" || result.status === "NO_VOTES"
				? await chooseView(guild.id, interaction.user.id)
				: "Cartaz atualizado. A votação foi encerrada.",
		);
	} else if (action === "choose" && interaction.isStringSelectMenu()) {
		requireUser(args[0]);
		requireOrganizer();
		const latest = await latestCinemaPoll(guild.id);
		if (latest?.id !== args[1])
			throw new Error(
				"Esta votação não é mais a atual. Abra o painel novamente.",
			);
		await finishCinemaPoll(
			guild.id,
			args[1],
			Number(interaction.values[0]),
		);
		await publishCinemaPoll(guild, args[1]);
		await respond(
			"🎬 **O filme da sessão foi escolhido!**\nO cartaz do vencedor já está fixado no cinema.",
		);
	} else if (action === "manage" && actionControl) {
		requireUser(args[1]);
		requireOrganizer();

		switch (args[0]) {
			case "selection":
				await respond(await selectionView(guild.id, interaction.user.id));
				break;
			case "batch-remove":
				await respond(
					await batchRemovalView(guild.id, interaction.user.id),
				);
				break;
			case "status":
				await respond(await cinemaPanel(guild.id, interaction.user.id));
				break;
			case "choose":
				await respond(await chooseView(guild.id, interaction.user.id));
				break;
			case "close":
			case "cancel":
				await respond(
					await endConfirmation(guild.id, interaction.user.id, args[0]),
				);
				break;
			case "sync": {
				const poll = await latestCinemaPoll(guild.id);
				if (!poll)
					throw new Error(
						"Nenhuma votação publicada ainda. Prepare a primeira pelo painel.",
					);
				await publishCinemaPoll(guild, poll.id);
				await respond(
					"Cartaz sincronizado. A situação atual também aparece em /cinema panel.",
				);
				break;
			}
			default:
				throw new Error(
					"Controle inválido. Abra /cinema panel para continuar.",
				);
		}
	} else return false;

	return true;
}
