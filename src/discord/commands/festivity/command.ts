import { iconKey, readIcon } from "@shared/guildIcon.js";
import {
	saveFestivity,
	saveFestivitySettings,
	syncFestivity,
	withFestivityLock,
} from "@features/festivity/festivity.js";
import { formatAnnualDate } from "@features/festivity/festivityCalendar.js";
import { calendarPanel } from "@features/festivity/festivityUI.js";
import { canManage } from "@shared/commandAccess.js";
import {
	type ChatInputCommandInteraction,
	type Guild,
	ApplicationCommandOptionType as Option,
} from "discord.js";
import { createCommand } from "#base";

const command = createCommand({
	name: "festivity",
	description:
		"Gerenciar nome e ícone do servidor em datas festivas — Apenas administradores",
	defaultMemberPermissions: 0n,
	dmPermission: false,
});

async function execute(
	interaction: ChatInputCommandInteraction,
	run: (guild: Guild) => Promise<void>,
	access: "festivity" | "config" = "festivity",
) {
	if (!interaction.guild || !canManage(interaction, access)) {
		await interaction.reply({
			content:
				access === "config"
					? "Somente administradores e moderadores podem usar este comando."
					: "Somente administradores, moderadores e responsáveis pelas festividades podem usar este comando.",
			flags: ["Ephemeral"],
		});
		return;
	}

	await interaction.deferReply({ flags: ["Ephemeral"] });

	try {
		await withFestivityLock(interaction.guild.id, () =>
			run(interaction.guild!),
		);
	} catch (error) {
		console.error("[Festivity] Comando falhou:", error);
		await interaction.editReply(
			error instanceof Error && !("code" in error)
				? error.message
				: "Não foi possível concluir. Confira as permissões do bot, a imagem e os logs.",
		);
	}
}

const nameOption = {
	name: "name",
	description: "Nome da festividade",
	type: Option.String,
	required: true,
	maxLength: 80,
} as const;
const imageUrlOption = {
	name: "image_url",
	description:
		"Link HTTPS do CDN do Discord para uma imagem PNG, JPEG ou WebP de até 10 MB",
	type: Option.String,
} as const;
const serverNameOption = {
	name: "server_name",
	description: "Nome completo do servidor, com emojis se quiser",
	type: Option.String,
	minLength: 2,
	maxLength: 100,
} as const;

function readServerName(interaction: ChatInputCommandInteraction) {
	const name = interaction.options.getString("server_name")?.trim();
	if (name !== undefined && name.length < 2)
		throw new Error("O nome do servidor precisa ter pelo menos 2 caracteres.");
	return name;
}

command.subcommand({
	name: "set",
	description:
		"Cadastrar ou atualizar uma festividade anual com ícone e nome opcional — Apenas administradores",
	options: [
		nameOption,
		{
			name: "start",
			description: "Primeiro dia (DD/MM, inclusive)",
			type: Option.String,
			required: true,
		},
		{
			name: "end",
			description: "Último dia (DD/MM, inclusive)",
			type: Option.String,
			required: true,
		},
		{ ...imageUrlOption, required: true },
		serverNameOption,
	],
	async run(interaction) {
		await execute(interaction, async (guild) => {
			const range = await saveFestivity(guild, {
				name: interaction.options.getString("name", true),
				start: interaction.options.getString("start", true),
				end: interaction.options.getString("end", true),
				serverName: readServerName(interaction),
				imageUrl: interaction.options.getString("image_url", true),
			});
			const result = await syncFestivity(guild);
			await interaction.editReply(
				`Festividade salva, de ${formatAnnualDate(range.startDay)} a ${formatAnnualDate(range.endDay)}, repetindo todo ano. ${result}`,
			);
		});
	},
});
command.subcommand({
	name: "default",
	description:
		"Configurar o nome e o ícone fora das festividades — Apenas administradores",
	options: [
		imageUrlOption,
		serverNameOption,
		{
			name: "remove_icon",
			type: Option.Boolean,
			description: "Deixa o servidor sem ícone fora dos eventos",
		},
	],
	async run(interaction) {
		await execute(interaction, async (guild) => {
			const imageUrl = interaction.options.getString("image_url");
			const defaultName = readServerName(interaction);
			const removeIcon = interaction.options.getBoolean("remove_icon");
			if (removeIcon && imageUrl)
				throw new Error(
					"Escolha entre remover o ícone padrão ou informar um novo link.",
				);
			if (!imageUrl && !defaultName && !removeIcon)
				throw new Error(
					"Informe o nome, envie um link de ícone ou selecione remove_icon.",
				);
			const image = imageUrl
				? await readIcon(imageUrl)
				: removeIcon
					? null
					: undefined;
			await saveFestivitySettings(guild.id, {
				defaultName,
				defaultImage: image,
				defaultKey: image ? iconKey(image) : image,
			});
			await interaction.editReply(
				`${removeIcon ? "Ícone padrão removido." : "Padrão salvo."} ${await syncFestivity(guild)}`,
			);
		});
	},
});
command.subcommand({
	name: "panel",
	description:
		"Ver o calendário, conferir ícones e testar festividades — Apenas administradores",
	async run(interaction) {
		await execute(
			interaction,
			async (guild) => {
				await interaction.editReply(
					await calendarPanel(guild.id, interaction.user.id),
				);
			},
			"config",
		);
	},
});
