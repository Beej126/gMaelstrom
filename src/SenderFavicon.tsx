import React, { useEffect, useState } from 'react';
import { Box } from '@mui/material';
import { analyzeDarkTransparentImage } from './helpers/darkEmailImages';
import { resolveMessageFavicon } from './helpers/messageFavicon';
import type { MessageFavicon } from './helpers/messageFavicon';
import type { GMessage } from './services/gMailApi';

const faviconAnalysis = new Map<string, Promise<boolean>>();

const FaviconImage: React.FC<{ favicon: MessageFavicon; darkMode: boolean }> = ({ favicon, darkMode }) => {
  const [brighten, setBrighten] = useState(false);
  const [failed, setFailed] = useState(false);
  const [url, setUrl] = useState<string | null>(favicon.url ?? null);

  useEffect(() => {
    let active = true;
    setUrl(favicon.url ?? null);
    void resolveMessageFavicon(favicon).then(result => { if (active) setUrl(result); });
    return () => { active = false; };
  }, [favicon]);

  useEffect(() => {
    let active = true;
    setBrighten(false);
    setFailed(false);
    if (darkMode && url) {
      let analysis = faviconAnalysis.get(url);
      if (!analysis) {
        analysis = analyzeDarkTransparentImage(url).catch(() => false);
        if (faviconAnalysis.size >= 512) faviconAnalysis.delete(faviconAnalysis.keys().next().value!);
        faviconAnalysis.set(url, analysis);
      }
      void analysis.then(result => { if (active) setBrighten(result); });
    }
    return () => { active = false; };
  }, [url, darkMode]);

  if (failed || !url) return null;
  return <Box component="img" src={url} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)} sx={{ width: 16, height: 16, flexShrink: 0, objectFit: 'contain', verticalAlign: 'middle', filter: darkMode && brighten ? 'invert(1) hue-rotate(180deg) brightness(0.88)' : 'none' }} />;
};

export const MessageFaviconIcon: React.FC<{ favicon: MessageFavicon | undefined; darkMode: boolean }> = ({ favicon, darkMode }) =>
  favicon?.domains.length ? <FaviconImage key={favicon.signature} favicon={favicon} darkMode={darkMode} /> : null;

const SenderFavicon: React.FC<{ message: GMessage | null | undefined; darkMode: boolean }> = ({ message, darkMode }) => {
  const favicon = message?.favicon;
  if (!message || !favicon?.domains.length) return null;
  return <FaviconImage key={`${message.id}|${favicon.signature}`} favicon={favicon} darkMode={darkMode} />;
};

export default SenderFavicon;
