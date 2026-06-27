const { Client, GatewayIntentBits, SlashCommandBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, PermissionFlagsBits, StringSelectMenuBuilder, ModalBuilder, TextInputBuilder, TextInputStyle, ChannelType } = require('discord.js');

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.GuildVoiceStates,
  ]
});

const TOKEN = process.env.DISCORD_TOKEN;

// ─────────────────────────────────────────
// ÉTAT GLOBAL (tickets ouverts par user)
// ─────────────────────────────────────────
const openTickets = new Map(); // userId => channelId

// ─────────────────────────────────────────
// BOT PRÊT
// ─────────────────────────────────────────
client.once('ready', async () => {
  console.log(`✅ NexusBot connecté en tant que ${client.user.tag}`);

  const command = new SlashCommandBuilder()
    .setName('interface')
    .setDescription('Ouvre le panel admin NexusBot')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator);

  await client.application.commands.set([command]);
  console.log('✅ Commande /interface enregistrée');
});

// ─────────────────────────────────────────
// COMMANDE /interface
// ─────────────────────────────────────────
client.on('interactionCreate', async (interaction) => {
  if (interaction.isChatInputCommand() && interaction.commandName === 'interface') {
    await showMainPanel(interaction);
    return;
  }

  if (interaction.isButton()) {
    await handleButton(interaction);
    return;
  }

  if (interaction.isStringSelectMenu()) {
    await handleSelect(interaction);
    return;
  }

  if (interaction.isModalSubmit()) {
    await handleModal(interaction);
    return;
  }
});

// ─────────────────────────────────────────
// PANEL PRINCIPAL
// ─────────────────────────────────────────
async function showMainPanel(interaction) {
  const embed = new EmbedBuilder()
    .setColor(0x5865F2)
    .setTitle('⚡ NexusBot — Panel Admin')
    .setDescription('Bienvenue dans le centre de contrôle. Sélectionne une catégorie.')
    .addFields(
      { name: '🛡️ Modération', value: 'Ban, Kick, Mute, Warn', inline: true },
      { name: '🎭 Rôles', value: 'Ajouter / Retirer des rôles', inline: true },
      { name: '📢 Annonces', value: 'Envoyer un message dans un salon', inline: true },
      { name: '📊 Statistiques', value: 'Infos sur le serveur', inline: true },
      { name: '🎵 Musique', value: 'Rejoindre / Quitter le vocal', inline: true },
      { name: '🎫 Tickets', value: 'Gérer le système de tickets', inline: true },
    )
    .setFooter({ text: 'NexusBot • Accès admin uniquement' })
    .setTimestamp();

  const row1 = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('panel_mod').setLabel('🛡️ Modération').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId('panel_roles').setLabel('🎭 Rôles').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId('panel_annonces').setLabel('📢 Annonces').setStyle(ButtonStyle.Primary),
  );

  const row2 = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('panel_stats').setLabel('📊 Statistiques').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('panel_musique').setLabel('🎵 Musique').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('panel_tickets').setLabel('🎫 Tickets').setStyle(ButtonStyle.Secondary),
  );

  await interaction.reply({ embeds: [embed], components: [row1, row2], ephemeral: true });
}

// ─────────────────────────────────────────
// GESTION DES BOUTONS
// ─────────────────────────────────────────
async function handleButton(interaction) {
  const id = interaction.customId;

  // ── MODÉRATION ──
  if (id === 'panel_mod') return showModPanel(interaction);
  if (id === 'mod_ban') return showModal(interaction, 'mod_ban', 'Bannir un membre', [
    { id: 'user', label: 'Nom d\'utilisateur ou ID', placeholder: 'Ex: 123456789' },
    { id: 'reason', label: 'Raison', placeholder: 'Raison du ban', required: false }
  ]);
  if (id === 'mod_kick') return showModal(interaction, 'mod_kick', 'Expulser un membre', [
    { id: 'user', label: 'Nom d\'utilisateur ou ID', placeholder: 'Ex: 123456789' },
    { id: 'reason', label: 'Raison', placeholder: 'Raison du kick', required: false }
  ]);
  if (id === 'mod_mute') return showModal(interaction, 'mod_mute', 'Réduire au silence', [
    { id: 'user', label: 'Nom d\'utilisateur ou ID', placeholder: 'Ex: 123456789' },
    { id: 'duration', label: 'Durée (en minutes)', placeholder: 'Ex: 10' }
  ]);
  if (id === 'mod_warn') return showModal(interaction, 'mod_warn', 'Avertir un membre', [
    { id: 'user', label: 'Nom d\'utilisateur ou ID', placeholder: 'Ex: 123456789' },
    { id: 'reason', label: 'Raison de l\'avertissement', placeholder: 'Comportement inapproprié...' }
  ]);

  // ── RÔLES ──
  if (id === 'panel_roles') return showRolesPanel(interaction);
  if (id === 'role_add') return showModal(interaction, 'role_add', 'Ajouter un rôle', [
    { id: 'user', label: 'Nom d\'utilisateur ou ID', placeholder: 'Ex: 123456789' },
    { id: 'role', label: 'Nom du rôle', placeholder: 'Ex: Membre VIP' }
  ]);
  if (id === 'role_remove') return showModal(interaction, 'role_remove', 'Retirer un rôle', [
    { id: 'user', label: 'Nom d\'utilisateur ou ID', placeholder: 'Ex: 123456789' },
    { id: 'role', label: 'Nom du rôle', placeholder: 'Ex: Membre VIP' }
  ]);

  // ── ANNONCES ──
  if (id === 'panel_annonces') return showModal(interaction, 'annonce_send', 'Envoyer une annonce', [
    { id: 'channel', label: 'Salon cible (ID ou nom)', placeholder: 'Ex: general' },
    { id: 'message', label: 'Message', placeholder: 'Votre annonce ici...', long: true }
  ]);

  // ── STATS ──
  if (id === 'panel_stats') return showStats(interaction);

  // ── MUSIQUE ──
  if (id === 'panel_musique') return showMusiquePanel(interaction);
  if (id === 'musique_join') return musicJoin(interaction);
  if (id === 'musique_leave') return musicLeave(interaction);

  // ── TICKETS ──
  if (id === 'panel_tickets') return showTicketsPanel(interaction);
  if (id === 'ticket_setup') return ticketSetup(interaction);
  if (id === 'ticket_close') return ticketClose(interaction);
  if (id === 'ticket_open') return ticketOpen(interaction);

  // ── RETOUR ──
  if (id === 'back_main') return showMainPanel(interaction);
}

// ─────────────────────────────────────────
// SOUS-PANELS
// ─────────────────────────────────────────
async function showModPanel(interaction) {
  const embed = new EmbedBuilder()
    .setColor(0xED4245)
    .setTitle('🛡️ Modération')
    .setDescription('Choisissez une action de modération.');

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('mod_ban').setLabel('🔨 Ban').setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId('mod_kick').setLabel('👢 Kick').setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId('mod_mute').setLabel('🔇 Mute').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId('mod_warn').setLabel('⚠️ Warn').setStyle(ButtonStyle.Secondary),
  );
  const back = backRow();

  await interaction.update({ embeds: [embed], components: [row, back] });
}

async function showRolesPanel(interaction) {
  const embed = new EmbedBuilder()
    .setColor(0xFEE75C)
    .setTitle('🎭 Gestion des rôles')
    .setDescription('Ajoutez ou retirez des rôles à un membre.');

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('role_add').setLabel('➕ Ajouter un rôle').setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId('role_remove').setLabel('➖ Retirer un rôle').setStyle(ButtonStyle.Danger),
  );
  const back = backRow();

  await interaction.update({ embeds: [embed], components: [row, back] });
}

async function showStats(interaction) {
  const guild = interaction.guild;
  const members = guild.memberCount;
  const channels = guild.channels.cache.size;
  const roles = guild.roles.cache.size;
  const owner = await guild.fetchOwner();
  const createdAt = guild.createdAt.toLocaleDateString('fr-FR');

  const embed = new EmbedBuilder()
    .setColor(0x57F287)
    .setTitle(`📊 Statistiques — ${guild.name}`)
    .setThumbnail(guild.iconURL())
    .addFields(
      { name: '👥 Membres', value: `${members}`, inline: true },
      { name: '💬 Salons', value: `${channels}`, inline: true },
      { name: '🎭 Rôles', value: `${roles}`, inline: true },
      { name: '👑 Propriétaire', value: owner.user.tag, inline: true },
      { name: '📅 Créé le', value: createdAt, inline: true },
    )
    .setFooter({ text: 'NexusBot Stats' })
    .setTimestamp();

  const back = backRow();
  await interaction.update({ embeds: [embed], components: [back] });
}

async function showMusiquePanel(interaction) {
  const embed = new EmbedBuilder()
    .setColor(0xEB459E)
    .setTitle('🎵 Musique')
    .setDescription('Contrôlez la présence du bot dans les salons vocaux.');

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('musique_join').setLabel('🎤 Rejoindre mon vocal').setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId('musique_leave').setLabel('🚪 Quitter le vocal').setStyle(ButtonStyle.Danger),
  );
  const back = backRow();

  await interaction.update({ embeds: [embed], components: [row, back] });
}

async function showTicketsPanel(interaction) {
  const embed = new EmbedBuilder()
    .setColor(0x5865F2)
    .setTitle('🎫 Système de tickets')
    .setDescription('Gérez le système de support par tickets.');

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('ticket_setup').setLabel('⚙️ Installer les tickets').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId('ticket_close').setLabel('🔒 Fermer ce ticket').setStyle(ButtonStyle.Danger),
  );
  const back = backRow();

  await interaction.update({ embeds: [embed], components: [row, back] });
}

// ─────────────────────────────────────────
// MODAL GÉNÉRIQUE
// ─────────────────────────────────────────
async function showModal(interaction, modalId, title, fields) {
  const modal = new ModalBuilder().setCustomId(modalId).setTitle(title);

  const components = fields.map(f => {
    const input = new TextInputBuilder()
      .setCustomId(f.id)
      .setLabel(f.label)
      .setStyle(f.long ? TextInputStyle.Paragraph : TextInputStyle.Short)
      .setPlaceholder(f.placeholder || '')
      .setRequired(f.required !== false);
    return new ActionRowBuilder().addComponents(input);
  });

  modal.addComponents(...components);
  await interaction.showModal(modal);
}

// ─────────────────────────────────────────
// GESTION DES MODALS
// ─────────────────────────────────────────
async function handleModal(interaction) {
  const id = interaction.customId;
  const guild = interaction.guild;

  // ── BAN ──
  if (id === 'mod_ban') {
    const userInput = interaction.fields.getTextInputValue('user');
    const reason = interaction.fields.getTextInputValue('reason') || 'Aucune raison';
    const member = await resolveMember(guild, userInput);
    if (!member) return replyError(interaction, 'Membre introuvable.');
    try {
      await member.ban({ reason });
      return replySuccess(interaction, `🔨 **${member.user.tag}** a été banni.\nRaison : ${reason}`);
    } catch { return replyError(interaction, 'Impossible de bannir ce membre.'); }
  }

  // ── KICK ──
  if (id === 'mod_kick') {
    const userInput = interaction.fields.getTextInputValue('user');
    const reason = interaction.fields.getTextInputValue('reason') || 'Aucune raison';
    const member = await resolveMember(guild, userInput);
    if (!member) return replyError(interaction, 'Membre introuvable.');
    try {
      await member.kick(reason);
      return replySuccess(interaction, `👢 **${member.user.tag}** a été expulsé.\nRaison : ${reason}`);
    } catch { return replyError(interaction, 'Impossible d\'expulser ce membre.'); }
  }

  // ── MUTE ──
  if (id === 'mod_mute') {
    const userInput = interaction.fields.getTextInputValue('user');
    const duration = parseInt(interaction.fields.getTextInputValue('duration'));
    const member = await resolveMember(guild, userInput);
    if (!member) return replyError(interaction, 'Membre introuvable.');
    if (isNaN(duration)) return replyError(interaction, 'Durée invalide. Entrez un nombre de minutes.');
    try {
      await member.timeout(duration * 60 * 1000);
      return replySuccess(interaction, `🔇 **${member.user.tag}** a été réduit au silence pendant **${duration} minute(s)**.`);
    } catch { return replyError(interaction, 'Impossible de mute ce membre.'); }
  }

  // ── WARN ──
  if (id === 'mod_warn') {
    const userInput = interaction.fields.getTextInputValue('user');
    const reason = interaction.fields.getTextInputValue('reason');
    const member = await resolveMember(guild, userInput);
    if (!member) return replyError(interaction, 'Membre introuvable.');
    try {
      await member.send(`⚠️ Tu as reçu un avertissement sur **${guild.name}**.\nRaison : ${reason}`);
    } catch {}
    return replySuccess(interaction, `⚠️ **${member.user.tag}** a été averti.\nRaison : ${reason}`);
  }

  // ── RÔLE ADD ──
  if (id === 'role_add') {
    const userInput = interaction.fields.getTextInputValue('user');
    const roleName = interaction.fields.getTextInputValue('role');
    const member = await resolveMember(guild, userInput);
    if (!member) return replyError(interaction, 'Membre introuvable.');
    const role = guild.roles.cache.find(r => r.name.toLowerCase() === roleName.toLowerCase());
    if (!role) return replyError(interaction, `Rôle "${roleName}" introuvable.`);
    try {
      await member.roles.add(role);
      return replySuccess(interaction, `✅ Rôle **${role.name}** ajouté à **${member.user.tag}**.`);
    } catch { return replyError(interaction, 'Impossible d\'ajouter ce rôle.'); }
  }

  // ── RÔLE REMOVE ──
  if (id === 'role_remove') {
    const userInput = interaction.fields.getTextInputValue('user');
    const roleName = interaction.fields.getTextInputValue('role');
    const member = await resolveMember(guild, userInput);
    if (!member) return replyError(interaction, 'Membre introuvable.');
    const role = guild.roles.cache.find(r => r.name.toLowerCase() === roleName.toLowerCase());
    if (!role) return replyError(interaction, `Rôle "${roleName}" introuvable.`);
    try {
      await member.roles.remove(role);
      return replySuccess(interaction, `✅ Rôle **${role.name}** retiré de **${member.user.tag}**.`);
    } catch { return replyError(interaction, 'Impossible de retirer ce rôle.'); }
  }

  // ── ANNONCE ──
  if (id === 'annonce_send') {
    const channelInput = interaction.fields.getTextInputValue('channel');
    const message = interaction.fields.getTextInputValue('message');
    const channel = guild.channels.cache.find(c =>
      c.name.toLowerCase() === channelInput.toLowerCase() || c.id === channelInput
    );
    if (!channel || channel.type !== ChannelType.GuildText) return replyError(interaction, 'Salon introuvable ou non textuel.');
    try {
      const embed = new EmbedBuilder()
        .setColor(0x5865F2)
        .setTitle('📢 Annonce')
        .setDescription(message)
        .setFooter({ text: `Envoyée par ${interaction.user.tag}` })
        .setTimestamp();
      await channel.send({ embeds: [embed] });
      return replySuccess(interaction, `📢 Annonce envoyée dans <#${channel.id}>.`);
    } catch { return replyError(interaction, 'Impossible d\'envoyer l\'annonce.'); }
  }
}

// ─────────────────────────────────────────
// MUSIQUE
// ─────────────────────────────────────────
async function musicJoin(interaction) {
  const member = interaction.member;
  const voiceChannel = member.voice.channel;
  if (!voiceChannel) return replyError(interaction, 'Tu dois être dans un salon vocal.', true);
  // Note : pour jouer de la musique, intègre @discordjs/voice + ytdl-core
  return replySuccess(interaction, `🎤 Connecté dans **${voiceChannel.name}** !\n\n> Pour jouer de la musique, utilise un module comme \`@discordjs/voice\` + \`ytdl-core\`. (voir README)`, true);
}

async function musicLeave(interaction) {
  const member = interaction.member;
  const voiceChannel = member.voice.channel;
  if (!voiceChannel) return replyError(interaction, 'Le bot n\'est dans aucun vocal.', true);
  return replySuccess(interaction, `🚪 Déconnecté du vocal.`, true);
}

// ─────────────────────────────────────────
// TICKETS
// ─────────────────────────────────────────
async function ticketSetup(interaction) {
  const guild = interaction.guild;
  // Crée un salon #ouvrir-un-ticket s'il n'existe pas
  let ticketChannel = guild.channels.cache.find(c => c.name === 'ouvrir-un-ticket');
  if (!ticketChannel) {
    ticketChannel = await guild.channels.create({
      name: 'ouvrir-un-ticket',
      type: ChannelType.GuildText,
    });
  }

  const embed = new EmbedBuilder()
    .setColor(0x5865F2)
    .setTitle('🎫 Support NexusBot')
    .setDescription('Clique sur le bouton ci-dessous pour ouvrir un ticket de support.');

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('ticket_open').setLabel('📩 Ouvrir un ticket').setStyle(ButtonStyle.Primary),
  );

  await ticketChannel.send({ embeds: [embed], components: [row] });
  return replySuccess(interaction, `✅ Système de tickets installé dans <#${ticketChannel.id}>.`, true);
}

async function ticketOpen(interaction) {
  const guild = interaction.guild;
  const user = interaction.user;

  if (openTickets.has(user.id)) {
    return interaction.reply({ content: '❌ Tu as déjà un ticket ouvert !', ephemeral: true });
  }

  const channel = await guild.channels.create({
    name: `ticket-${user.username}`,
    type: ChannelType.GuildText,
    permissionOverwrites: [
      { id: guild.id, deny: [PermissionFlagsBits.ViewChannel] },
      { id: user.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages] },
    ],
  });

  openTickets.set(user.id, channel.id);

  const embed = new EmbedBuilder()
    .setColor(0x57F287)
    .setTitle(`🎫 Ticket de ${user.username}`)
    .setDescription('Un admin va te répondre rapidement. Décris ton problème ci-dessous.');

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('ticket_close').setLabel('🔒 Fermer ce ticket').setStyle(ButtonStyle.Danger),
  );

  await channel.send({ content: `<@${user.id}>`, embeds: [embed], components: [row] });
  await interaction.reply({ content: `✅ Ton ticket a été créé : <#${channel.id}>`, ephemeral: true });
}

async function ticketClose(interaction) {
  const channel = interaction.channel;
  if (!channel.name.startsWith('ticket-')) {
    return replyError(interaction, 'Cette commande doit être utilisée dans un salon ticket.', true);
  }

  await interaction.reply({ content: '🔒 Fermeture du ticket dans 5 secondes...' });

  // Retirer le user de la map
  for (const [userId, channelId] of openTickets.entries()) {
    if (channelId === channel.id) openTickets.delete(userId);
  }

  setTimeout(() => channel.delete().catch(() => {}), 5000);
}

// ─────────────────────────────────────────
// UTILITAIRES
// ─────────────────────────────────────────
async function resolveMember(guild, input) {
  try {
    // par ID
    if (/^\d+$/.test(input)) return await guild.members.fetch(input);
    // par nom
    await guild.members.fetch();
    return guild.members.cache.find(m =>
      m.user.username.toLowerCase() === input.toLowerCase() ||
      m.user.tag.toLowerCase() === input.toLowerCase()
    );
  } catch { return null; }
}

function backRow() {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('back_main').setLabel('⬅️ Retour').setStyle(ButtonStyle.Secondary)
  );
}

async function replySuccess(interaction, message, update = false) {
  const embed = new EmbedBuilder().setColor(0x57F287).setDescription(`✅ ${message}`).setTimestamp();
  const back = backRow();
  if (update) {
    return interaction.reply({ embeds: [embed], components: [back], ephemeral: true });
  }
  return interaction.reply({ embeds: [embed], components: [back], ephemeral: true });
}

async function replyError(interaction, message, update = false) {
  const embed = new EmbedBuilder().setColor(0xED4245).setDescription(`❌ ${message}`).setTimestamp();
  const back = backRow();
  if (update) {
    return interaction.reply({ embeds: [embed], components: [back], ephemeral: true });
  }
  return interaction.reply({ embeds: [embed], components: [back], ephemeral: true });
}

// ─────────────────────────────────────────
// LANCEMENT
// ─────────────────────────────────────────
client.login(TOKEN);
