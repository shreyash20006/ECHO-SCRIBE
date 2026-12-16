import { createHash } from 'node:crypto';
import { copyFile, mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (!token.startsWith('--')) continue;
    const key = token.slice(2);
    const next = argv[i + 1];
    if (next && !next.startsWith('--')) {
      args[key] = next;
      i += 1;
    } else {
      args[key] = 'true';
    }
  }
  return args;
}

const args = parseArgs(process.argv.slice(2));
const root = process.cwd();
const apkPath = path.resolve(
  root,
  args.apk || 'android/app/build/outputs/apk/direct/release/app-direct-release.apk',
);
const versionCode = Number(args.versionCode || 0);
const versionName = String(args.versionName || '').trim();
const minSupportedVersionCode = Number(args.minSupportedVersionCode || versionCode);
const minSupportedVersionName = String(args.minSupportedVersionName || versionName).trim();
const channel = String(args.channel || 'stable').trim().toLowerCase();
const mandatory = args.mandatory === 'true' || args.mandatory === '1';
const playMinVersionCode = Number(args.playMinSupportedVersionCode || minSupportedVersionCode);
const playLatestVersionCode = Number(args.playLatestVersionCode || versionCode);
const notes = args.notes
  ? String(args.notes).split('|').map(s => s.trim()).filter(Boolean)
  : ['Performance and stability improvements'];

if (!Number.isInteger(versionCode) || versionCode <= 0 || !versionName || (channel !== 'stable' && channel !== 'internal')) {
  console.error(
    'Usage: node scripts/generate-update-manifest.mjs --versionCode <n> --versionName <x.y.z> [--minSupportedVersionCode <n>] [--channel stable|internal] [--mandatory] [--apk <path>] [--notes "Note 1|Note 2"]',
  );
  process.exit(1);
}

const apkBytes = await readFile(apkPath);
const apkStats = await stat(apkPath);
const sha256 = createHash('sha256').update(apkBytes).digest('hex').toLowerCase();

const releaseFileName = `echo-scribe-${versionName}-b${versionCode}.apk`;
const releasesDir = path.resolve(root, 'public/android/releases');
await mkdir(releasesDir, { recursive: true });
await copyFile(apkPath, path.join(releasesDir, releaseFileName));

const manifest = {
  schemaVersion: 1,
  packageId: 'shop.echoscribe.app',
  channel,
  versionCode,
  versionName,
  minSupportedVersionCode,
  minSupportedVersionName,
  downloadUrl: `https://www.echoscribe.shop/android/releases/${releaseFileName}`,
  sha256,
  fileSizeBytes: apkStats.size,
  mandatory,
  publishedAt: new Date().toISOString(),
  releaseNotes: notes,
  play: {
    minSupportedVersionCode: playMinVersionCode,
    latestVersionCode: playLatestVersionCode,
    mandatory,
  },
};

const outPath = path.resolve(root, 'public/android/version.json');
await writeFile(outPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
console.log(`Generated ${outPath} and copied ${releaseFileName} (${apkStats.size} bytes, channel=${channel}, mandatory=${mandatory}, sha256=${sha256})`);
