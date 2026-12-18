import { awardPlaces } from "@features/sidequest/awards.js";
import {
	missionDate,
	missionOverrides,
	sidequestCalendar,
} from "@features/sidequest/catalog.js";
import {
	missionAdvancedOptions,
	missionModal,
	missionOptions,
	readMissionEdit,
} from "@features/sidequest/missionForm.js";
import { draftWeek } from "@features/sidequest/missions.js";
import {
	configureSidequestAwards,
	currentSidequest,
	manageSidequestMission,
	SidequestError,
	syncSidequest,
} from "@features/sidequest/sidequest.js";
import {
	calendarCard,
	inspectCard,
	missionDetailsCard,
} from "@features/sidequest/sidequestUI.js";
import { igdbConfigured } from "@lib/igdb.js";
import { formatBrazilianDate, weekWindow } from "@lib/saoPauloCalendar.js";
import { validateDecorativeRole } from "@shared/decorativeRole.js";
import {
	ChannelType,
	type ChatInputCommandInteraction,
	DiscordjsError,
	DiscordjsErrorCodes,
	GatewayIntentBits,
	MessageFlags,
	type ModalSubmitInteraction,
	ApplicationCommandOptionType as Option,
	PermissionFlagsBits,
} from "discord.js";
import { createCommand } from "#base";
import { prisma } from "#database";

const adminSuffix = " — Apenas administradores";

export const admin = createCommand({
	name: "sidequest-admin",
	description: `Gerencie o calendário e a premiação de sidequests${adminSuffix}`,
	defaultMemberPermissions: 0n,
	dmPermission: false,
});

admin.subcommand({
	name: "setup",
	description: `Defina o canal dos pedidos semanais da Nemu${adminSuffix}`,
	options: [
		{
			name: "channel",
			description: "Canal de texto para a publicação semanal",
			type: Option.Channel,
			required: true,
			channelTypes: [ChannelType.GuildText],
		},
	],
	async run(interaction) {
		const guild = interaction.guild;
		if (
			!guild ||
			!interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)
		) {
			await interaction.reply({
				content: "Apenas administradores podem configurar as sidequests.",
				flags: MessageFlags.Ephemeral,
			});
			return;
		}
		const channel = interaction.options.getChannel("channel", true, [
			ChannelType.GuildText,
		]);
		const bot = guild.members.me;
		if (
			!bot ||
			!channel
				.permissionsFor(bot)
				?.has([
					PermissionFlagsBits.ViewChannel,
					PermissionFlagsBits.SendMessages,
				])
		) {
			await interaction.reply({
				content:
					"O Nemu precisa de Ver canal e Enviar mensagens no canal escolhido.",
				flags: MessageFlags.Ephemeral,
			});
			return;
		}
		if (!igdbConfigured()) {
			await interaction.reply({
				content:
					"Configure IGDB_CLIENT_ID e IGDB_CLIENT_SECRET no ambiente do bot para habilitar as sidequests.",
				flags: MessageFlags.Ephemeral,
			});
			return;
		}
		if (!guild.client.options.intents.has(GatewayIntentBits.GuildPresences)) {
			await interaction.reply({
				content:
					"O Nemu precisa da intenção GuildPresences para acompanhar o progresso.",
				flags: MessageFlags.Ephemeral,
			});
			return;
		}

		await interaction.deferReply({ flags: MessageFlags.Ephemeral });
		try {
			const board = await syncSidequest(guild, channel.id);
			await interaction.editReply({
				content: `Pedidos semanais configurados em <#${channel.id}>. ${board?.messageId ? `[Ver quadro](https://discord.com/channels/${guild.id}/${channel.id}/${board.messageId}).` : ""}`,
				allowedMentions: { parse: [] },
			});
		} catch (error) {
			console.error("[Sidequest] Falha ao configurar canal", guild.id, error);
			await interaction.editReply(
				error instanceof SidequestError
					? error.message
					: "A publicação falhou. Confira o acesso ao IGDB e ao canal. O Nemu tentará publicar de novo se o canal já estiver configurado.",
			);
		}
	},
});

admin.subcommand({
	name: "inspect",
	description: `Veja as regras e o andamento das missões ativas${adminSuffix}`,
	async run(interaction) {
		const guildId = interaction.guildId;
		if (
			!guildId ||
			!interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)
		) {
			await interaction.reply({
				content: "Apenas administradores podem inspecionar as sidequests.",
				flags: MessageFlags.Ephemeral,
			});
			return;
		}
		await interaction.deferReply({ flags: MessageFlags.Ephemeral });
		const [settings, board] = await Promise.all([
			prisma.sidequestSettings.findUnique({ where: { guildId } }),
			currentSidequest(guildId),
		]);
		if (!settings || !board) {
			await interaction.editReply(
				settings
					? `O canal <#${settings.channelId}> está configurado. O quadro da semana ainda não foi criado. ${igdbConfigured() ? "Confira os logs se a publicação estiver atrasada." : "As credenciais do IGDB estão ausentes."}`
					: "Use /sidequest-admin setup para configurar o canal.",
			);
			return;
		}
		const stats = await prisma.sidequestProgress.groupBy({
			by: ["slot"],
			where: { boardId: board.id },
			_count: { slot: true, completedAt: true },
		});
		await interaction.editReply(
			inspectCard(
				board,
				settings.channelId,
				stats.map(({ slot, _count }) => ({
					slot,
					accepted: _count.slot,
					completed: _count.completedAt,
				})),
			),
		);
	},
});

const adminOnly = "Apenas administradores podem gerenciar as sidequests.";

async function adminRun(
	interaction: ChatInputCommandInteraction | ModalSubmitInteraction,
	run: (
		guild: NonNullable<ChatInputCommandInteraction["guild"]>,
	) => Promise<void>,
) {
	if (
		!interaction.guild ||
		!interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)
	) {
		await interaction.reply({
			content: adminOnly,
			flags: MessageFlags.Ephemeral,
		});
		return;
	}
	await interaction.deferReply({ flags: MessageFlags.Ephemeral });
	try {
		await run(interaction.guild);
	} catch (error) {
		if (!(error instanceof SidequestError))
			console.error(
				"[Sidequest] Falha na administração",
				interaction.guildId,
				error,
			);
		await interaction.editReply(
			error instanceof SidequestError
				? error.message
				: "Não foi possível salvar ou carregar as sidequests agora.",
		);
	}
}

admin.subcommand({
	name: "calendar",
	description: `Liste todas as missões padrão e personalizadas do ano${adminSuffix}`,
	options: [
		{
			name: "year",
			description: "Ano completo. Sem este campo, exibe as próximas 54 semanas",
			type: Option.Integer,
			minValue: 2000,
			maxValue: 2099,
		},
		{
			name: "page",
			description: "Página do calendário",
			type: Option.Integer,
			minValue: 1,
			maxValue: 14,
		},
	],
	run: (interaction) =>
		adminRun(interaction, async (guild) => {
			const range =
				interaction.options.getInteger("year") ?? weekWindow(new Date()).period;
			const page = interaction.options.getInteger("page") ?? 1;
			await interaction.editReply(
				calendarCard(await sidequestCalendar(guild.id, range, page)),
			);
		}),
});

admin.subcommand({
	name: "mission",
	description: `Veja os detalhes de qualquer missão do calendário${adminSuffix}`,
	options: [...missionOptions],
	run: (interaction) =>
		adminRun(interaction, async (guild) => {
			const { period, monday } = missionDate(
				interaction.options.getString("date", true),
			);
			const slot = interaction.options.getInteger("slot", true) - 1;
			const original = draftWeek(monday)[slot];
			const override = (await missionOverrides(guild.id, [period])).get(period);
			await interaction.editReply(
				missionDetailsCard(period, slot, original, override?.get(slot)),
			);
		}),
});

for (const action of ["create", "edit"] as const) {
	const creating = action === "create";
	admin.subcommand({
		name: action,
		description: `${creating ? "Agende uma missão personalizada em uma vaga" : "Edite ou reagende uma missão do calendário"}${adminSuffix}`,
		options: [
			...missionOptions,
			...missionAdvancedOptions,
			...(!creating
				? [
						{
							name: "new-date",
							description: "Nova data de início (DD/MM/AAAA)",
							type: Option.String as const,
							minLength: 10,
							maxLength: 10,
						},
					]
				: []),
		],
		async run(interaction) {
			if (
				!interaction.guild ||
				!interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)
			) {
				await interaction.reply({
					content: adminOnly,
					flags: MessageFlags.Ephemeral,
				});
				return;
			}
			const { options } = interaction;
			const slot = options.getInteger("slot", true) - 1;
			let date: string;
			let newDate: string | undefined;
			try {
				date = missionDate(options.getString("date", true)).date;
				const requestedDate = creating ? null : options.getString("new-date");
				newDate = creating
					? date
					: requestedDate === null
						? undefined
						: missionDate(requestedDate).date;
			} catch (error) {
				if (!(error instanceof SidequestError)) throw error;
				await interaction.reply({
					content: error.message,
					flags: MessageFlags.Ephemeral,
				});
				return;
			}

			const customId = `sidequest/mission/${interaction.id}`;
			await interaction.showModal(missionModal(customId, creating, date, slot));
			const submission = await interaction
				.awaitModalSubmit({
					time: 5 * 60_000,
					filter: (submitted) =>
						submitted.customId === customId &&
						submitted.user.id === interaction.user.id &&
						submitted.guildId === interaction.guildId,
				})
				.catch((error: unknown) => {
					if (
						error instanceof DiscordjsError &&
						error.code === DiscordjsErrorCodes.InteractionCollectorError
					)
						return;
					throw error;
				});
			if (!submission) return;

			await adminRun(submission, async (guild) => {
				const input = readMissionEdit(options, submission.fields, creating);
				if (!creating && !input.changed && !newDate)
					throw new SidequestError("Informe pelo menos um campo para alterar.");
				const result = await manageSidequestMission(
					guild,
					date,
					slot,
					async (current, original) => {
						if (!creating && !current)
							throw new SidequestError(
								"Essa vaga está vazia. Use /sidequest-admin create ou /sidequest-admin restore.",
							);
						const base = creating
							? {
									title: "",
									request: "",
									thanks: "Obrigada por me ajudar no Quartinho!",
									mode: "time" as const,
									minutes: 15,
									points: original.points,
								}
							: current!;
						const mission = input.apply(base, newDate);
						await input.validateGames(mission);
						return mission;
					},
					newDate,
				);
				await submission.editReply(
					`Missão salva na semana de **${formatBrazilianDate(result.week)}**, vaga **${slot + 1}**.${result.reset ? " O progresso em aberto afetado foi reiniciado. Os Nemu Points conquistados foram mantidos." : ""}`,
				);
			});
		},
	});
}

for (const action of ["delete", "restore"] as const) {
	admin.subcommand({
		name: action,
		description: `${action === "delete" ? "Remova uma missão da semana escolhida" : "Restaure a missão padrão da vaga escolhida"}${adminSuffix}`,
		options: [...missionOptions],
		run: (interaction) =>
			adminRun(interaction, async (guild) => {
				const { options } = interaction;
				const result = await manageSidequestMission(
					guild,
					options.getString("date", true),
					options.getInteger("slot", true) - 1,
					() => (action === "delete" ? null : undefined),
				);
				await interaction.editReply(
					`Missão ${action === "delete" ? "excluída" : "restaurada"} no calendário da semana de **${formatBrazilianDate(result.week)}**.${result.reset ? " O progresso em aberto afetado foi reiniciado. Os Nemu Points conquistados foram mantidos." : ""}`,
				);
			}),
	});
}

const awardOptions = [
	{
		option: "monthly",
		place: "mensal",
		name: "Monthly champion",
		label: "Campeão mensal",
	},
	{
		option: "yearly-first",
		place: "anual1",
		name: "Yearly first place",
		label: "1º lugar anual",
	},
	{
		option: "yearly-second",
		place: "anual2",
		name: "Yearly second place",
		label: "2º lugar anual",
	},
	{
		option: "yearly-third",
		place: "anual3",
		name: "Yearly third place",
		label: "3º lugar anual",
	},
] as const;

admin.subcommand({
	name: "roles",
	description: `Configure os cargos para os vencedores dos placares${adminSuffix}`,
	options: [
		...awardOptions.map(({ option, label }) => ({
			name: option,
			description: label,
			type: Option.Role as const,
		})),
		{
			name: "remove",
			description: "Desative o cargo de uma premiação",
			type: Option.String,
			choices: awardOptions.map(({ place, name }) => ({ name, value: place })),
		},
	],
	run: (interaction) =>
		adminRun(interaction, async (guild) => {
			const remove = interaction.options.getString("remove");
			const updates: Partial<
				Record<(typeof awardPlaces)[keyof typeof awardPlaces], string | null>
			> = {};
			for (const { option, place } of awardOptions) {
				const role = interaction.options.getRole(option);
				if (role && remove === place)
					throw new SidequestError(
						"Escolha entre configurar ou remover o cargo daquela premiação.",
					);
				if (role) {
					const actual = await guild.roles.fetch(role.id);
					if (!actual)
						throw new SidequestError(
							"O cargo escolhido não está disponível no servidor.",
						);
					try {
						validateDecorativeRole(
							actual,
							await guild.members.fetch(interaction.user.id),
						);
					} catch (error) {
						throw new SidequestError((error as Error).message);
					}
					updates[awardPlaces[place]] = actual.id;
				} else if (remove === place) updates[awardPlaces[place]] = null;
			}
			const changed = Object.keys(updates).length > 0;
			const settings = changed
				? await configureSidequestAwards(guild, updates)
				: await prisma.sidequestSettings.findUnique({
						where: { guildId: guild.id },
					});
			if (!settings)
				throw new SidequestError(
					"Defina o canal com /sidequest-admin setup antes de configurar os cargos.",
				);
			const lines = awardOptions.map(({ place, label }) => {
				const roleId = settings[awardPlaces[place]];
				return `**${label}** · ${roleId ? `<@&${roleId}>` : "Sem cargo"}`;
			});
			if (changed)
				lines.push("Os cargos serão atualizados no próximo ciclo da Nemu.");
			await interaction.editReply({
				content: lines.join("\n"),
				allowedMentions: { parse: [] },
			});
		}),
});
