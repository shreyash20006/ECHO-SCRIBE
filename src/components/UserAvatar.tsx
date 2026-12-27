import { useEffect, useState } from 'react';
import { resolveAvatarSrc } from '../lib/echoAvatars';

export type UserAvatarSize = 'sm' | 'md' | 'lg' | 'xl';

const SIZE_CLASSES: Record<UserAvatarSize, string> = {
  sm: 'w-[34px] h-[34px] text-[13px]',
  md: 'w-10 h-10 text-[15px]',
  lg: 'w-12 h-12 text-[17px]',
  xl: 'w-16 h-16 text-[22px]',
};

export function getFirstNameInitial(name?: string | null, email?: string | null): string {
  const cleanName = String(name || '').trim();
  if (cleanName) {
    const firstWord = cleanName.split(/\s+/)[0] || '';
    const char = firstWord.charAt(0).toUpperCase();
    if (/[A-Z0-9]/.test(char)) return char;
  }
  const cleanEmail = String(email || '').trim();
  if (cleanEmail) {
    const char = cleanEmail.charAt(0).toUpperCase();
    if (/[A-Z0-9]/.test(char)) return char;
  }
  return 'E';
}

export interface UserAvatarProps {
  src?: string | null;
  name?: string | null;
  email?: string | null;
  size?: UserAvatarSize;
  alt?: string;
  className?: string;
}

export function UserAvatar({
  src,
  name,
  email,
  size = 'md',
  alt,
  className = '',
}: UserAvatarProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const cleanSrc = resolveAvatarSrc(src);
  const showImage = Boolean(cleanSrc) && failedSrc !== cleanSrc;
  const initial = getFirstNameInitial(name, email);
  const resolvedAlt = alt ?? `${String(name || email || 'User').trim()} profile photo`;

  useEffect(() => {
    setFailedSrc(null);
  }, [cleanSrc]);

  return (
    <span
      className={`rounded-full overflow-hidden shrink-0 inline-flex items-center justify-center border border-[#343834] select-none aspect-square ${
        showImage ? 'bg-[#1F221F]' : 'bg-[#B6F20D] text-[#111111] font-bold border-[#111111]/20'
      } ${SIZE_CLASSES[size]} ${className}`}
      aria-label={showImage ? undefined : `${String(name || email || 'User').trim()} avatar`}
    >
      {showImage ? (
        <img
          src={cleanSrc}
          alt={resolvedAlt}
          className="w-full h-full object-cover block"
          referrerPolicy="no-referrer"
          onError={() => setFailedSrc(cleanSrc)}
        />
      ) : (
        <span className="leading-none" aria-hidden="true">{initial}</span>
      )}
    </span>
  );
}
