import React, { useRef, useState } from 'react';
import { Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, Stack, Switch, TextField, Typography } from '@mui/material';
import { useSettings } from './services/ctxSettings';
import { validateLinkRules } from './helpers/linkRules';

const LinkRulesDialog: React.FC<{ open: boolean; onClose: () => void }> = ({ open, onClose }) => {
  const { cleanRedirectLinks, setCleanRedirectLinks, linkRules, setLinkRules } = useSettings();
  const [name, setName] = useState('');
  const [pattern, setPattern] = useState('');
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [error, setError] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  const resetEditor = () => {
    setName(''); setPattern(''); setEditingIndex(null); setError('');
  };

  const saveRule = () => {
    const rule = { name: name.trim(), pattern: pattern.trim() };
    if (!validateLinkRules([rule])) {
      setError('Enter a name and a valid regular expression.');
      return;
    }
    setLinkRules(editingIndex === null
      ? [...linkRules, rule]
      : linkRules.map((existing, index) => index === editingIndex ? rule : existing));
    resetEditor();
  };

  const exportRules = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(linkRules, null, 2)], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url; link.download = 'link-cleaning-rules.json'; link.click();
    URL.revokeObjectURL(url);
  };

  const importRules = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      const rules: unknown = JSON.parse(await file.text());
      if (!validateLinkRules(rules)) throw new Error('Invalid rules');
      setLinkRules(rules); resetEditor();
    } catch {
      setError('Could not import rules. Choose a JSON array of objects with valid name and pattern strings.');
    }
  };

  const closeDialog = () => { resetEditor(); onClose(); };

  return <Dialog open={open} onClose={closeDialog} fullWidth maxWidth="md" sx={{ '& .MuiButton-outlined': { bgcolor: 'action.hover' } }}>
    <DialogTitle>Clean redirected links</DialogTitle>
    <DialogContent>
      <FormControlLabel control={<Switch checked={cleanRedirectLinks} onChange={event => setCleanRedirectLinks(event.target.checked)} />} label="Clean links in emails" />
      <Typography variant="body2" sx={{ mb: 2 }}>Rules are tried in order. Use a regular expression with the encoded destination in capture group 1; it is decoded once. Only HTTP and HTTPS destinations are used.</Typography>
      {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
      <Stack spacing={1}>
        {linkRules.map((rule, index) => <Box key={`${index}-${rule.name}`} sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <Box sx={{ flex: 1, minWidth: 0 }}><Typography>{rule.name}</Typography><Typography variant="body2" sx={{ overflowWrap: 'anywhere' }}>{rule.pattern}</Typography></Box>
          <Button variant="outlined" onClick={() => { setEditingIndex(index); setName(rule.name); setPattern(rule.pattern); setError(''); }} aria-label={`Edit ${rule.name}`}>Edit</Button>
          <Button variant="outlined" onClick={() => { setLinkRules(linkRules.filter((_, i) => i !== index)); resetEditor(); }} aria-label={`Delete ${rule.name}`}>Delete</Button>
        </Box>)}
        {linkRules.length === 0 && <Typography variant="body2">No rules configured.</Typography>}
        <TextField label="Rule name" value={name} onChange={event => setName(event.target.value)} size="small" />
        <TextField label="Regular expression" value={pattern} onChange={event => setPattern(event.target.value)} size="small" />
        <Box sx={{ display: 'flex', gap: 1 }}>
          <Button variant="contained" onClick={saveRule}>{editingIndex === null ? 'Add rule' : 'Save changes'}</Button>
          {editingIndex !== null && <Button variant="outlined" onClick={resetEditor}>Cancel</Button>}
        </Box>
      </Stack>
    </DialogContent>
    <DialogActions>
      <input ref={fileRef} type="file" accept="application/json,.json" hidden onChange={event => void importRules(event)} />
      <Button variant="outlined" onClick={() => fileRef.current?.click()}>Import (replace)</Button>
      <Button variant="outlined" onClick={exportRules}>Export</Button>
      <Button variant="contained" onClick={closeDialog}>Done</Button>
    </DialogActions>
  </Dialog>;
};
export default LinkRulesDialog;

