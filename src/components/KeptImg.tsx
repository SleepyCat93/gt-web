import { useEffect, useState, type ImgHTMLAttributes } from 'react';
import { canKeepMedia, keptMediaUrl } from '../lib/keptMedia';

/** An exercise picture: the one kept on the device when there is one, else from the server. */
export default function KeptImg({ src, ...rest }: ImgHTMLAttributes<HTMLImageElement> & { src: string }) {
  const [found, setFound] = useState<{ src: string; url: string } | null>(null);
  useEffect(() => {
    if (!canKeepMedia()) return;
    let gone = false;
    void keptMediaUrl(src).then((url) => {
      if (!gone) setFound({ src, url: url ?? src });
    });
    return () => {
      gone = true;
    };
  }, [src]);
  const url = !canKeepMedia() ? src : found?.src === src ? found.url : undefined;
  return <img {...rest} src={url} />;
}
