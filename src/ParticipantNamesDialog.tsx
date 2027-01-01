import React, { useRef, useState } from 'react';
import { Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, Stack, TextField, Typography } from '@mui/material';
import { normalizeParticipantName } from './helpers/participantNames';
import { useSettings } from './services/ctxSettings';

const ParticipantNamesDialog: React.FC<{ open: boolean; onClose: () => void }> = ({ open, onClose }) => {
  const { participantNames, setParticipantNames } = useSettings();
  const [name, setName] = useState('');
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [error, setError] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  const reset = () => { setName(''); setEditingIndex(null); setError(''); };
  const save = () => {
    const normalized = normalizeParticipantName(name);
    if (!normalized) { setError('Enter a username without spaces or @.'); return; }
    if (participantNames.some((item, index) => item === normalized && index !== editingIndex)) {
      setError('That username is already listed.'); return;
    }
    setParticipantNames(editingIndex === null ? [...participantNames, normalized] : participantNames.map((item, index) => index === editingIndex ? normalized : item));
    reset();
  };
  const importNames = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      const data: unknown = JSON.parse(await file.text());
      if (!Array.isArray(data) || !data.every(item => typeof item === 'string' && normalizeParticipantName(item))) throw new Error('Invalid list');
      setParticipantNames([...new Set(data.map(item => normalizeParticipantName(item)!))]);
      reset();
    } catch {
      setError('Choose a JSON array of usernames without spaces or @.');
    }
  };
  const exportNames = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(participantNames, null, 2)], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url; link.download = 'participant-usernames.json'; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  };
  const close = () => { reset(); onClose(); };

  return <Dialog open={open} onClose={close} fullWidth maxWidth="sm" sx={{ '& .MuiButton-outlined': { bgcolor: 'action.hover' } }}>
    <DialogTitle>Show domains for usernames</DialogTitle>
    <DialogContent>
      <Typography variant="body2" sx={{ mb: 2 }}>For these usernames, the thread list includes the domain without its final suffix. For example, info@kohortho.com appears as info@kohortho. Matching is case-insensitive; distinct display names still take precedence.</Typography>
      {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
      <Stack spacing={1}>
        {participantNames.map((item, index) => <Box key={item} sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <Typography sx={{ flex: 1, overflowWrap: 'anywhere' }}>{item}</Typography>
          <Button variant="outlined" aria-label={`Edit ${item}`} onClick={() => { setEditingIndex(index); setName(item); setError(''); }}>Edit</Button>
          <Button variant="outlined" aria-label={`Delete ${item}`} onClick={() => { setParticipantNames(participantNames.filter((_, i) => i !== index)); reset(); }}>Delete</Button>
        </Box>)}
        {!participantNames.length && <Typography variant="body2">No usernames configured.</Typography>}
        <TextField label="Username" size="small" value={name} onChange={event => setName(event.target.value)} onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); save(); } }} />
        <Box sx={{ display: 'flex', gap: 1 }}><Button variant="contained" onClick={save}>{editingIndex === null ? 'Add username' : 'Save changes'}</Button>{editingIndex !== null && <Button variant="outlined" onClick={reset}>Cancel</Button>}</Box>
      </Stack>
    </DialogContent>
    <DialogActions>
      <input ref={fileRef} type="file" accept="application/json,.json" hidden onChange={event => void importNames(event)} />
      <Button variant="outlined" onClick={() => fileRef.current?.click()}>Import (replace)</Button>
      <Button variant="outlined" onClick={exportNames}>Export</Button>
      <Button variant="contained" onClick={close}>Done</Button>
    </DialogActions>
  </Dialog>;
};

export default ParticipantNamesDialog;
