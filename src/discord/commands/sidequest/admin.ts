import { awardPlaces } from "@features/sidequest/awards.js"
import { missionDate, missionOverrides, sidequestCalendar } from "@features/sidequest/catalog.js"
import { igdbConfigured } from "@features/sidequest/igdb.js"
import { draftWeek, genres, resolveMission, type Draft } from "@features/sidequest/missions.js"
import { configureSidequestAwards, currentSidequest, manageSidequestMission, SidequestError, syncSidequest } from "@features/sidequest/sidequest.js"
import { calendarCard, inspectCard, missionDetailsCard } from "@features/sidequest/sidequestUI.js"
import { matchesMission } from "@features/sidequest/tracking.js"
import { formatBrazilianDate, weekWindow } from "@lib/saoPauloCalendar.js"
import { validateDecorativeRole } from "@shared/decorativeRole.js"
import {
  ApplicationCommandOptionType as Option, ChannelType, type ChatInputCommandInteraction,
  DiscordjsError, DiscordjsErrorCodes, GatewayIntentBits, LabelBuilder, MessageFlags, ModalBuilder,
  type ModalSubmitInteraction, PermissionFlagsBits, StringSelectMenuBuilder, TextInputBuilder, TextInputStyle,
} from "discord.js"
import { createCommand } from "#base"
import { prisma } from "#database"

const adminSuffix = " — Apenas administradores"

export const admin = createCommand({
  name: "sidequest-admin",
  description: `Gerencie o calendário e a premiação de sidequests${adminSuffix}`,
  defaultMemberPermissions: 0n,
  dmPermission: false,
})

admin.subcommand({
  name: "setup",
  description: `Defina o canal dos pedidos semanais da Nemu${adminSuffix}`,
  options: [{ name: "channel", description: "Canal de texto para a publicação semanal", type: Option.Channel, required: true, channelTypes: [ChannelType.GuildText] }],
  async run(interaction) {
    const guild = interaction.guild
    if (!guild || !interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)) {
      await interaction.reply({ content: "Apenas administradores podem configurar as sidequests.", flags: MessageFlags.Ephemeral })
      return
    }
    const channel = interaction.options.getChannel("channel", true, [ChannelType.GuildText])
    const bot = guild.members.me
    if (!bot || !channel.permissionsFor(bot)?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages])) {
      await interaction.reply({ content: "O Nemu precisa de Ver canal e Enviar mensagens no canal escolhido.", flags: MessageFlags.Ephemeral })
      return
    }
    if (!igdbConfigured()) {
      await interaction.reply({ content: "Configure IGDB_CLIENT_ID e IGDB_CLIENT_SECRET no ambiente do bot para habilitar as sidequests.", flags: MessageFlags.Ephemeral })
      return
    }
    if (!guild.client.options.intents.has(GatewayIntentBits.GuildPresences)) {
      await interaction.reply({ content: "O Nemu precisa da intenção GuildPresences para acompanhar o progresso.", flags: MessageFlags.Ephemeral })
      return
    }

    await interaction.deferReply({ flags: MessageFlags.Ephemeral })
    try {
      const board = await syncSidequest(guild, channel.id)
      await interaction.editReply({
        content: `Pedidos semanais configurados em <#${channel.id}>. ${board?.messageId ? `[Ver quadro](https://discord.com/channels/${guild.id}/${channel.id}/${board.messageId}).` : ""}`,
        allowedMentions: { parse: [] },
      })
    } catch (error) {
      console.error("[Sidequest] Falha ao configurar canal", guild.id, error)
      await interaction.editReply(error instanceof SidequestError
        ? error.message
        : "A publicação falhou. Confira o acesso ao IGDB e ao canal. O Nemu tentará publicar de novo se o canal já estiver configurado.")
    }
  },
})

admin.subcommand({
  name: "inspect",
  description: `Veja as regras e o andamento das missões ativas${adminSuffix}`,
  async run(interaction) {
    const guildId = interaction.guildId
    if (!guildId || !interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)) {
      await interaction.reply({ content: "Apenas administradores podem inspecionar as sidequests.", flags: MessageFlags.Ephemeral })
      return
    }
    await interaction.deferReply({ flags: MessageFlags.Ephemeral })
    const [settings, board] = await Promise.all([
      prisma.sidequestSettings.findUnique({ where: { guildId } }),
      currentSidequest(guildId),
    ])
    if (!settings || !board) {
      await interaction.editReply(settings
        ? `O canal <#${settings.channelId}> está configurado. O quadro da semana ainda não foi criado. ${igdbConfigured() ? "Confira os logs se a publicação estiver atrasada." : "As credenciais do IGDB estão ausentes."}`
        : "Use /sidequest-admin setup para configurar o canal.")
      return
    }
    const stats = await prisma.sidequestProgress.groupBy({
      by: ["slot"], where: { boardId: board.id }, _count: { slot: true, completedAt: true },
    })
    await interaction.editReply(inspectCard(board, settings.channelId, stats.map(({ slot, _count }) =>
      ({ slot, accepted: _count.slot, completed: _count.completedAt }))))
  },
})

const adminOnly = "Apenas administradores podem gerenciar as sidequests."

async function adminRun(interaction: ChatInputCommandInteraction | ModalSubmitInteraction, run: (guild: NonNullable<ChatInputCommandInteraction["guild"]>) => Promise<void>) {
  if (!interaction.guild || !interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)) {
    await interaction.reply({ content: adminOnly, flags: MessageFlags.Ephemeral })
    return
  }
  await interaction.deferReply({ flags: MessageFlags.Ephemeral })
  try {
    await run(interaction.guild)
  } catch (error) {
    if (!(error instanceof SidequestError)) console.error("[Sidequest] Falha na administração", interaction.guildId, error)
    await interaction.editReply(error instanceof SidequestError ? error.message : "Não foi possível salvar ou carregar as sidequests agora.")
  }
}

const missionOptions = [
  { name: "date", description: "Data da missão ou dia da semana correspondente (DD/MM/AAAA)", type: Option.String, required: true, minLength: 10, maxLength: 10 },
  { name: "slot", description: "Vaga no quadro semanal", type: Option.Integer, required: true, minValue: 1, maxValue: 3 },
] as const

const missionTypes = [
  { label: "Tempo acumulado", value: "time" },
  { label: "Dois jogos diferentes", value: "games" },
  { label: "Duas sessões no mesmo jogo", value: "sessions" },
] as const

const missionAdvancedOptions = [
  { name: "points", description: "Nemu Points por concluir a missão", type: Option.Integer, minValue: 1, maxValue: 100 },
  { name: "genre", description: "Gênero aceito", type: Option.Integer, choices: [
    ...genres.map(({ id, label }) => ({ name: label, value: id })), { name: "Qualquer gênero", value: 0 },
  ] },
  { name: "games", description: "Slugs do IGDB separados por vírgula (até 4). Use - para limpar", type: Option.String, maxLength: 200 },
  { name: "event", description: "Nome da data especial. Use - para limpar", type: Option.String, maxLength: 50 },
] as const

const missionTextFields = {
  title: { label: "Título", maxLength: 75, style: TextInputStyle.Short },
  objective: { label: "Objetivo", maxLength: 320, style: TextInputStyle.Paragraph },
  minutes: { label: "Minutos", maxLength: 3, style: TextInputStyle.Short },
  thanks: { label: "Agradecimento", maxLength: 200, style: TextInputStyle.Paragraph },
} as const

function missionModal(customId: string, creating: boolean, date: string, slot: number) {
  function textField(id: keyof typeof missionTextFields) {
    const { label, maxLength, style } = missionTextFields[id]
    return new LabelBuilder().setLabel(label).setTextInputComponent(
      new TextInputBuilder().setCustomId(id).setStyle(style).setMaxLength(maxLength)
        .setRequired(creating && id !== "thanks"),
    )
  }

  return new ModalBuilder()
    .setCustomId(customId)
    .setTitle(`${creating ? "Criar" : "Editar"} missão · ${formatBrazilianDate(date)} · Vaga ${slot + 1}`)
    .addLabelComponents(
      textField("title").setDescription(creating ? "Nome que aparece no mural." : "Preencha só o que deseja alterar."),
      textField("objective").setDescription("Pedido da Nemu para os participantes."),
      new LabelBuilder().setLabel("Tipo de missão").setStringSelectMenuComponent(
        new StringSelectMenuBuilder().setCustomId("type").setRequired(creating).addOptions(...missionTypes),
      ),
      textField("minutes").setDescription("De 1 a 180, no total, por jogo ou por sessão."),
      textField("thanks").setDescription("Mensagem enviada ao concluir a missão."),
    )
}

function editFields(options: ChatInputCommandInteraction["options"], fields: ModalSubmitInteraction["fields"], creating: boolean) {
  function readText(id: keyof typeof missionTextFields) {
    const raw = fields.fields.has(id) ? fields.getTextInputValue(id) : ""
    const value = raw?.trim()
    const { label, maxLength } = missionTextFields[id]
    if (!value && ((creating && id !== "thanks") || raw)) throw new SidequestError("Preencha o campo " + label + ".")
    if (raw?.length > maxLength) throw new SidequestError("O campo " + label + " aceita até " + maxLength + " caracteres.")
    return value || undefined
  }

  const title = readText("title")
  const request = readText("objective")
  const thanks = readText("thanks")
  const modeValue = fields.fields.has("type") ? fields.getStringSelectValues("type")?.[0] : undefined
  const mode = missionTypes.find(({ value }) => value === modeValue)?.value
  if (!mode && (creating || modeValue)) throw new SidequestError("Escolha um tipo de missão válido.")
  const minutesText = readText("minutes")
  const minutes = minutesText === undefined ? undefined : Number(minutesText)
  if (minutesText !== undefined && (!/^[0-9]+$/.test(minutesText) || !minutes || minutes > 180)) {
    throw new SidequestError("Informe um número inteiro de 1 a 180 no campo Minutos.")
  }

  const genreOption = options.getInteger("genre")
  const genre = genres.find(({ id }) => id === genreOption)
  const slugsInput = options.getString("games")?.trim()
  const slugs = slugsInput && slugsInput !== "-"
    ? [...new Set(slugsInput.toLowerCase().split(",").map((slug) => slug.trim()))]
    : undefined
  if (slugs && (slugs.length > 4 || slugs.some((slug) => !/^[a-z0-9-]+$/.test(slug)))) {
    throw new SidequestError("Informe até quatro slugs do IGDB separados por vírgula. Exemplo: celeste, gone-home.")
  }
  const event = options.getString("event")?.trim()
  const points = options.getInteger("points")
  if (event === "" || slugsInput === "") {
    throw new SidequestError("Preencha os campos de texto com conteúdo.")
  }

  const changed = Boolean(title || request || thanks || event || mode || minutes || points || genreOption !== null || slugsInput)
  return {
    changed,
    async validateGames(draft: Draft) {
      if (!draft.slugs?.length) return
      if (!slugsInput && genreOption === null && !mode) return
      try {
        const resolved = await resolveMission(draft)
        if ("games" in resolved && resolved.games) {
          const eligible = new Set(resolved.games.filter((game) => matchesMission(game, resolved)).map(({ id }) => id))
          if (eligible.size < (draft.mode === "games" ? 2 : 1)) {
            throw new SidequestError("Inclua jogos distintos suficientes que atendam aos critérios da missão.")
          }
        }
      } catch (error) {
        if (error instanceof SidequestError) throw error
        throw new SidequestError("Não consegui validar os jogos no IGDB. Confira os slugs e as credenciais da API.")
      }
    },
    apply(base: Draft, availableOn?: string): Draft {
      const result: Draft = {
        ...base,
        title: title ?? base.title,
        request: request ?? base.request,
        thanks: thanks ?? base.thanks,
        event: event === "-" ? undefined : event ?? base.event,
        mode: mode ?? base.mode,
        minutes: minutes ?? base.minutes,
        points: points ?? base.points,
        genreId: genreOption === null ? base.genreId : genre?.id,
        genreLabel: genreOption === null ? base.genreLabel : genre?.label,
        slugs: slugsInput ? slugs : base.slugs,
        availableOn: availableOn ?? base.availableOn,
        credits: slugsInput ? undefined : base.credits,
      }
      if (result.mode === "games" && result.slugs?.length === 1) {
        throw new SidequestError("O tipo Dois jogos diferentes precisa de dois ou mais jogos, ou de uma seleção aberta.")
      }
      return result
    },
  }
}

admin.subcommand({
  name: "calendar",
  description: `Liste todas as missões padrão e personalizadas do ano${adminSuffix}`,
  options: [
    { name: "year", description: "Ano completo. Sem este campo, exibe as próximas 54 semanas", type: Option.Integer, minValue: 2000, maxValue: 2099 },
    { name: "page", description: "Página do calendário", type: Option.Integer, minValue: 1, maxValue: 14 },
  ],
  run: (interaction) => adminRun(interaction, async (guild) => {
    const range = interaction.options.getInteger("year") ?? weekWindow(new Date()).period
    const page = interaction.options.getInteger("page") ?? 1
    await interaction.editReply(calendarCard(await sidequestCalendar(guild.id, range, page)))
  }),
})

admin.subcommand({
  name: "mission",
  description: `Veja os detalhes de qualquer missão do calendário${adminSuffix}`,
  options: [...missionOptions],
  run: (interaction) => adminRun(interaction, async (guild) => {
    const { period, monday } = missionDate(interaction.options.getString("date", true))
    const slot = interaction.options.getInteger("slot", true) - 1
    const original = draftWeek(monday)[slot]
    const override = (await missionOverrides(guild.id, [period])).get(period)
    await interaction.editReply(missionDetailsCard(period, slot, original, override?.get(slot)))
  }),
})

for (const action of ["create", "edit"] as const) {
  const creating = action === "create"
  admin.subcommand({
    name: action,
    description: `${creating ? "Agende uma missão personalizada em uma vaga" : "Edite ou reagende uma missão do calendário"}${adminSuffix}`,
    options: [
      ...missionOptions, ...missionAdvancedOptions,
      ...(!creating ? [{ name: "new-date", description: "Nova data de início (DD/MM/AAAA)", type: Option.String as const, minLength: 10, maxLength: 10 }] : []),
    ],
    async run(interaction) {
      if (!interaction.guild || !interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)) {
        await interaction.reply({ content: adminOnly, flags: MessageFlags.Ephemeral })
        return
      }
      const { options } = interaction
      const slot = options.getInteger("slot", true) - 1
      let date: string
      let newDate: string | undefined
      try {
        date = missionDate(options.getString("date", true)).date
        const requestedDate = creating ? null : options.getString("new-date")
        newDate = creating ? date : requestedDate === null ? undefined : missionDate(requestedDate).date
      } catch (error) {
        if (!(error instanceof SidequestError)) throw error
        await interaction.reply({ content: error.message, flags: MessageFlags.Ephemeral })
        return
      }

      const customId = `sidequest/mission/${interaction.id}`
      await interaction.showModal(missionModal(customId, creating, date, slot))
      const submission = await interaction.awaitModalSubmit({
        time: 5 * 60_000,
        filter: (submitted) => submitted.customId === customId
          && submitted.user.id === interaction.user.id && submitted.guildId === interaction.guildId,
      }).catch((error: unknown) => {
        if (error instanceof DiscordjsError && error.code === DiscordjsErrorCodes.InteractionCollectorError) return
        throw error
      })
      if (!submission) return

      await adminRun(submission, async (guild) => {
        const input = editFields(options, submission.fields, creating)
        if (!creating && !input.changed && !newDate) throw new SidequestError("Informe pelo menos um campo para alterar.")
        const result = await manageSidequestMission(guild, date, slot, async (current, original) => {
          if (!creating && !current) throw new SidequestError("Essa vaga está vazia. Use /sidequest-admin create ou /sidequest-admin restore.")
          const base = creating
            ? { title: "", request: "", thanks: "Obrigada por me ajudar no Quartinho!", mode: "time" as const, minutes: 15, points: original.points }
            : current!
          const mission = input.apply(base, newDate)
          await input.validateGames(mission)
          return mission
        }, newDate)
        await submission.editReply(`Missão salva na semana de **${formatBrazilianDate(result.week)}**, vaga **${slot + 1}**.${result.reset ? " O progresso em aberto afetado foi reiniciado. Os Nemu Points conquistados foram mantidos." : ""}`)
      })
    },
  })
}

for (const action of ["delete", "restore"] as const) {
  admin.subcommand({
    name: action,
    description: `${action === "delete" ? "Remova uma missão da semana escolhida" : "Restaure a missão padrão da vaga escolhida"}${adminSuffix}`,
    options: [...missionOptions],
    run: (interaction) => adminRun(interaction, async (guild) => {
      const { options } = interaction
      const result = await manageSidequestMission(guild, options.getString("date", true), options.getInteger("slot", true) - 1,
        () => action === "delete" ? null : undefined)
      await interaction.editReply(`Missão ${action === "delete" ? "excluída" : "restaurada"} no calendário da semana de **${formatBrazilianDate(result.week)}**.${result.reset ? " O progresso em aberto afetado foi reiniciado. Os Nemu Points conquistados foram mantidos." : ""}`)
    }),
  })
}

const awardOptions = [
  { option: "monthly", place: "mensal", name: "Monthly champion", label: "Campeão mensal" },
  { option: "yearly-first", place: "anual1", name: "Yearly first place", label: "1º lugar anual" },
  { option: "yearly-second", place: "anual2", name: "Yearly second place", label: "2º lugar anual" },
  { option: "yearly-third", place: "anual3", name: "Yearly third place", label: "3º lugar anual" },
] as const

admin.subcommand({
  name: "roles",
  description: `Configure os cargos para os vencedores dos placares${adminSuffix}`,
  options: [
    ...awardOptions.map(({ option, label }) => ({ name: option, description: label, type: Option.Role as const })),
    { name: "remove", description: "Desative o cargo de uma premiação", type: Option.String,
      choices: awardOptions.map(({ place, name }) => ({ name, value: place })) },
  ],
  run: (interaction) => adminRun(interaction, async (guild) => {
    const remove = interaction.options.getString("remove")
    const updates: Partial<Record<(typeof awardPlaces)[keyof typeof awardPlaces], string | null>> = {}
    for (const { option, place } of awardOptions) {
      const role = interaction.options.getRole(option)
      if (role && remove === place) throw new SidequestError("Escolha entre configurar ou remover o cargo daquela premiação.")
      if (role) {
        const actual = await guild.roles.fetch(role.id)
        if (!actual) throw new SidequestError("O cargo escolhido não está disponível no servidor.")
        try {
          validateDecorativeRole(actual, await guild.members.fetch(interaction.user.id))
        } catch (error) {
          throw new SidequestError((error as Error).message)
        }
        updates[awardPlaces[place]] = actual.id
      } else if (remove === place) updates[awardPlaces[place]] = null
    }
    const changed = Object.keys(updates).length > 0
    const settings = changed
      ? await configureSidequestAwards(guild, updates)
      : await prisma.sidequestSettings.findUnique({ where: { guildId: guild.id } })
    if (!settings) throw new SidequestError("Defina o canal com /sidequest-admin setup antes de configurar os cargos.")
    const lines = awardOptions.map(({ place, label }) => {
      const roleId = settings[awardPlaces[place]]
      return `**${label}** · ${roleId ? `<@&${roleId}>` : "Sem cargo"}`
    })
    if (changed) lines.push("Os cargos serão atualizados no próximo ciclo da Nemu.")
    await interaction.editReply({ content: lines.join("\n"), allowedMentions: { parse: [] } })
  }),
})
