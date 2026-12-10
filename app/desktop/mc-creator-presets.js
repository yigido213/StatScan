'use strict';

const FEATURES = ['welcome', 'home', 'heal'];

function validPreset(preset) {
  return Boolean(preset && Array.isArray(preset.features) && preset.features.length > 0 &&
    preset.features.length <= FEATURES.length && new Set(preset.features).size === preset.features.length &&
    preset.features.every(feature => FEATURES.includes(feature)) &&
    typeof preset.welcome === 'string' && preset.welcome.length <= 200 &&
    !/[\u0000-\u001f\u007f]/.test(preset.welcome) &&
    (!preset.features.includes('welcome') || preset.welcome.trim()));
}

function pluginSource(id, { features, welcome }) {
  const handlers = [];
  const methods = [];
  const commands = {};
  const permissions = {};
  if (features.includes('welcome')) {
    handlers.push('        getServer().getPluginManager().registerEvents(this, this);');
    methods.push([
      '    @EventHandler public void welcome(PlayerJoinEvent event) {',
      '        event.getPlayer().sendMessage(' + JSON.stringify(welcome) + '.replace("{player}", event.getPlayer().getName()));',
      '    }'
    ]);
  }
  if (features.includes('home')) {
    commands.sethome = { aliases: ['evayarla'] };
    commands.home = { aliases: ['ev'] };
    handlers.push('        getCommand("sethome").setExecutor((sender, command, label, args) -> {',
      '            if (!(sender instanceof Player player)) return false;',
      '            String key = "homes." + player.getUniqueId();',
      '            getConfig().set(key, player.getLocation());',
      '            saveConfig();',
      '            player.sendMessage("Home saved.");',
      '            return true;',
      '        });',
      '        getCommand("home").setExecutor((sender, command, label, args) -> {',
      '            if (!(sender instanceof Player player)) return false;',
      '            var home = getConfig().getLocation("homes." + player.getUniqueId());',
      '            if (home == null || home.getWorld() == null) player.sendMessage("Home is unavailable. Use /sethome.");',
      '            else player.teleport(home);',
      '            return true;',
      '        });');
  }
  if (features.includes('heal')) {
    commands.heal = { permission: id + '.heal' };
    permissions[id + '.heal'] = { default: 'op' };
    handlers.push('        getCommand("heal").setExecutor((sender, command, label, args) -> {',
      '            if (!(sender instanceof Player player)) return false;',
      '            player.setHealth(player.getMaxHealth());',
      '            player.setFoodLevel(20);',
      '            player.sendMessage("Healed.");',
      '            return true;',
      '        });');
  }
  const imports = ['import org.bukkit.plugin.java.JavaPlugin;'];
  if (features.includes('welcome')) imports.push('import org.bukkit.event.EventHandler;',
    'import org.bukkit.event.Listener;', 'import org.bukkit.event.player.PlayerJoinEvent;');
  if (Object.keys(commands).length) imports.push('import org.bukkit.entity.Player;');
  return {
    source: ['package dev.kovan.' + id + ';', '', ...imports, '',
      'public final class Main extends JavaPlugin' + (features.includes('welcome') ? ' implements Listener' : '') + ' {',
      '    @Override public void onEnable() {', ...handlers, '    }',
      ...methods.flatMap(method => ['', ...method]), '}', ''].join('\n'),
    metadata: { ...(Object.keys(commands).length && { commands }), ...(Object.keys(permissions).length && { permissions }) }
  };
}

function homeMethods(id) {
  return [
    '    private static Path homeFile(ServerPlayer player) throws IOException {',
    '        Path folder = player.getServer().getWorldPath(LevelResource.ROOT).resolve("' + id + '-homes");',
    '        Files.createDirectories(folder);',
    '        return folder.resolve(player.getUUID().toString() + ".txt");',
    '    }',
    '',
    '    private static int setHome(ServerPlayer player) {',
    '        try {',
    '            Path file = homeFile(player);',
    '            Path temp = Files.createTempFile(file.getParent(), "home-", ".tmp");',
    '            try {',
    '                Files.writeString(temp, player.level().dimension().location() + "\\n" + player.getX() + "\\n"',
    '                    + player.getY() + "\\n" + player.getZ() + "\\n" + player.getYRot() + "\\n" + player.getXRot());',
    '                Files.move(temp, file, StandardCopyOption.REPLACE_EXISTING);',
    '            } finally { Files.deleteIfExists(temp); }',
    '            player.sendSystemMessage(Component.literal("Home saved."));',
    '            return 1;',
    '        } catch (IOException ex) {',
    '            player.sendSystemMessage(Component.literal("Could not save your home."));',
    '            return 0;',
    '        }',
    '    }',
    '',
    '    private static int goHome(ServerPlayer player) {',
    '        try {',
    '            var data = Files.readAllLines(homeFile(player));',
    '            var dimension = ResourceLocation.tryParse(data.get(0));',
    '            if (dimension == null) throw new IllegalArgumentException();',
    '            ServerLevel level = player.getServer().getLevel(ResourceKey.create(Registries.DIMENSION, dimension));',
    '            if (level == null) throw new IllegalArgumentException();',
    '            player.teleportTo(level, Double.parseDouble(data.get(1)), Double.parseDouble(data.get(2)),',
    '                Double.parseDouble(data.get(3)), Float.parseFloat(data.get(4)), Float.parseFloat(data.get(5)));',
    '            return 1;',
    '        } catch (IOException | IllegalArgumentException | IndexOutOfBoundsException ex) {',
    '            player.sendSystemMessage(Component.literal("Home is unavailable. Use /sethome."));',
    '            return 0;',
    '        }',
    '    }'
  ];
}

function modSource(id, target, { features, welcome }) {
  const fabric = target === 'fabric';
  const imports = fabric ? ['import net.fabricmc.api.ModInitializer;'] : ['import net.minecraftforge.fml.common.Mod;'];
  const init = [];
  const methods = [];
  const commands = [];
  imports.push('import net.minecraft.network.chat.Component;', 'import net.minecraft.server.level.ServerPlayer;');
  if (features.includes('welcome')) {
    if (fabric) {
      imports.push('import net.fabricmc.fabric.api.networking.v1.ServerPlayConnectionEvents;');
      init.push('        ServerPlayConnectionEvents.JOIN.register((handler, sender, server) -> welcome(handler.player));');
    } else {
      imports.push('import net.minecraftforge.event.entity.player.PlayerEvent;');
      init.push('        MinecraftForge.EVENT_BUS.addListener((PlayerEvent.PlayerLoggedInEvent event) -> {',
        '            if (event.getEntity() instanceof ServerPlayer player) welcome(player);', '        });');
    }
    methods.push('    private static void welcome(ServerPlayer player) {',
      '        player.sendSystemMessage(Component.literal(' + JSON.stringify(welcome) + '.replace("{player}", player.getGameProfile().getName())));',
      '    }', '');
  }
  if (features.includes('home')) {
    imports.push('import java.io.IOException;', 'import java.nio.file.Files;', 'import java.nio.file.Path;',
      'import java.nio.file.StandardCopyOption;', 'import net.minecraft.core.registries.Registries;',
      'import net.minecraft.resources.ResourceKey;', 'import net.minecraft.resources.ResourceLocation;',
      'import net.minecraft.server.level.ServerLevel;', 'import net.minecraft.world.level.storage.LevelResource;');
    for (const [command, method] of [['sethome', 'setHome'], ['evayarla', 'setHome'], ['home', 'goHome'], ['ev', 'goHome']]) {
      commands.push('        dispatcher.register(Commands.literal("' + command + '")',
        '            .executes(context -> ' + method + '(context.getSource().getPlayerOrException())));');
    }
    methods.push(...homeMethods(id), '');
  }
  if (features.includes('heal')) {
    commands.push('        dispatcher.register(Commands.literal("heal").requires(source -> source.hasPermission(2))',
      '            .executes(context -> {',
      '                ServerPlayer player = context.getSource().getPlayerOrException();',
      '                player.setHealth(player.getMaxHealth());',
      '                player.getFoodData().setFoodLevel(20);',
      '                player.sendSystemMessage(Component.literal("Healed."));',
      '                return 1;',
      '            }));');
  }
  if (commands.length) {
    imports.push('import com.mojang.brigadier.CommandDispatcher;', 'import net.minecraft.commands.CommandSourceStack;',
      'import net.minecraft.commands.Commands;');
    if (fabric) {
      imports.push('import net.fabricmc.fabric.api.command.v2.CommandRegistrationCallback;');
      init.push('        CommandRegistrationCallback.EVENT.register((dispatcher, registry, environment) -> register(dispatcher));');
    } else {
      imports.push('import net.minecraftforge.event.RegisterCommandsEvent;');
      init.push('        MinecraftForge.EVENT_BUS.addListener((RegisterCommandsEvent event) -> register(event.getDispatcher()));');
    }
    methods.push('    private static void register(CommandDispatcher<CommandSourceStack> dispatcher) {', ...commands, '    }');
  }
  if (!fabric) imports.push('import net.minecraftforge.common.MinecraftForge;');
  return ['package dev.kovan.' + id + ';', '', ...imports, '',
    ...(fabric ? [] : ['@Mod("' + id + '")']),
    'public final class Main' + (fabric ? ' implements ModInitializer' : '') + ' {',
    fabric ? '    @Override public void onInitialize() {' : '    public Main() {',
    ...init, '    }', '', ...methods, '}', ''].join('\n');
}

module.exports = { validPreset, pluginSource, modSource };
