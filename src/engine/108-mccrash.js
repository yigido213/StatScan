// Read-only classification of messages emitted by Minecraft mod loaders and the JVM.
const MC_CRASH_LIMIT = 12;
const MC_CRASH_RULES = {
  dependency: [
    /\bmissing(?: or unsupported)? (?:mandatory |required )?(?:mod )?(?:dependenc(?:y|ies)|mods?)\b/i,
    /\brequires\b.{0,500}(?:which is missing|is not installed|could not be found|but only the wrong versions? (?:is|are) present)\b/i,
    /\brequires\s+\{.{1,500}\}\s+but\s+(?:none (?:is|are) present|only\b)|\bmod id:.{1,500}\brequested by:.{1,500}\bexpected range:/i
  ],
  java: [
    /\b(?:UnsupportedClassVersionError|recognizes class file versions? up to|class file has wrong version|compiled by a more recent version of the Java Runtime)\b/i,
    /\brequires\s+(?:Java(?: version)?\s+\d+|[^,]{0,150}\s+of\s+['"]?(?:Java|OpenJDK)\b)/i,
    /\b(?:Java(?: runtime)?(?: version)?\s+\S+\s+(?:or later\s+)?(?:is )?required|(?:unsupported|incompatible) Java(?: runtime)? version)\b/i
  ],
  mod: [
    /^(?:--\s*MOD\b.{1,180}\s*--$|(?:Suspected Mods?|Mod File|Mod ID|Mod Name|Failure message):\s*(?!(?:none|unknown|n\/a)\s*$)\S)/i,
    /\bmixin\b.{0,400}\bfrom mod\s+\S+.{0,300}(?:failed|error)\b/i,
    /\bcould not execute\b.{0,200}\bprovided by\s+['"][\w.-]+['"]/i
  ]
};

function mcReadCrashReport(text) {
  const findings = Object.fromEntries(Object.keys(MC_CRASH_RULES).map((kind) => [kind, []]));
  const seen = Object.fromEntries(Object.keys(MC_CRASH_RULES).map((kind) => [kind, new Set()]));
  let limited = false;
  const lines = text.split(/\r\n|[\r\n]/);
  for (const [index, raw] of lines.entries()) {
    const evidence = raw.trim().slice(0, 1600);
    if (!evidence) continue;
    const prefix = /^\[[\d:.]+\]\s+\[[^\]]*\/([A-Z]+)\]:\s*/.exec(evidence);
    if (prefix && /^(INFO|DEBUG|TRACE)$/.test(prefix[1])) continue;
    const message = prefix ? evidence.slice(prefix[0].length) : evidence;
    const java = MC_CRASH_RULES.java.some((rule) => rule.test(message));
    for (const [kind, rules] of Object.entries(MC_CRASH_RULES)) {
      if (kind === 'dependency' && java) continue;
      const matches = kind === 'java' ? java : rules.some((rule) => rule.test(message));
      if (!matches || seen[kind].has(message)) continue;
      if (findings[kind].length === MC_CRASH_LIMIT) {
        limited = true;
        continue;
      }
      seen[kind].add(message);
      findings[kind].push({ line: index + 1, evidence });
    }
  }
  return { findings, limited };
}
