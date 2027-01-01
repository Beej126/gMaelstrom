import React, { useState } from 'react';
import {
  MenuItem,
  Divider,
  Box,
  Typography,
  ListItemIcon,
  ListItemText,
  Switch,
  TextField,
  IconButton,
  MenuList,
  Paper,
  Popper,
} from '@mui/material';
import DarkModeIcon from '@mui/icons-material/DarkMode';
import LightModeIcon from '@mui/icons-material/LightMode';
import SettingsIcon from '@mui/icons-material/Settings';
import { useSettings } from './services/ctxSettings';
import { toast } from 'react-toastify';
import { useDataCache } from './services/ctxLabelAndThreadCoordinator';
import { getAuthedUser } from './services/gAuthApi';
import LinkRulesDialog from './LinkRulesDialog';
import ParticipantNamesDialog from './ParticipantNamesDialog';


const SettingsMenu: React.FC = _ => {

  const cache = useDataCache();
  const settings = useSettings();
  const [rulesOpen, setRulesOpen] = useState(false);
  const [participantNamesOpen, setParticipantNamesOpen] = useState(false);
  const [anchorEl, setAnchorEl] = useState<null | HTMLElement>(null);

  const onToggleOpen = (event: React.MouseEvent<HTMLElement>) => {
    const enabled = anchorEl ? null : event.currentTarget;
    setAnchorEl(enabled);
    cache.setSettingsEditMode(!!enabled);
  };

  const onClose = () => {
    setAnchorEl(null);
    cache.setSettingsEditMode(false);
  };

  // Theme toggle separately from menu item click
  const onToggleDarkMode = () => {
    settings.toggleDarkMode();
    onClose();
  };

  const onAuthTest = () => {
    onClose();
    void getAuthedUser(true).then(
      () => toast.success('Google sign-in succeeded.'),
      () => toast.error('Google sign-in failed or was cancelled.'),
    );
  };

  // const onUnignoreAllWarnings = () => {
  //   onClose();

  //   // List of all localStorage keys for ignored warnings
  //   const warningKeys = [
  //     'gMaelstrom_ignoreHostWarning',
  //     // Add more warning keys here as they are implemented
  //   ];

  //   // Remove all ignored warning preferences
  //   warningKeys.forEach(key => {
  //     localStorage.removeItem(key);
  //   });

  //   // Show confirmation toast
  //   toast.success('All warning preferences have been reset. Warnings will now appear again when applicable.', {
  //     autoClose: 4000,
  //   });
  // };


  return <>

    <IconButton
      sx={{
        mx: -0.75,
        // zIndex allows the button to be clickable even when the menu is open
        zIndex: (theme) => theme.zIndex.modal + 1 
      }} 
      size="large"
      onClick={onToggleOpen}
      title="Settings"
    >
      <SettingsIcon />
    </IconButton>

    <Popper
      open={Boolean(anchorEl)}
      anchorEl={anchorEl}
      placement="bottom-end"
      disablePortal
      sx={{ zIndex: theme => theme.zIndex.modal }}
    >
      <Paper elevation={8}>
        <MenuList dense disablePadding sx={{
          pb: 0.5,
          '& .MuiMenuItem-root': { py: 0.5 },
          '& .MuiDivider-root, & .MuiMenuItem-root + .MuiDivider-root': { my: 0.5, minHeight: 0 },
        }}>
          <Box px={2} py={0.5}>
            <Typography variant="subtitle1">Settings</Typography>
          </Box>

          <Divider />

      <MenuItem
        onClick={onToggleDarkMode} // it seems nice to have the whole menu item clickable versus needing to click the toggle widget specifically
        sx={{
          justifyContent: 'space-between',
          '&&': { minHeight: 0, pt: 0.5, pb: 0.25 },
          '& .MuiListItemText-root': { my: 0 },
        }}
      >
        <Box display="flex" alignItems="center">
          <ListItemIcon>
            {settings.darkMode ? <DarkModeIcon color="primary" /> : <LightModeIcon color="primary" />}
          </ListItemIcon>
          <ListItemText>{settings.darkMode ? 'Dark Mode' : 'Light Mode'}</ListItemText>
        </Box>
        <Switch size="small" checked={settings.darkMode} onChange={onToggleDarkMode} />
      </MenuItem>

      <Divider />

      <MenuItem sx={{ justifyContent: 'space-between', gap: 2 }} onClick={() => settings.setThreadMessagesNewestFirst(!settings.threadMessagesNewestFirst)}>
        <ListItemText primary="Newest messages first" secondary="Order within a thread" />
        <Switch
          size="small"
          checked={settings.threadMessagesNewestFirst}
          onClick={event => event.stopPropagation()}
          onChange={event => settings.setThreadMessagesNewestFirst(event.target.checked)}
          slotProps={{ input: { 'aria-label': 'Show newest messages first in threads' } }}
        />
      </MenuItem>

      <Divider />

      <MenuItem sx={{ justifyContent: 'space-between', gap: 2 }} onClick={() => settings.setShowActualThreadDates(!settings.showActualThreadDates)}>
        <ListItemText primary="Show actual dates" secondary="Thread list; off shows relative dates" />
        <Switch
          size="small"
          checked={settings.showActualThreadDates}
          onClick={event => event.stopPropagation()}
          onChange={event => settings.setShowActualThreadDates(event.target.checked)}
          slotProps={{ input: { 'aria-label': 'Show actual dates in thread list' } }}
        />
      </MenuItem>

      <Divider />

      <MenuItem sx={{ justifyContent: 'space-between', gap: 2 }} onClick={e => e.stopPropagation()}>
        <ListItemText primary="Polling Interval" secondary="Seconds; 0 disables polling" />
        <TextField
          type="number"
          size="small"
          value={settings.pollingIntervalSeconds}
          onChange={event => {
            const nextValue = Number(event.target.value);
            if (Number.isNaN(nextValue) || nextValue < 0) return;
            settings.setPollingIntervalSeconds(nextValue);
          }}
          onClick={e => e.stopPropagation()}
          slotProps={{
            htmlInput: {
              min: 0,
              step: 1,
            },
          }}
          sx={{ width: 90 }}
        />
      </MenuItem>

      <Divider />

      {/* <MenuItem onClick={onUnignoreAllWarnings}>
        <ListItemIcon>
          <WarningIcon color="primary" />
        </ListItemIcon>
        <ListItemText>Un-Ignore All Warnings</ListItemText>
      </MenuItem> */}

          <MenuItem onClick={() => { onClose(); setRulesOpen(true); }}>Strip Embedded Redirects...</MenuItem>
          <Divider />
          <MenuItem onClick={() => { onClose(); setParticipantNamesOpen(true); }}>Include Domains for Usernames...</MenuItem>
          <Divider />
          <MenuItem onClick={onAuthTest}>Auth Test</MenuItem>
          <Divider />
          <MenuItem onClick={() => toast.info("fresh toast!")}>Toast Test</MenuItem>
        </MenuList>
      </Paper>
    </Popper>
    <LinkRulesDialog open={rulesOpen} onClose={() => setRulesOpen(false)} />
    <ParticipantNamesDialog open={participantNamesOpen} onClose={() => setParticipantNamesOpen(false)} />
  </>;
};

export default SettingsMenu;

