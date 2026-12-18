import { panelCard } from "@shared/panels.js";
import {
	MessageFlags,
	ApplicationCommandOptionType as Option,
	PermissionFlagsBits,
} from "discord.js";
import { createCommand } from "#base";
import { prisma } from "#database";

export const nemu = createCommand({
	name: "nemu",
	description: "Consulte e gerencie os Nemu Points",
	dmPermission: false,
});

const points = nemu.group({
	name: "points",
	description: "Saldo de Nemu Points neste servidor",
});

const format = new Intl.NumberFormat("pt-BR");
const pageSize = 15;
const ephemeral = MessageFlags.Ephemeral;

points.subcommand({
	name: "view",
	description: "Veja seu saldo de Nemu Points e o ranking do servidor",
	options: [
		{
			name: "página",
			description: "Página do ranking",
			type: Option.Integer,
			minValue: 1,
		},
		{
			name: "usuário",
			description: "Veja também o saldo de outro membro",
			type: Option.User,
		},
	],
	async run(interaction) {
		const guildId = interaction.guildId;
		if (!guildId) {
			await interaction.reply({
				content: "Use este comando em um servidor.",
				flags: ephemeral,
			});
			return;
		}
		const user = interaction.options.getUser("usuário") ?? interaction.user;
		const requestedPage = interaction.options.getInteger("página") ?? 1;
		await interaction.deferReply({ flags: ephemeral });
		try {
			const { balances, ranking, page, pages } = await prisma.$transaction(
				async (transaction) => {
					const where = { guildId, earned: { gt: 0n } };
					const count = await transaction.nemuPointsBalance.count({ where });
					const pages = Math.max(1, Math.ceil(count / pageSize));
					const page = Math.min(requestedPage, pages);
					const ranking = await transaction.nemuPointsBalance.findMany({
						where,
						orderBy: [{ earned: "desc" }, { userId: "asc" }],
						skip: (page - 1) * pageSize,
						take: pageSize,
						select: { userId: true, earned: true },
					});
					const balances = await transaction.nemuPointsBalance.findMany({
						where: { guildId, userId: { in: [interaction.user.id, user.id] } },
						select: { userId: true, balance: true, earned: true },
					});
					return { balances, ranking, page, pages };
				},
				{ isolationLevel: "RepeatableRead" },
			);
			const balance = (userId: string) =>
				format.format(
					balances.find((row) => row.userId === userId)?.balance ?? 0n,
				);
			const earned =
				balances.find((row) => row.userId === interaction.user.id)?.earned ??
				0n;
			const rows = ranking.map(
				({ userId, earned }, index) =>
					`**${(page - 1) * pageSize + index + 1}.** <@${userId}> · **${format.format(earned)}**`,
			);
			await interaction.editReply(
				panelCard(
					0x8c76e8,
					"Nemu Points",
					[
						`**Seu saldo** · ${balance(interaction.user.id)} Nemu Points`,
						`**Total conquistado** · ${format.format(earned)} Nemu Points`,
						user.id !== interaction.user.id &&
							`**Saldo de** <@${user.id}> · ${balance(user.id)} Nemu Points`,
						"### Ranking do servidor · Total conquistado",
						rows.length
							? rows.join("\n")
							: "Ainda ninguém conquistou Nemu Points.",
						pages > 1 &&
							`-# Página ${page} de ${pages}. Use a opção página para navegar.`,
						"-# Veja o que pode resgatar em /nemu shop view.",
					]
						.filter(Boolean)
						.join("\n"),
				),
			);
		} catch (error) {
			console.error("[Nemu Points] Falha na consulta", guildId, error);
			await interaction.editReply(
				"Não consegui consultar os Nemu Points agora.",
			);
		}
	},
});

points.subcommand({
	name: "set",
	description:
		"Defina o saldo de Nemu Points de um membro — Apenas administradores",
	options: [
		{
			name: "usuário",
			description: "Membro deste servidor",
			type: Option.User,
			required: true,
		},
		{
			name: "saldo",
			description: "Novo saldo total de Nemu Points",
			type: Option.Integer,
			required: true,
			minValue: 0,
			maxValue: Number.MAX_SAFE_INTEGER,
		},
	],
	async run(interaction) {
		const guildId = interaction.guildId;
		if (
			!guildId ||
			!interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)
		) {
			await interaction.reply({
				content: "Apenas administradores podem definir saldos de Nemu Points.",
				flags: ephemeral,
			});
			return;
		}
		const user = interaction.options.getUser("usuário", true);
		const value = interaction.options.getInteger("saldo", true);
		if (!interaction.options.getMember("usuário") || user.bot) {
			await interaction.reply({
				content: "Escolha uma pessoa que faz parte deste servidor.",
				flags: ephemeral,
			});
			return;
		}
		if (!Number.isSafeInteger(value) || value < 0) {
			await interaction.reply({
				content: "Informe um saldo inteiro maior ou igual a zero.",
				flags: ephemeral,
			});
			return;
		}
		await interaction.deferReply({ flags: ephemeral });
		try {
			const balance = BigInt(value);
			await prisma.nemuPointsBalance.upsert({
				where: { guildId_userId: { guildId, userId: user.id } },
				create: { guildId, userId: user.id, balance },
				update: { balance },
			});
			await interaction.editReply({
				content: `Saldo de <@${user.id}> definido para **${format.format(balance)} Nemu Points**.`,
				allowedMentions: { parse: [] },
			});
		} catch (error) {
			console.error("[Nemu Points] Falha ao definir saldo", guildId, error);
			await interaction.editReply(
				"Não consegui definir o saldo de Nemu Points agora.",
			);
		}
	},
});
