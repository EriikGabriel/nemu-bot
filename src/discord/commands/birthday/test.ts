import {
	announceBirthdays,
	birthdayDate,
} from "@features/birthday/birthdayAnnounce.js";
import { canManage } from "@shared/commandAccess.js";
import { ApplicationCommandOptionType } from "discord.js";
import { command } from "./command.js";

command.subcommand({
	name: "test",
	description:
		"Envia um anúncio de teste no canal de aniversários configurado — Apenas administradores",
	options: [
		{
			name: "day",
			description: "Dia a simular (padrão: hoje em São Paulo)",
			type: ApplicationCommandOptionType.Integer,
			minValue: 1,
			maxValue: 31,
		},
		{
			name: "month",
			description: "Mês a simular (padrão: mês atual em São Paulo)",
			type: ApplicationCommandOptionType.Integer,
			minValue: 1,
			maxValue: 12,
		},
	],
	async run(interaction) {
		if (!canManage(interaction, "config")) {
			await interaction.reply({
				content:
					"Somente administradores e moderadores podem gerenciar aniversários.",
				flags: ["Ephemeral"],
			});
			return;
		}

		await interaction.deferReply({ flags: ["Ephemeral"] });
		const today = birthdayDate();
		const day = interaction.options.getInteger("day") ?? today.day;
		const month = interaction.options.getInteger("month") ?? today.month;

		if (new Date(Date.UTC(2024, month - 1, day)).getUTCMonth() !== month - 1) {
			await interaction.editReply(
				"Data inválida. Informe um dia que exista no mês selecionado.",
			);
			return;
		}

		try {
			const count = await announceBirthdays(
				interaction.client,
				interaction.guildId!,
				day,
				month,
				true,
			);
			await interaction.editReply(
				count
					? `Teste enviado para ${count} aniversariante(s) de ${day}/${month}, sem notificações de menção.`
					: `Nenhum aniversário de membro deste servidor cadastrado para ${day}/${month}. Cadastre com /birthday set e repita o teste.`,
			);
		} catch (error) {
			console.error("Erro no teste de aniversários:", error);
			await interaction.editReply(
				"Não foi possível enviar o teste. Configure /birthday channel e confira se o bot pode visualizar e enviar mensagens nesse canal; consulte os logs para detalhes.",
			);
		}
	},
});
