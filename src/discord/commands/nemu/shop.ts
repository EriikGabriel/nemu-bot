import {
	annualShopPrize,
	type ShopKind,
	shopItems,
	shopNumber,
} from "@features/nemu/shop.js";
import { shopCard } from "@features/nemu/shopUI.js";
import { panelCard } from "@shared/panels.js";
import {
	escapeMarkdown,
	MessageFlags,
	ApplicationCommandOptionType as Option,
	PermissionFlagsBits,
} from "discord.js";
import { prisma } from "#database";
import { nemu } from "./command.js";

const shop = nemu.group({
	name: "shop",
	description: "Visite a Lojinha da Nemu e acompanhe resgates",
});
const ephemeral = MessageFlags.Ephemeral;

shop.subcommand({
	name: "view",
	description: "Abra a vitrine da Lojinha da Nemu",
	async run(interaction) {
		const { guildId, user } = interaction;
		if (!guildId) {
			await interaction.reply({
				content: "Abra a lojinha dentro de um servidor.",
				flags: ephemeral,
			});
			return;
		}
		await interaction.deferReply({ flags: ephemeral });
		try {
			const [wallet, prize] = await Promise.all([
				prisma.nemuPointsBalance.findUnique({
					where: { guildId_userId: { guildId, userId: user.id } },
				}),
				annualShopPrize(guildId, user.id),
			]);
			await interaction.editReply(
				shopCard(user.id, wallet?.balance ?? 0n, prize),
			);
		} catch (error) {
			console.error("[Lojinha] Falha ao abrir vitrine", guildId, error);
			await interaction.editReply(
				"A vitrine está fechada por enquanto. Tente de novo em instantes.",
			);
		}
	},
});

shop.subcommand({
	name: "orders",
	description: "Acompanhe seus resgates ou consulte as entregas do servidor",
	options: [
		{
			name: "página",
			description: "Página de resgates",
			type: Option.Integer,
			minValue: 1,
			maxValue: 1000000,
		},
		{
			name: "entregas",
			description:
				"Ver entregas manuais pendentes do servidor — Apenas administradores",
			type: Option.Boolean,
		},
	],
	async run(interaction) {
		const { guildId, user } = interaction;
		const deliveries = interaction.options.getBoolean("entregas");
		if (
			!guildId ||
			(deliveries &&
				!interaction.memberPermissions?.has(PermissionFlagsBits.Administrator))
		) {
			await interaction.reply({
				content:
					"Use este comando no servidor. A fila de entregas é exclusiva da administração.",
				flags: ephemeral,
			});
			return;
		}
		await interaction.deferReply({ flags: ephemeral });
		try {
			const page = interaction.options.getInteger("página") ?? 1;
			const orders = await prisma.nemuShopOrder.findMany({
				where: deliveries
					? { guildId, kind: { in: ["request", "steam"] }, fulfilledAt: null }
					: { guildId, userId: user.id },
				orderBy: [{ createdAt: "desc" }, { id: "desc" }],
				skip: (page - 1) * 5,
				take: 6,
			});
			const body = orders.slice(0, 5).map((order) => {
				const item = shopItems[order.kind as ShopKind];
				const status = order.fulfilledAt
					? "Concluído"
					: order.kind === "ticket"
						? order.pollId
							? "Na votação do cinema"
							: "Reservado para a próxima votação"
						: order.kind === "steam"
							? "Aguardando entrega em privado"
							: "Aguardando a administração preparar a sidequest";
				const movie = order.movie as { title?: string } | null;
				const detail = order.detail ?? movie?.title;
				return [
					`### ${item.emoji} ${item.title}`,
					`${status} · ${shopNumber.format(order.price)} Nemu Points${deliveries ? ` · <@${order.userId}>` : ""}`,
					detail && escapeMarkdown(detail),
					deliveries &&
						`-# Pedido \`${order.id}\` · Use /nemu shop deliver após concluir.`,
				]
					.filter(Boolean)
					.join("\n");
			});
			if (orders.length > 5)
				body.push(`-# Veja mais com a opção página:${page + 1}.`);
			await interaction.editReply(
				panelCard(
					0x865fa1,
					deliveries ? "Entregas da lojinha" : "Meus resgates",
					body.join("\n\n") || "Nenhum resgate nesta página.",
				),
			);
		} catch (error) {
			console.error("[Lojinha] Falha ao consultar resgates", guildId, error);
			await interaction.editReply("Não consegui consultar os resgates agora.");
		}
	},
});

shop.subcommand({
	name: "deliver",
	description:
		"Marque um presente ou pedido à Nemu como concluído — Apenas administradores",
	options: [
		{
			name: "pedido",
			description: "ID da fila de entregas",
			type: Option.String,
			required: true,
			minLength: 17,
			maxLength: 20,
		},
	],
	async run(interaction) {
		const { guildId, user } = interaction;
		if (
			!guildId ||
			!interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)
		) {
			await interaction.reply({
				content: "Apenas administradores podem concluir entregas da lojinha.",
				flags: ephemeral,
			});
			return;
		}
		await interaction.deferReply({ flags: ephemeral });
		try {
			const { count } = await prisma.nemuShopOrder.updateMany({
				where: {
					id: interaction.options.getString("pedido", true),
					guildId,
					kind: { in: ["request", "steam"] },
					fulfilledAt: null,
				},
				data: { fulfilledAt: new Date(), fulfilledBy: user.id },
			});
			await interaction.editReply(
				count
					? "Entrega marcada como concluída."
					: "Nenhuma entrega pendente corresponde a esse pedido neste servidor.",
			);
		} catch (error) {
			console.error("[Lojinha] Falha ao marcar entrega", guildId, error);
			await interaction.editReply(
				"Não consegui marcar a entrega. Tente novamente.",
			);
		}
	},
});
