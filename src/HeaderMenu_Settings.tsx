import React, { useState } from 'react';
import {
  Menu,
  MenuItem,
  Divider,
  Box,
  Typography,
  ListItemIcon,
  ListItemText,
  Switch,
  IconButton
} from '@mui/material';
import DarkModeIcon from '@mui/icons-material/DarkMode';
import LightModeIcon from '@mui/icons-material/LightMode';
import SettingsIcon from '@mui/icons-material/Settings';
import { useSettings } from './services/ctxSettings';
import { toast } from 'react-toastify';
import { useDataCache } from './services/ctxDataCache';


const SettingsMenu: React.FC = _ => {

  const cache = useDataCache();
  const settings = useSettings();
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

    <Menu
      // lowering the zIndex down to 1 (theme default 1300) allows the label panel settings to be clickable while the menu is open
      sx={{ zIndex: 1 }}
      disablePortal={true}
      anchorEl={anchorEl}
      open={Boolean(anchorEl)}

      onClose={(_event, reason) => {
        // ignore backdrop clicks; only close via icon toggle or explicit handlers (e.g. ESC key)
        //   this way leaving menu open also becomes an edit mode for the labels side panel (and anything else that comes up like that)
        if ((reason as string) !== 'backdropClick') onClose();
      }}

    >
      <Box px={2} py={1}>
        <Typography variant="subtitle1">Settings</Typography>
      </Box>

      <Divider />

      <MenuItem
        onClick={onToggleDarkMode} // it seems nice to have the whole menu item clickable versus needing to click the toggle widget specifically
        sx={{ justifyContent: 'space-between' }}
      >
        <Box display="flex" alignItems="center">
          <ListItemIcon>
            {settings.darkMode ? <DarkModeIcon color="primary" /> : <LightModeIcon color="primary" />}
          </ListItemIcon>
          <ListItemText>{settings.darkMode ? 'Dark Mode' : 'Light Mode'}</ListItemText>
        </Box>
        <Switch checked={settings.darkMode} onChange={onToggleDarkMode} />
      </MenuItem>

      <Divider sx={{ my: 0, minHeight: 0 }} />

      {/* <MenuItem onClick={onUnignoreAllWarnings}>
        <ListItemIcon>
          <WarningIcon color="primary" />
        </ListItemIcon>
        <ListItemText>Un-Ignore All Warnings</ListItemText>
      </MenuItem> */}

      <MenuItem onClick={() => toast.info("fresh toast!")}>Toast Test</MenuItem>

    </Menu>
  </>;
};

export default SettingsMenu;
