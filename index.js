const {
  Client, GatewayIntentBits, SlashCommandBuilder, ActionRowBuilder,
  ButtonBuilder, ButtonStyle, EmbedBuilder, PermissionFlagsBits,
  ModalBuilder, TextInputBuilder, TextInputStyle, ChannelType,
  StringSelectMenuBuilder, UserSelectMenuBuilder, RoleSelectMenuBuilder
} = require('discord.js');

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
// ÉTAT GLOBAL
// ─────────────────────────────────────────
const openTickets = new Map();   // userId => channelId
const xpData      = new Map();   // userId => { xp, level }
const giveaways   = new Map();   // messageId => { prize, endTime, channelId, participants: Set }
const warnData    = new Map();   // userId => [reasons]
const pendingAction = new Map(); // userId => { action, targetId }
const msgData     = new Map();   // userId => messageCount

// ── Sécurité ──
const spamTracker  = new Map(); // userId => { count, lastMsg, timeout }
const secConfig    = {
  antiSpam:    true,   // actif par défaut
  antiInvite:  true,   // actif par défaut
  spamLimit:   5,      // nb messages en 5s avant sanction
};

// ── Tickets config ──
const ticketConfig = {
  channelId:    null,  // salon où mettre le bouton
  staffRoleId:  null,  // rôle qui voit les tickets
  welcomeMsg:   'Décris ton problème, un membre du staff va te répondre rapidement !',
};

// ── Bienvenue / Au revoir ──
const welcomeConfig = {
  channelId:  null,
  message:    'Bienvenue sur le serveur {user} ! Tu es le membre n°{count} 🎉',
  enabled:    false,
};
const goodbyeConfig = {
  channelId:  null,
  message:    'Au revoir {user}, on espère te revoir bientôt 👋',
  enabled:    false,
};

// ─────────────────────────────────────────
// ENREGISTREMENT DES COMMANDES
// ─────────────────────────────────────────
client.once('ready', async () => {
  console.log(`✅ NexusBot connecté en tant que ${client.user.tag}`);

  const commands = [
    new SlashCommandBuilder()
      .setName('interface')
      .setDescription('Ouvre le panel admin NexusBot')
      .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),

    new SlashCommandBuilder()
      .setName('menu')
      .setDescription('Ouvre le menu NexusBot (tout le monde)'),

    new SlashCommandBuilder()
      .setName('profil')
      .setDescription('Affiche ton profil et tes stats XP'),

    new SlashCommandBuilder()
      .setName('top')
      .setDescription('Classement XP du serveur'),

    new SlashCommandBuilder()
      .setName('8ball')
      .setDescription('Pose une question à la boule magique')
      .addStringOption(o => o.setName('question').setDescription('Ta question').setRequired(true)),

    new SlashCommandBuilder()
      .setName('pile')
      .setDescription('Lance une pièce (pile ou face)'),

    new SlashCommandBuilder()
      .setName('de')
      .setDescription('Lance un dé')
      .addIntegerOption(o => o.setName('faces').setDescription('Nombre de faces (défaut: 6)').setRequired(false)),

    new SlashCommandBuilder()
      .setName('blague')
      .setDescription('Affiche une blague aléatoire'),

    new SlashCommandBuilder()
      .setName('heure')
      .setDescription('Affiche l\'heure et la date actuelles'),

    new SlashCommandBuilder()
      .setName('giveaway')
      .setDescription('Lance un giveaway (admin)')
      .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
      .addStringOption(o => o.setName('lot').setDescription('Ce qu\'on gagne').setRequired(true))
      .addIntegerOption(o => o.setName('duree').setDescription('Durée en minutes').setRequired(true)),

    new SlashCommandBuilder()
      .setName('topmsg')
      .setDescription('Classement des membres les plus actifs (messages envoyés)'),

    new SlashCommandBuilder()
      .setName('sondage')
      .setDescription('Créer un sondage rapide (admin)')
      .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
      .addStringOption(o => o.setName('question').setDescription('La question du sondage').setRequired(true))
      .addStringOption(o => o.setName('choix1').setDescription('Premier choix').setRequired(true))
      .addStringOption(o => o.setName('choix2').setDescription('Deuxième choix').setRequired(true))
      .addStringOption(o => o.setName('choix3').setDescription('Troisième choix (optionnel)').setRequired(false))
      .addStringOption(o => o.setName('choix4').setDescription('Quatrième choix (optionnel)').setRequired(false)),

    new SlashCommandBuilder()
      .setName('securite')
      .setDescription('Configurer la sécurité du serveur (anti-spam, anti-invite)')
      .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),

    new SlashCommandBuilder()
      .setName('bienvenue')
      .setDescription('Configurer le message de bienvenue')
      .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),

    new SlashCommandBuilder()
      .setName('aurevoir')
      .setDescription('Configurer le message d\'au revoir')
      .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),

    new SlashCommandBuilder()
      .setName('tickets-config')
      .setDescription('Configurer le système de tickets')
      .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),
  ];

  await client.application.commands.set(commands);
  console.log('✅ Toutes les commandes enregistrées');
});

// ─────────────────────────────────────────
// XP — GAIN AU MESSAGE
// ─────────────────────────────────────────
const xpCooldown = new Set();

client.on('messageCreate', async (message) => {
  if (message.author.bot || !message.guild) return;
  const userId = message.author.id;

  // Comptage des messages
  msgData.set(userId, (msgData.get(userId) || 0) + 1);

  // ── ANTI-INVITE ──
  if (secConfig.antiInvite) {
    const inviteRegex = /(discord\.gg\/|discord\.com\/invite\/)/i;
    if (inviteRegex.test(message.content)) {
      const member = message.member;
      if (!member.permissions.has(PermissionFlagsBits.Administrator)) {
        await message.delete().catch(() => {});
        const warn = await message.channel.send(`⚠️ <@${userId}> Les invitations Discord sont interdites sur ce serveur !`);
        setTimeout(() => warn.delete().catch(() => {}), 5000);
        return;
      }
    }
  }

  // ── ANTI-SPAM ──
  if (secConfig.antiSpam) {
    const now = Date.now();
    const tracker = spamTracker.get(userId) || { count: 0, lastMsg: now };

    if (now - tracker.lastMsg < 5000) {
      tracker.count++;
    } else {
      tracker.count = 1;
    }
    tracker.lastMsg = now;
    spamTracker.set(userId, tracker);

    if (tracker.count >= secConfig.spamLimit) {
      const member = message.member;
      if (!member.permissions.has(PermissionFlagsBits.Administrator)) {
        // Supprimer les messages récents
        const msgs = await message.channel.messages.fetch({ limit: 10 }).catch(() => null);
        if (msgs) {
          const toDelete = msgs.filter(m => m.author.id === userId);
          await message.channel.bulkDelete(toDelete).catch(() => {});
        }
        // Avertissement
        const warns = warnData.get(userId) || [];
        warns.push('Anti-spam automatique');
        warnData.set(userId, warns);

        tracker.count = 0;
        spamTracker.set(userId, tracker);

        const warn = await message.channel.send(`🚨 <@${userId}> **Stop au spam !** Tes messages ont été supprimés. (Avert. ${warns.length})`);
        setTimeout(() => warn.delete().catch(() => {}), 6000);
        return;
      }
    }
  }

  if (xpCooldown.has(userId)) return;
  xpCooldown.add(userId);
  setTimeout(() => xpCooldown.delete(userId), 60000);

  const data = xpData.get(userId) || { xp: 0, level: 1 };
  data.xp += Math.floor(Math.random() * 10) + 5;

  const xpNeeded = data.level * 100;
  if (data.xp >= xpNeeded) {
    data.xp -= xpNeeded;
    data.level++;
    message.channel.send(`🎉 Félicitations ${message.author} ! Tu passes au **niveau ${data.level}** !`);
  }
  xpData.set(userId, data);
});

// ─────────────────────────────────────────
// BIENVENUE / AU REVOIR
// ─────────────────────────────────────────
client.on('guildMemberAdd', async (member) => {
  const guild = member.guild;

  if (welcomeConfig.enabled && welcomeConfig.channelId) {
    const channel = guild.channels.cache.get(welcomeConfig.channelId);
    if (channel) {
      const msg = welcomeConfig.message
        .replace('{user}', `<@${member.id}>`)
        .replace('{username}', member.user.username)
        .replace('{server}', guild.name)
        .replace('{count}', guild.memberCount);
      const embed = new EmbedBuilder()
        .setColor(0x57F287)
        .setTitle(`👋 Bienvenue sur ${guild.name} !`)
        .setDescription(msg)
        .setThumbnail(member.user.displayAvatarURL())
        .setTimestamp();
      channel.send({ embeds: [embed] });
    }
  } else {
    // Fallback si pas configuré
    const channel = guild.channels.cache.find(c => ['bienvenue','welcome','général','general'].includes(c.name));
    if (channel) {
      const embed = new EmbedBuilder()
        .setColor(0x57F287)
        .setTitle(`👋 Bienvenue sur ${guild.name} !`)
        .setDescription(`Salut <@${member.id}> ! Tu es le **${guild.memberCount}ème membre**. Bonne arrivée !`)
        .setThumbnail(member.user.displayAvatarURL())
        .setTimestamp();
      channel.send({ embeds: [embed] });
    }
  }
});

client.on('guildMemberRemove', async (member) => {
  const guild = member.guild;
  if (!goodbyeConfig.enabled || !goodbyeConfig.channelId) return;
  const channel = guild.channels.cache.get(goodbyeConfig.channelId);
  if (!channel) return;
  const msg = goodbyeConfig.message
    .replace('{user}', member.user.username)
    .replace('{username}', member.user.username)
    .replace('{server}', guild.name);
  const embed = new EmbedBuilder()
    .setColor(0xED4245)
    .setTitle(`👋 Au revoir !`)
    .setDescription(msg)
    .setThumbnail(member.user.displayAvatarURL())
    .setTimestamp();
  channel.send({ embeds: [embed] });
});

// ─────────────────────────────────────────
// INTERACTIONS
// ─────────────────────────────────────────
client.on('interactionCreate', async (interaction) => {
  try {
    if (interaction.isChatInputCommand())  return handleCommand(interaction);
    if (interaction.isButton())            return handleButton(interaction);
    if (interaction.isModalSubmit())       return handleModal(interaction);
    if (interaction.isStringSelectMenu())  return handleStringSelect(interaction);
    if (interaction.isUserSelectMenu())    return handleUserSelect(interaction);
    if (interaction.isRoleSelectMenu())    return handleRoleSelect(interaction);
    if (interaction.isChannelSelectMenu()) return handleChannelSelect(interaction);
  } catch (e) { console.error(e); }
});

// ─────────────────────────────────────────
// COMMANDES SLASH
// ─────────────────────────────────────────
async function handleCommand(interaction) {
  const cmd = interaction.commandName;

  if (cmd === 'interface') return showMainPanel(interaction);
  if (cmd === 'menu')      return showUserMenu(interaction);

  if (cmd === 'profil') {
    const userId = interaction.user.id;
    const data = xpData.get(userId) || { xp: 0, level: 1 };
    const xpNeeded = data.level * 100;
    const warns = (warnData.get(userId) || []).length;
    const filled = Math.round((data.xp / xpNeeded) * 10);
    const bar = '█'.repeat(filled) + '░'.repeat(10 - filled);
    const embed = new EmbedBuilder()
      .setColor(0x5865F2)
      .setTitle(`👤 Profil de ${interaction.user.username}`)
      .setThumbnail(interaction.user.displayAvatarURL())
      .addFields(
        { name: '⭐ Niveau', value: `${data.level}`, inline: true },
        { name: '✨ XP', value: `${data.xp} / ${xpNeeded}`, inline: true },
        { name: '⚠️ Avertissements', value: `${warns}`, inline: true },
        { name: '📊 Progression', value: `\`[${bar}]\`` },
      )
      .setFooter({ text: 'Chatte pour gagner de l\'XP !' }).setTimestamp();
    return interaction.reply({ embeds: [embed] });
  }

  if (cmd === 'top') {
    const sorted = [...xpData.entries()]
      .sort((a, b) => (b[1].level * 100 + b[1].xp) - (a[1].level * 100 + a[1].xp))
      .slice(0, 10);
    if (sorted.length === 0) return interaction.reply({ content: '❌ Personne n\'a encore d\'XP !', ephemeral: true });
    const medals = ['🥇','🥈','🥉'];
    const lines = sorted.map(([id, d], i) => `${medals[i] || `**${i+1}.**`} <@${id}> — Niveau **${d.level}** (${d.xp} XP)`);
    const embed = new EmbedBuilder().setColor(0xFEE75C).setTitle('🏆 Classement XP').setDescription(lines.join('\n')).setTimestamp();
    return interaction.reply({ embeds: [embed] });
  }

  if (cmd === '8ball') {
    const question = interaction.options.getString('question');
    const reponses = [
      '✅ Oui, absolument !','✅ C\'est certain.','✅ Sans aucun doute.','✅ Très probablement.',
      '🤔 Peut-être...','🤔 Je ne suis pas sûr.','🤔 Difficile à dire.',
      '❌ Je ne pense pas.','❌ Très peu probable.','❌ Non, certainement pas.',
      '🔮 Les étoiles ne le savent pas encore.','🔮 Demande à nouveau plus tard.',
    ];
    const rep = reponses[Math.floor(Math.random() * reponses.length)];
    const embed = new EmbedBuilder().setColor(0x5865F2).setTitle('🎱 Boule Magique')
      .addFields({ name: '❓ Question', value: question }, { name: '🔮 Réponse', value: rep });
    return interaction.reply({ embeds: [embed] });
  }

  if (cmd === 'pile') {
    const result = Math.random() < 0.5 ? '🪙 PILE' : '🪙 FACE';
    return interaction.reply({ embeds: [new EmbedBuilder().setColor(0xFEE75C).setTitle('Lancer de pièce').setDescription(`Résultat : **${result}**`)] });
  }

  if (cmd === 'de') {
    const faces = interaction.options.getInteger('faces') || 6;
    if (faces < 2 || faces > 1000) return interaction.reply({ content: '❌ Entre 2 et 1000 faces.', ephemeral: true });
    const result = Math.floor(Math.random() * faces) + 1;
    return interaction.reply({ embeds: [new EmbedBuilder().setColor(0xEB459E).setTitle(`🎲 Dé à ${faces} faces`).setDescription(`Tu as obtenu : **${result}**`)] });
  }

  if (cmd === 'blague') {
    const blagues = [
      { q: 'Pourquoi les plongeurs plongent-ils toujours en arrière ?', r: 'Parce que s\'ils plongeaient en avant, ils tomberaient dans le bateau !' },
      { q: 'Qu\'est-ce qu\'un crocodile qui surveille la cour d\'école ?', r: 'Un sac à dents !' },
      { q: 'Pourquoi les lions mangent-ils cru ?', r: 'Parce qu\'ils ne savent pas cuisiner !' },
      { q: 'Qu\'est-ce qu\'un boomerang qui ne revient pas ?', r: 'Un bâton !' },
      { q: 'Quel est le comble pour un électricien ?', r: 'De ne pas être au courant !' },
      { q: 'Comment appelle-t-on un chat qui mange des citrons ?', r: 'Un chat-grin !' },
    ];
    const b = blagues[Math.floor(Math.random() * blagues.length)];
    return interaction.reply({ embeds: [new EmbedBuilder().setColor(0x57F287).setTitle('😂 Blague du moment')
      .addFields({ name: '❓', value: b.q }, { name: '😄', value: b.r })] });
  }

  if (cmd === 'heure') {
    const now = new Date();
    return interaction.reply({ embeds: [new EmbedBuilder().setColor(0x5865F2).setTitle('🕐 Heure & Date')
      .addFields(
        { name: '📅 Date', value: now.toLocaleDateString('fr-FR', { weekday:'long', year:'numeric', month:'long', day:'numeric' }), inline: true },
        { name: '🕐 Heure (UTC)', value: now.toLocaleTimeString('fr-FR'), inline: true },
      ).setTimestamp()] });
  }

  if (cmd === 'giveaway') {
    const lot = interaction.options.getString('lot');
    const duree = interaction.options.getInteger('duree');
    const endTime = Date.now() + duree * 60 * 1000;
    const embed = new EmbedBuilder().setColor(0xFEE75C).setTitle('🎉 GIVEAWAY !')
      .setDescription(`**Lot :** ${lot}\n**Durée :** ${duree} minute(s)\n\nClique sur 🎉 pour participer !`)
      .setFooter({ text: `Se termine dans ${duree} min` }).setTimestamp(endTime);
    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('giveaway_join').setLabel('🎉 Participer').setStyle(ButtonStyle.Primary),
    );
    const msg = await interaction.reply({ embeds: [embed], components: [row], fetchReply: true });
    giveaways.set(msg.id, { prize: lot, endTime, channelId: interaction.channelId, participants: new Set() });

    setTimeout(async () => {
      const gw = giveaways.get(msg.id);
      if (!gw) return;
      const channel = await client.channels.fetch(gw.channelId).catch(() => null);
      if (!channel) return;
      const participants = [...gw.participants];
      const resultEmbed = new EmbedBuilder().setColor(0xFEE75C).setTitle('🎉 Giveaway terminé !');
      if (participants.length === 0) {
        resultEmbed.setDescription(`Personne n\'a participé au giveaway pour **${gw.prize}**. 😢`);
      } else {
        const winner = participants[Math.floor(Math.random() * participants.length)];
        resultEmbed.setDescription(`🏆 Le gagnant du lot **${gw.prize}** est <@${winner}> !`);
        channel.send(`🎉 <@${winner}> a gagné **${gw.prize}** !`);
      }
      try { const m = await channel.messages.fetch(msg.id); await m.edit({ embeds: [resultEmbed], components: [] }); } catch {}
      giveaways.delete(msg.id);
    }, duree * 60 * 1000);
  }

  // ── CLASSEMENT MESSAGES ──
  if (cmd === 'topmsg') {
    const sorted = [...msgData.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10);

    if (sorted.length === 0) return interaction.reply({ content: '❌ Aucun message enregistré pour l\'instant !', ephemeral: true });

    const medals = ['🥇','🥈','🥉'];
    const lines = sorted.map(([id, count], i) =>
      `${medals[i] || `**${i+1}.**`} <@${id}> — **${count}** message${count > 1 ? 's' : ''}`
    );

    const embed = new EmbedBuilder()
      .setColor(0x5865F2)
      .setTitle('💬 Classement des messages')
      .setDescription(lines.join('\n'))
      .setFooter({ text: 'Comptage depuis le dernier démarrage du bot' })
      .setTimestamp();

    return interaction.reply({ embeds: [embed] });
  }

  // ── SONDAGE ──
  if (cmd === 'sondage') {
    const question = interaction.options.getString('question');
    const choix = [
      interaction.options.getString('choix1'),
      interaction.options.getString('choix2'),
      interaction.options.getString('choix3'),
      interaction.options.getString('choix4'),
    ].filter(Boolean);

    const emojis = ['1️⃣','2️⃣','3️⃣','4️⃣'];
    const description = choix.map((c, i) => `${emojis[i]} ${c}`).join('\n\n');

    const embed = new EmbedBuilder()
      .setColor(0x5865F2)
      .setTitle(`📝 Sondage`)
      .setDescription(`**${question}**\n\n${description}`)
      .setFooter({ text: `Sondage créé par ${interaction.user.username}` })
      .setTimestamp();

    const msg = await interaction.reply({ embeds: [embed], fetchReply: true });

    // Ajouter les réactions automatiquement
    for (let i = 0; i < choix.length; i++) {
      await msg.react(emojis[i]);
    }
  }
}

// ─────────────────────────────────────────
// MENU UTILISATEUR (tout le monde)
// ─────────────────────────────────────────
async function showUserMenu(interaction) {
  const embed = new EmbedBuilder()
    .setColor(0x5865F2)
    .setTitle('⚡ NexusBot — Menu')
    .setDescription('Choisis une action dans le menu ci-dessous.')
    .setFooter({ text: 'NexusBot • Disponible pour tous' });

  const menu = new StringSelectMenuBuilder()
    .setCustomId('user_menu')
    .setPlaceholder('🎮 Que veux-tu faire ?')
    .addOptions([
      { label: '👤 Mon profil', description: 'Voir ton niveau et ton XP', value: 'profil', emoji: '👤' },
      { label: '🏆 Classement XP', description: 'Top 10 du serveur', value: 'top', emoji: '🏆' },
      { label: '🎱 Boule magique', description: 'Pose une question', value: '8ball', emoji: '🎱' },
      { label: '🪙 Pile ou face', description: 'Lance une pièce', value: 'pile', emoji: '🪙' },
      { label: '🎲 Lancer un dé', description: 'Dé à 6 faces', value: 'de', emoji: '🎲' },
      { label: '😂 Blague', description: 'Une blague aléatoire', value: 'blague', emoji: '😂' },
      { label: '🕐 Heure & Date', description: 'Heure et date actuelles', value: 'heure', emoji: '🕐' },
      { label: '💬 Top messages', description: 'Les membres les plus actifs', value: 'topmsg', emoji: '💬' },
    ]);

  const row = new ActionRowBuilder().addComponents(menu);
  await interaction.reply({ embeds: [embed], components: [row], ephemeral: true });
}

// ─────────────────────────────────────────
// MENU DÉROULANT — STRING SELECT
// ─────────────────────────────────────────
async function handleStringSelect(interaction) {
  const id = interaction.customId;

  // Menu utilisateur
  if (id === 'user_menu') {
    const val = interaction.values[0];
    if (val === 'profil') {
      const data = xpData.get(interaction.user.id) || { xp: 0, level: 1 };
      const xpNeeded = data.level * 100;
      const warns = (warnData.get(interaction.user.id) || []).length;
      const filled = Math.round((data.xp / xpNeeded) * 10);
      const bar = '█'.repeat(filled) + '░'.repeat(10 - filled);
      const embed = new EmbedBuilder().setColor(0x5865F2).setTitle(`👤 Profil de ${interaction.user.username}`)
        .setThumbnail(interaction.user.displayAvatarURL())
        .addFields(
          { name: '⭐ Niveau', value: `${data.level}`, inline: true },
          { name: '✨ XP', value: `${data.xp} / ${xpNeeded}`, inline: true },
          { name: '⚠️ Avertissements', value: `${warns}`, inline: true },
          { name: '📊 Progression', value: `\`[${bar}]\`` },
        ).setTimestamp();
      return interaction.reply({ embeds: [embed], ephemeral: true });
    }
    if (val === 'top') {
      const sorted = [...xpData.entries()].sort((a,b)=>(b[1].level*100+b[1].xp)-(a[1].level*100+a[1].xp)).slice(0,10);
      if (!sorted.length) return interaction.reply({ content: '❌ Personne n\'a encore d\'XP !', ephemeral: true });
      const medals = ['🥇','🥈','🥉'];
      const lines = sorted.map(([id,d],i)=>`${medals[i]||`**${i+1}.**`} <@${id}> — Niveau **${d.level}** (${d.xp} XP)`);
      return interaction.reply({ embeds: [new EmbedBuilder().setColor(0xFEE75C).setTitle('🏆 Classement XP').setDescription(lines.join('\n'))], ephemeral: true });
    }
    if (val === '8ball') {
      const modal = new ModalBuilder().setCustomId('modal_8ball').setTitle('🎱 Boule Magique');
      modal.addComponents(new ActionRowBuilder().addComponents(
        new TextInputBuilder().setCustomId('question').setLabel('Ta question').setStyle(TextInputStyle.Short).setPlaceholder('Est-ce que...').setRequired(true)
      ));
      return interaction.showModal(modal);
    }
    if (val === 'pile') {
      const result = Math.random() < 0.5 ? '🪙 PILE' : '🪙 FACE';
      return interaction.reply({ embeds: [new EmbedBuilder().setColor(0xFEE75C).setTitle('Lancer de pièce').setDescription(`Résultat : **${result}**`)], ephemeral: true });
    }
    if (val === 'de') {
      const result = Math.floor(Math.random() * 6) + 1;
      return interaction.reply({ embeds: [new EmbedBuilder().setColor(0xEB459E).setTitle('🎲 Dé à 6 faces').setDescription(`Tu as obtenu : **${result}**`)], ephemeral: true });
    }
    if (val === 'blague') {
      const blagues = [
        { q: 'Pourquoi les plongeurs plongent-ils toujours en arrière ?', r: 'Parce que s\'ils plongeaient en avant, ils tomberaient dans le bateau !' },
        { q: 'Qu\'est-ce qu\'un crocodile qui surveille la cour d\'école ?', r: 'Un sac à dents !' },
        { q: 'Pourquoi les lions mangent-ils cru ?', r: 'Parce qu\'ils ne savent pas cuisiner !' },
        { q: 'Qu\'est-ce qu\'un boomerang qui ne revient pas ?', r: 'Un bâton !' },
        { q: 'Quel est le comble pour un électricien ?', r: 'De ne pas être au courant !' },
        { q: 'Comment appelle-t-on un chat qui mange des citrons ?', r: 'Un chat-grin !' },
      ];
      const b = blagues[Math.floor(Math.random() * blagues.length)];
      return interaction.reply({ embeds: [new EmbedBuilder().setColor(0x57F287).setTitle('😂 Blague du moment')
        .addFields({ name: '❓', value: b.q }, { name: '😄', value: b.r })], ephemeral: true });
    }
    if (val === 'heure') {
      const now = new Date();
      return interaction.reply({ embeds: [new EmbedBuilder().setColor(0x5865F2).setTitle('🕐 Heure & Date')
        .addFields(
          { name: '📅 Date', value: now.toLocaleDateString('fr-FR', { weekday:'long', year:'numeric', month:'long', day:'numeric' }), inline: true },
          { name: '🕐 Heure (UTC)', value: now.toLocaleTimeString('fr-FR'), inline: true },
        ).setTimestamp()], ephemeral: true });
    }
    if (val === 'topmsg') {
      const sorted = [...msgData.entries()].sort((a,b) => b[1]-a[1]).slice(0,10);
      if (!sorted.length) return interaction.reply({ content: '❌ Aucun message enregistré pour l\'instant !', ephemeral: true });
      const medals = ['🥇','🥈','🥉'];
      const lines = sorted.map(([id, count], i) => `${medals[i]||`**${i+1}.**`} <@${id}> — **${count}** message${count>1?'s':''}`);
      return interaction.reply({ embeds: [new EmbedBuilder().setColor(0x5865F2).setTitle('💬 Classement des messages').setDescription(lines.join('\n')).setTimestamp()], ephemeral: true });
    }
  }

  // Menu action modération (choix de l'action)
  if (id === 'mod_action_select') {
    const action = interaction.values[0];
    // On garde l'action en attente, puis on demande de choisir le membre
    pendingAction.set(interaction.user.id, { action });

    const embed = new EmbedBuilder().setColor(0xED4245)
      .setTitle('🛡️ Modération — Choisir un membre')
      .setDescription('Sélectionne le membre à sanctionner :');

    const userSelect = new UserSelectMenuBuilder()
      .setCustomId('mod_user_select')
      .setPlaceholder('Choisir un membre...');

    return interaction.update({ embeds: [embed], components: [new ActionRowBuilder().addComponents(userSelect), backRow()] });
  }

  // Menu durée mute
  if (id === 'mod_mute_duration') {
    const pending = pendingAction.get(interaction.user.id);
    if (!pending || !pending.targetId) return;
    const duration = parseInt(interaction.values[0]);
    const guild = interaction.guild;
    const member = await guild.members.fetch(pending.targetId).catch(() => null);
    if (!member) return replyError(interaction, 'Membre introuvable.', true);
    try {
      await member.timeout(duration * 60 * 1000);
      pendingAction.delete(interaction.user.id);
      return replySuccess(interaction, `🔇 **${member.user.tag}** réduit au silence pendant **${duration} minute(s)**.`, true);
    } catch { return replyError(interaction, 'Impossible de mute ce membre.', true); }
  }

  // Menu salon annonce
  if (id === 'annonce_channel_select') {
    // handled by handleChannelSelect
  }
}

// ─────────────────────────────────────────
// USER SELECT — choix du membre pour la modé
// ─────────────────────────────────────────
async function handleUserSelect(interaction) {
  if (interaction.customId === 'mod_user_select') {
    const targetId = interaction.values[0];
    const pending = pendingAction.get(interaction.user.id) || {};
    pending.targetId = targetId;
    pendingAction.set(interaction.user.id, pending);

    const action = pending.action;
    const guild = interaction.guild;
    const member = await guild.members.fetch(targetId).catch(() => null);
    if (!member) return replyError(interaction, 'Membre introuvable.', true);

    // BAN
    if (action === 'ban') {
      const modal = new ModalBuilder().setCustomId('modal_ban').setTitle(`Bannir ${member.user.username}`);
      modal.addComponents(new ActionRowBuilder().addComponents(
        new TextInputBuilder().setCustomId('reason').setLabel('Raison du ban')
          .setStyle(TextInputStyle.Short).setPlaceholder('Raison...').setRequired(false)
      ));
      return interaction.showModal(modal);
    }

    // KICK
    if (action === 'kick') {
      const modal = new ModalBuilder().setCustomId('modal_kick').setTitle(`Expulser ${member.user.username}`);
      modal.addComponents(new ActionRowBuilder().addComponents(
        new TextInputBuilder().setCustomId('reason').setLabel('Raison du kick')
          .setStyle(TextInputStyle.Short).setPlaceholder('Raison...').setRequired(false)
      ));
      return interaction.showModal(modal);
    }

    // WARN
    if (action === 'warn') {
      const modal = new ModalBuilder().setCustomId('modal_warn').setTitle(`Avertir ${member.user.username}`);
      modal.addComponents(new ActionRowBuilder().addComponents(
        new TextInputBuilder().setCustomId('reason').setLabel('Raison de l\'avertissement')
          .setStyle(TextInputStyle.Short).setPlaceholder('Comportement...').setRequired(true)
      ));
      return interaction.showModal(modal);
    }

    // MUTE — menu déroulant pour la durée
    if (action === 'mute') {
      const embed = new EmbedBuilder().setColor(0xED4245)
        .setTitle(`🔇 Mute — ${member.user.username}`)
        .setDescription('Choisis la durée du mute :');

      const durationSelect = new StringSelectMenuBuilder()
        .setCustomId('mod_mute_duration')
        .setPlaceholder('Choisir une durée...')
        .addOptions([
          { label: '5 minutes', value: '5', emoji: '⏱️' },
          { label: '10 minutes', value: '10', emoji: '⏱️' },
          { label: '30 minutes', value: '30', emoji: '⏱️' },
          { label: '1 heure', value: '60', emoji: '🕐' },
          { label: '6 heures', value: '360', emoji: '🕐' },
          { label: '12 heures', value: '720', emoji: '🕐' },
          { label: '24 heures', value: '1440', emoji: '📅' },
          { label: '7 jours', value: '10080', emoji: '📅' },
        ]);

      return interaction.update({ embeds: [embed], components: [new ActionRowBuilder().addComponents(durationSelect), backRow()] });
    }
  }

  // ROLE ADD — choisir le membre
  if (interaction.customId === 'role_add_user') {
    const targetId = interaction.values[0];
    pendingAction.set(interaction.user.id, { action: 'role_add', targetId });
    const embed = new EmbedBuilder().setColor(0xFEE75C).setTitle('🎭 Ajouter un rôle').setDescription('Maintenant, choisis le rôle à ajouter :');
    const roleSelect = new RoleSelectMenuBuilder().setCustomId('role_add_select').setPlaceholder('Choisir un rôle...');
    return interaction.update({ embeds: [embed], components: [new ActionRowBuilder().addComponents(roleSelect), backRow()] });
  }

  // ROLE REMOVE — choisir le membre
  if (interaction.customId === 'role_remove_user') {
    const targetId = interaction.values[0];
    pendingAction.set(interaction.user.id, { action: 'role_remove', targetId });
    const embed = new EmbedBuilder().setColor(0xFEE75C).setTitle('🎭 Retirer un rôle').setDescription('Maintenant, choisis le rôle à retirer :');
    const roleSelect = new RoleSelectMenuBuilder().setCustomId('role_remove_select').setPlaceholder('Choisir un rôle...');
    return interaction.update({ embeds: [embed], components: [new ActionRowBuilder().addComponents(roleSelect), backRow()] });
  }
}

// ─────────────────────────────────────────
// ROLE SELECT
// ─────────────────────────────────────────
async function handleRoleSelect(interaction) {
  const pending = pendingAction.get(interaction.user.id);
  if (!pending) return;
  const guild = interaction.guild;
  const member = await guild.members.fetch(pending.targetId).catch(() => null);
  if (!member) return replyError(interaction, 'Membre introuvable.', true);
  const roleId = interaction.values[0];
  const role = guild.roles.cache.get(roleId);
  if (!role) return replyError(interaction, 'Rôle introuvable.', true);

  if (interaction.customId === 'role_add_select') {
    try {
      await member.roles.add(role);
      pendingAction.delete(interaction.user.id);
      return replySuccess(interaction, `✅ Rôle **${role.name}** ajouté à **${member.user.tag}**.`, true);
    } catch { return replyError(interaction, 'Impossible d\'ajouter ce rôle.', true); }
  }

  if (interaction.customId === 'role_remove_select') {
    try {
      await member.roles.remove(role);
      pendingAction.delete(interaction.user.id);
      return replySuccess(interaction, `✅ Rôle **${role.name}** retiré de **${member.user.tag}**.`, true);
    } catch { return replyError(interaction, 'Impossible de retirer ce rôle.', true); }
  }
}

// ─────────────────────────────────────────
// CHANNEL SELECT — annonces
// ─────────────────────────────────────────
async function handleChannelSelect(interaction) {
  if (interaction.customId === 'annonce_channel_select') {
    const channelId = interaction.values[0];
    pendingAction.set(interaction.user.id, { action: 'annonce', channelId });
    const modal = new ModalBuilder().setCustomId('modal_annonce').setTitle('📢 Rédiger l\'annonce');
    modal.addComponents(new ActionRowBuilder().addComponents(
      new TextInputBuilder().setCustomId('message').setLabel('Ton annonce')
        .setStyle(TextInputStyle.Paragraph).setPlaceholder('Écris ton annonce ici...').setRequired(true)
    ));
    return interaction.showModal(modal);
  }
}

// ─────────────────────────────────────────
// MODALS
// ─────────────────────────────────────────
async function handleModal(interaction) {
  const id = interaction.customId;
  const guild = interaction.guild;
  const pending = pendingAction.get(interaction.user.id);

  if (id === 'modal_8ball') {
    const question = interaction.fields.getTextInputValue('question');
    const reponses = [
      '✅ Oui, absolument !','✅ C\'est certain.','✅ Sans aucun doute.',
      '🤔 Peut-être...','🤔 Difficile à dire.',
      '❌ Je ne pense pas.','❌ Non, certainement pas.',
      '🔮 Les étoiles ne le savent pas encore.','🔮 Demande à nouveau plus tard.',
    ];
    const rep = reponses[Math.floor(Math.random() * reponses.length)];
    return interaction.reply({ embeds: [new EmbedBuilder().setColor(0x5865F2).setTitle('🎱 Boule Magique')
      .addFields({ name: '❓ Question', value: question }, { name: '🔮 Réponse', value: rep })], ephemeral: true });
  }

  if (id === 'modal_ban' && pending?.targetId) {
    const reason = interaction.fields.getTextInputValue('reason') || 'Aucune raison';
    const member = await guild.members.fetch(pending.targetId).catch(() => null);
    if (!member) return replyError(interaction, 'Membre introuvable.');
    try {
      await member.ban({ reason });
      pendingAction.delete(interaction.user.id);
      return replySuccess(interaction, `🔨 **${member.user.tag}** banni. Raison : ${reason}`);
    } catch { return replyError(interaction, 'Impossible de bannir ce membre.'); }
  }

  if (id === 'modal_kick' && pending?.targetId) {
    const reason = interaction.fields.getTextInputValue('reason') || 'Aucune raison';
    const member = await guild.members.fetch(pending.targetId).catch(() => null);
    if (!member) return replyError(interaction, 'Membre introuvable.');
    try {
      await member.kick(reason);
      pendingAction.delete(interaction.user.id);
      return replySuccess(interaction, `👢 **${member.user.tag}** expulsé. Raison : ${reason}`);
    } catch { return replyError(interaction, 'Impossible d\'expulser ce membre.'); }
  }

  if (id === 'modal_warn' && pending?.targetId) {
    const reason = interaction.fields.getTextInputValue('reason');
    const member = await guild.members.fetch(pending.targetId).catch(() => null);
    if (!member) return replyError(interaction, 'Membre introuvable.');
    const warns = warnData.get(member.id) || [];
    warns.push(reason);
    warnData.set(member.id, warns);
    try { await member.send(`⚠️ Tu as reçu un avertissement sur **${guild.name}**.\nRaison : ${reason}`); } catch {}
    pendingAction.delete(interaction.user.id);
    return replySuccess(interaction, `⚠️ **${member.user.tag}** averti (${warns.length} au total). Raison : ${reason}`);
  }

  if (id === 'modal_annonce' && pending?.channelId) {
    const message = interaction.fields.getTextInputValue('message');
    const channel = guild.channels.cache.get(pending.channelId);
    if (!channel) return replyError(interaction, 'Salon introuvable.');
    const embed = new EmbedBuilder().setColor(0x5865F2).setTitle('📢 Annonce').setDescription(message)
      .setFooter({ text: `Par ${interaction.user.tag}` }).setTimestamp();
    try {
      await channel.send({ embeds: [embed] });
      pendingAction.delete(interaction.user.id);
      return replySuccess(interaction, `📢 Annonce envoyée dans <#${channel.id}>.`);
    } catch { return replyError(interaction, 'Impossible d\'envoyer l\'annonce.'); }
  }
}

// ─────────────────────────────────────────
// BOUTONS
// ─────────────────────────────────────────
async function handleButton(interaction) {
  const id = interaction.customId;

  if (id === 'giveaway_join') {
    const gw = giveaways.get(interaction.message.id);
    if (!gw) return interaction.reply({ content: '❌ Ce giveaway est terminé.', ephemeral: true });
    if (gw.participants.has(interaction.user.id)) return interaction.reply({ content: '✅ Tu participes déjà !', ephemeral: true });
    gw.participants.add(interaction.user.id);
    return interaction.reply({ content: `🎉 Tu participes ! (${gw.participants.size} participant(s))`, ephemeral: true });
  }

  if (id === 'panel_mod')      return showModPanel(interaction);
  if (id === 'panel_roles')    return showRolesPanel(interaction);
  if (id === 'panel_annonces') return showAnnoncesPanel(interaction);
  if (id === 'panel_stats')    return showStats(interaction);
  if (id === 'panel_musique')  return showMusiquePanel(interaction);
  if (id === 'panel_tickets')  return showTicketsPanel(interaction);
  if (id === 'musique_join')   return musicJoin(interaction);
  if (id === 'musique_leave')  return musicLeave(interaction);
  if (id === 'ticket_setup')   return ticketSetup(interaction);
  if (id === 'ticket_close')   return ticketClose(interaction);
  if (id === 'ticket_open')    return ticketOpen(interaction);
  if (id === 'back_main')      return showMainPanel(interaction);
}

// ─────────────────────────────────────────
// PANELS ADMIN
// ─────────────────────────────────────────
async function showMainPanel(interaction) {
  const embed = new EmbedBuilder()
    .setColor(0x5865F2).setTitle('⚡ NexusBot — Panel Admin')
    .setDescription('Bienvenue dans le centre de contrôle. Sélectionne une catégorie.')
    .addFields(
      { name: '🛡️ Modération', value: 'Ban, Kick, Mute, Warn', inline: true },
      { name: '🎭 Rôles', value: 'Ajouter / Retirer des rôles', inline: true },
      { name: '📢 Annonces', value: 'Envoyer un message dans un salon', inline: true },
      { name: '📊 Statistiques', value: 'Infos sur le serveur', inline: true },
      { name: '🎵 Musique', value: 'Rejoindre / Quitter le vocal', inline: true },
      { name: '🎫 Tickets', value: 'Gérer le système de tickets', inline: true },
    )
    .setFooter({ text: 'NexusBot • Accès admin uniquement' }).setTimestamp();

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

  const method = interaction.replied || interaction.deferred ? 'editReply' : 'reply';
  await interaction[method]({ embeds: [embed], components: [row1, row2], ephemeral: true });
}

async function showModPanel(interaction) {
  const embed = new EmbedBuilder().setColor(0xED4245).setTitle('🛡️ Modération')
    .setDescription('Choisis d\'abord l\'action, puis tu sélectionneras le membre.');

  const actionSelect = new StringSelectMenuBuilder()
    .setCustomId('mod_action_select')
    .setPlaceholder('Choisir une action...')
    .addOptions([
      { label: 'Bannir', description: 'Exclure définitivement un membre', value: 'ban', emoji: '🔨' },
      { label: 'Expulser (Kick)', description: 'Exclure temporairement un membre', value: 'kick', emoji: '👢' },
      { label: 'Réduire au silence (Mute)', description: 'Empêcher un membre de parler', value: 'mute', emoji: '🔇' },
      { label: 'Avertir (Warn)', description: 'Envoyer un avertissement', value: 'warn', emoji: '⚠️' },
    ]);

  await interaction.update({ embeds: [embed], components: [new ActionRowBuilder().addComponents(actionSelect), backRow()] });
}

async function showRolesPanel(interaction) {
  const embed = new EmbedBuilder().setColor(0xFEE75C).setTitle('🎭 Gestion des rôles')
    .setDescription('Choisis d\'abord le membre, puis le rôle à ajouter ou retirer.');

  const row1 = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('roles_add_start').setLabel('➕ Ajouter un rôle').setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId('roles_remove_start').setLabel('➖ Retirer un rôle').setStyle(ButtonStyle.Danger),
  );

  // On affiche directement le sélecteur de membre selon le bouton cliqué
  const userSelectAdd = new UserSelectMenuBuilder().setCustomId('role_add_user').setPlaceholder('👤 Choisir le membre à qui ajouter un rôle...');
  const userSelectRemove = new UserSelectMenuBuilder().setCustomId('role_remove_user').setPlaceholder('👤 Choisir le membre à qui retirer un rôle...');

  await interaction.update({
    embeds: [embed],
    components: [
      new ActionRowBuilder().addComponents(userSelectAdd),
      new ActionRowBuilder().addComponents(userSelectRemove),
      backRow()
    ]
  });
}

async function showAnnoncesPanel(interaction) {
  const embed = new EmbedBuilder().setColor(0x5865F2).setTitle('📢 Annonces')
    .setDescription('Choisis le salon où envoyer l\'annonce :');

  const { ChannelSelectMenuBuilder } = require('discord.js');
  const channelSelect = new ChannelSelectMenuBuilder()
    .setCustomId('annonce_channel_select')
    .setPlaceholder('Choisir un salon texte...')
    .addChannelTypes(ChannelType.GuildText);

  await interaction.update({ embeds: [embed], components: [new ActionRowBuilder().addComponents(channelSelect), backRow()] });
}

async function showStats(interaction) {
  const guild = interaction.guild;
  const owner = await guild.fetchOwner();
  const embed = new EmbedBuilder().setColor(0x57F287).setTitle(`📊 Statistiques — ${guild.name}`)
    .setThumbnail(guild.iconURL())
    .addFields(
      { name: '👥 Membres', value: `${guild.memberCount}`, inline: true },
      { name: '💬 Salons', value: `${guild.channels.cache.size}`, inline: true },
      { name: '🎭 Rôles', value: `${guild.roles.cache.size}`, inline: true },
      { name: '👑 Propriétaire', value: owner.user.tag, inline: true },
      { name: '📅 Créé le', value: guild.createdAt.toLocaleDateString('fr-FR'), inline: true },
    ).setTimestamp();
  await interaction.update({ embeds: [embed], components: [backRow()] });
}

async function showMusiquePanel(interaction) {
  const embed = new EmbedBuilder().setColor(0xEB459E).setTitle('🎵 Musique').setDescription('Contrôle la présence vocale du bot.');
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('musique_join').setLabel('🎤 Rejoindre mon vocal').setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId('musique_leave').setLabel('🚪 Quitter le vocal').setStyle(ButtonStyle.Danger),
  );
  await interaction.update({ embeds: [embed], components: [row, backRow()] });
}

async function showTicketsPanel(interaction) {
  const embed = new EmbedBuilder().setColor(0x5865F2).setTitle('🎫 Tickets').setDescription('Gérez le système de support.');
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('ticket_setup').setLabel('⚙️ Installer les tickets').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId('ticket_close').setLabel('🔒 Fermer ce ticket').setStyle(ButtonStyle.Danger),
  );
  await interaction.update({ embeds: [embed], components: [row, backRow()] });
}

// ─────────────────────────────────────────
// MUSIQUE
// ─────────────────────────────────────────
async function musicJoin(interaction) {
  const voiceChannel = interaction.member.voice.channel;
  if (!voiceChannel) return replyError(interaction, 'Tu dois être dans un salon vocal.', true);
  return replySuccess(interaction, `🎤 Connecté dans **${voiceChannel.name}** !`, true);
}
async function musicLeave(interaction) {
  return replySuccess(interaction, '🚪 Déconnecté du vocal.', true);
}

// ─────────────────────────────────────────
// TICKETS
// ─────────────────────────────────────────
async function ticketSetup(interaction) {
  const guild = interaction.guild;
  let ch = guild.channels.cache.find(c => c.name === 'ouvrir-un-ticket');
  if (!ch) ch = await guild.channels.create({ name: 'ouvrir-un-ticket', type: ChannelType.GuildText });
  const embed = new EmbedBuilder().setColor(0x5865F2).setTitle('🎫 Support NexusBot').setDescription('Clique ci-dessous pour ouvrir un ticket.');
  const row = new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('ticket_open').setLabel('📩 Ouvrir un ticket').setStyle(ButtonStyle.Primary));
  await ch.send({ embeds: [embed], components: [row] });
  return replySuccess(interaction, `✅ Tickets installés dans <#${ch.id}>.`, true);
}

async function ticketOpen(interaction) {
  const guild = interaction.guild;
  const user = interaction.user;
  if (openTickets.has(user.id)) return interaction.reply({ content: '❌ Tu as déjà un ticket ouvert !', ephemeral: true });
  const channel = await guild.channels.create({
    name: `ticket-${user.username}`,
    type: ChannelType.GuildText,
    permissionOverwrites: [
      { id: guild.id, deny: [PermissionFlagsBits.ViewChannel] },
      { id: user.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages] },
    ],
  });
  openTickets.set(user.id, channel.id);
  const embed = new EmbedBuilder().setColor(0x57F287).setTitle(`🎫 Ticket de ${user.username}`).setDescription('Un admin va te répondre. Décris ton problème.');
  const row = new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('ticket_close').setLabel('🔒 Fermer').setStyle(ButtonStyle.Danger));
  await channel.send({ content: `<@${user.id}>`, embeds: [embed], components: [row] });
  await interaction.reply({ content: `✅ Ticket créé : <#${channel.id}>`, ephemeral: true });
}

async function ticketClose(interaction) {
  const channel = interaction.channel;
  if (!channel.name.startsWith('ticket-')) return replyError(interaction, 'Utilise cette commande dans un ticket.', true);
  await interaction.reply({ content: '🔒 Fermeture dans 5 secondes...' });
  for (const [uid, cid] of openTickets.entries()) { if (cid === channel.id) openTickets.delete(uid); }
  setTimeout(() => channel.delete().catch(() => {}), 5000);
}

// ─────────────────────────────────────────
// UTILITAIRES
// ─────────────────────────────────────────
function backRow() {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('back_main').setLabel('⬅️ Retour').setStyle(ButtonStyle.Secondary)
  );
}

async function replySuccess(interaction, message, ephemeral = false) {
  const embed = new EmbedBuilder().setColor(0x57F287).setDescription(`✅ ${message}`).setTimestamp();
  const method = interaction.replied || interaction.deferred ? 'editReply' : 'reply';
  return interaction[method]({ embeds: [embed], components: [backRow()], ephemeral });
}

async function replyError(interaction, message, ephemeral = false) {
  const embed = new EmbedBuilder().setColor(0xED4245).setDescription(`❌ ${message}`).setTimestamp();
  const method = interaction.replied || interaction.deferred ? 'editReply' : 'reply';
  return interaction[method]({ embeds: [embed], components: [backRow()], ephemeral });
}

// ─────────────────────────────────────────
// LANCEMENT
// ─────────────────────────────────────────
client.login(TOKEN);
