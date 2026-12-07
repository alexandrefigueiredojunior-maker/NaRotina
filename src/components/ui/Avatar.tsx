import { useState } from 'react';
import { getInitials } from '../../utils/formatters';

interface AvatarProps {
  src?: string;
  name: string;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<AvatarProps['size']>, string> = {
  xs: 'h-7 w-7 text-[11px]',
  sm: 'h-8 w-8 text-xs',
  md: 'h-10 w-10 text-sm',
  lg: 'h-12 w-12 text-base',
};

export function Avatar({ src, name, size = 'md', className = '' }: AvatarProps) {
  const [imgError, setImgError] = useState(false);

  if (!src || imgError) {
    return (
      <div
        aria-label={name}
        className={`inline-flex shrink-0 items-center justify-center rounded-full bg-zinc-200 font-medium text-zinc-700 ${SIZE_CLASSES[size]} ${className}`}
      >
        {getInitials(name)}
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={name}
      referrerPolicy="no-referrer"
      onError={() => setImgError(true)}
      className={`shrink-0 rounded-full object-cover border border-zinc-200 bg-zinc-100 ${SIZE_CLASSES[size]} ${className}`}
    />
  );
}
