export interface EchoAvatarPreset {
  id: string;
  name: string;
  accent: string;
  bg: string;
  skin: string;
  hair: string;
  shirt: string;
  shirtShade: string;
  shape: number;
}

export const ECHO_AVATAR_PREFIX = 'echo-avatar:';

export const ECHO_AVATAR_PRESETS: EchoAvatarPreset[] = [
  { id: 'orbit', name: 'Orbit', accent: '#b6f20d', bg: '#26320b', skin: '#f0d0b2', hair: '#171914', shirt: '#171a14', shirtShade: '#242820', shape: 0 },
  { id: 'nova', name: 'Nova', accent: '#79b9ff', bg: '#172d49', skin: '#e9bd9d', hair: '#25201e', shirt: '#e8e9df', shirtShade: '#d9e2e6', shape: 1 },
  { id: 'ember', name: 'Ember', accent: '#ff9f6e', bg: '#442318', skin: '#f1c5a4', hair: '#30211b', shirt: '#171a14', shirtShade: '#242820', shape: 2 },
  { id: 'pixel', name: 'Pixel', accent: '#c6a4ff', bg: '#302044', skin: '#e9c4aa', hair: '#171717', shirt: '#e8e9df', shirtShade: '#d9e2e6', shape: 3 },
  { id: 'sunny', name: 'Sunny', accent: '#ffcf55', bg: '#49340d', skin: '#dca987', hair: '#4a2c1c', shirt: '#171a14', shirtShade: '#242820', shape: 4 },
  { id: 'mint', name: 'Mint', accent: '#70d8b5', bg: '#123a30', skin: '#efc7aa', hair: '#242424', shirt: '#e8e9df', shirtShade: '#d9e2e6', shape: 0 },
  { id: 'bloom', name: 'Bloom', accent: '#ff83b7', bg: '#451c32', skin: '#edbda1', hair: '#35212a', shirt: '#171a14', shirtShade: '#242820', shape: 1 },
  { id: 'slate', name: 'Slate', accent: '#c7d1d8', bg: '#27343d', skin: '#eac7aa', hair: '#20252a', shirt: '#e8e9df', shirtShade: '#d9e2e6', shape: 2 },
  { id: 'cedar', name: 'Cedar', accent: '#f28f65', bg: '#43251b', skin: '#dcae91', hair: '#281b17', shirt: '#171a14', shirtShade: '#242820', shape: 3 },
  { id: 'sprout', name: 'Sprout', accent: '#a7e65b', bg: '#263a16', skin: '#efc9a8', hair: '#191d15', shirt: '#e8e9df', shirtShade: '#d9e2e6', shape: 4 },
];

const HAIR_PATHS = [
  'M29 45 Q24 12 52 13 Q80 14 72 48 L65 35 Q52 29 36 39 L34 54Z',
  'M28 43 Q23 14 51 14 Q78 14 73 44 Q63 27 45 29 Q37 32 28 43Z',
  'M28 48 Q20 14 51 12 Q81 15 72 52 L67 37 Q49 24 33 42Z',
  'M29 42 Q27 17 50 15 Q77 15 72 46 L64 35 Q49 26 35 39Z',
  'M26 47 Q21 14 52 13 Q81 13 75 50 L68 31 Q49 23 31 42Z',
] as const;

export function makeEchoAvatarRef(id: string): string {
  return `${ECHO_AVATAR_PREFIX}${id}`;
}

export function isEchoAvatarRef(value?: string | null): boolean {
  return typeof value === 'string' && value.startsWith(ECHO_AVATAR_PREFIX);
}

export function findEchoAvatarPreset(refOrId?: string | null): EchoAvatarPreset | null {
  if (!refOrId) return null;
  const cleanId = refOrId.startsWith(ECHO_AVATAR_PREFIX)
    ? refOrId.slice(ECHO_AVATAR_PREFIX.length)
    : refOrId;
  return ECHO_AVATAR_PRESETS.find(p => p.id === cleanId) ?? null;
}

export function getEchoAvatarSvg(refOrId: string): string {
  const p = findEchoAvatarPreset(refOrId) ?? ECHO_AVATAR_PRESETS[0];
  const hairPath = HAIR_PATHS[p.shape] ?? HAIR_PATHS[0];
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><defs><linearGradient id="g-${p.id}" x1="0" y1="0" x2="1" y2="1"><stop stop-color="${p.accent}"/><stop offset="1" stop-color="${p.bg}"/></linearGradient></defs><circle cx="50" cy="50" r="49" fill="url(#g-${p.id})"/><circle cx="50" cy="104" r="39" fill="${p.shirt}"/><path d="M19 100 Q20 69 50 69 Q80 69 81 100" fill="${p.shirtShade}"/><path d="M31 42 Q29 18 50 18 Q73 18 70 45 L66 59 Q60 73 50 73 Q37 71 32 57Z" fill="${p.skin}"/><path d="${hairPath}" fill="${p.hair}"/><ellipse cx="41" cy="49" rx="2.2" ry="1.7" fill="#29221d"/><ellipse cx="59" cy="49" rx="2.2" ry="1.7" fill="#29221d"/><path d="M45 60 Q50 64 55 60" fill="none" stroke="#985e50" stroke-width="1.8" stroke-linecap="round"/><path d="M37 44 Q41 41 45 44 M55 44 Q59 41 63 44" stroke="${p.hair}" stroke-width="2" fill="none" stroke-linecap="round"/><circle cx="50" cy="7" r="3" fill="${p.accent}" opacity="0.9"/></svg>`;
}

export function getEchoAvatarDataUrl(refOrId: string): string {
  const svg = getEchoAvatarSvg(refOrId);
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export function resolveAvatarSrc(src?: string | null): string {
  const clean = String(src || '').trim();
  if (!clean) return '';
  if (isEchoAvatarRef(clean)) return getEchoAvatarDataUrl(clean);
  return clean;
}
