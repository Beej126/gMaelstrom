import React, { useState } from 'react';
import {
  InputBase,
  IconButton,
  Box,
  Button,
  Typography,
} from '@mui/material';
import { styled, alpha } from '@mui/material/styles';
import SearchIcon from '@mui/icons-material/Search';
import HelpOutlineIcon from '@mui/icons-material/HelpOutline';
import CalendarMonthIcon from '@mui/icons-material/CalendarMonth';
import EventNoteIcon from '@mui/icons-material/EventNote';
import CreateIcon from '@mui/icons-material/Create';
import GMaelstromIcon from './AppLogoSvg';
import { toast } from 'react-toastify';
import MenuProfile from './HeaderMenu_Profile';
import MenuSettings from './HeaderMenu_Settings';
import MarkEmailUnreadIcon from '@mui/icons-material/MarkEmailUnread';
import MarkEmailReadIcon from '@mui/icons-material/MarkEmailRead';
import RefreshIcon from '@mui/icons-material/Refresh';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import { useDataCache } from './services/ctxLabelAndThreadCoordinator';
import { useMatch, useNavigate } from 'react-router-dom';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import { markApiThreadAsRead } from './services/gMailApi';
import { isRead } from './helpers/emailParser';

const Search = styled('div')(({ theme }) => ({
  position: 'relative',
  borderRadius: theme.shape.borderRadius,
  backgroundColor: theme.palette.mode === 'dark'
    ? alpha(theme.palette.common.white, 0.15)
    : alpha(theme.palette.common.black, 0.05),
  '&:hover': {
    backgroundColor: theme.palette.mode === 'dark'
      ? alpha(theme.palette.common.white, 0.25)
      : alpha(theme.palette.common.black, 0.1),
  },
}));

const SearchIconWrapper = styled('div')(({ theme }) => ({
  padding: theme.spacing(0, 2),
  height: '100%',
  position: 'absolute',
  display: 'flex',
  alignItems: 'center',
}));

const SearchInput = styled(InputBase)(({ theme }) => ({
  '& .MuiInputBase-input': {
    padding: theme.spacing(1, 1, 1, 0),
    paddingLeft: `calc(1em + ${theme.spacing(4)})`,
  },
}));

const Header: React.FC<{ calendarOpen: boolean; onToggleCalendar: () => void; onAddToCalendar: (threadId: string) => void }> = ({ calendarOpen, onToggleCalendar, onAddToCalendar }) => {
  const cache = useDataCache();
  const navigate = useNavigate();
  const threadRouteMatch = useMatch('/thread/:threadId');
  const currentThreadId = threadRouteMatch?.params.threadId;
  const inThreadDetailView = !!currentThreadId;
  const [searchQuery, setSearchQuery] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [threadActionPending, setThreadActionPending] = useState(false);

  const currentThreadHeader = currentThreadId
    ? cache.currentPageThreads.find(thread => thread.id === currentThreadId)
    : undefined;
  const isCurrentThreadRead = currentThreadHeader ? !currentThreadHeader.hasUnread : true;

  const onRefreshEmails = async () => {
    setRefreshing(true);
    await cache.refreshCurrentView();
    setRefreshing(false);
  };

  const onSearchChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    setSearchQuery(event.target.value);
  };

  const onSearchSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    toast.info("TBD =)");
  };

  const onToggleCurrentThreadRead = async () => {
    if (!currentThreadId) return;

    setThreadActionPending(true);
    try {
      let markAsRead = !isCurrentThreadRead;
      if (!currentThreadHeader) {
        const threadMessages = await cache.getCachedThreadMessages(currentThreadId);
        markAsRead = !threadMessages.every(message => isRead(message));
      }

      await markApiThreadAsRead(currentThreadId, markAsRead);
      cache.setCachedThreadReadState(currentThreadId, markAsRead);
    } finally {
      setThreadActionPending(false);
    }
  };

  const onTrashCurrentThread = async () => {
    if (!currentThreadId) return;

    setThreadActionPending(true);
    try {
      await cache.trashThreadById(currentThreadId);
      navigate('/', { replace: true });
    } catch {
      // The API reports the error; keep the current thread open.
    } finally {
      setThreadActionPending(false);
    }
  };

  const onMarkSelectedThreads = async () => {
    if (cache.selectedThreadsMarkAsRead === undefined || threadActionPending) return;
    setThreadActionPending(true);
    try {
      await cache.markCheckedRowIdsAsRead(cache.selectedThreadsMarkAsRead);
    } catch {
      // The API reports the error.
    } finally {
      setThreadActionPending(false);
    }
  };

  const onComposeClick = () => {
    toast.info("TBD =)");
  };
  return <>

    <GMaelstromIcon titleAccess="gMaelstrom" sx={{ color: 'rgb(33, 150, 243)', fontSize: 30, cursor: 'pointer' }} onClick={() => window.location.reload()} />

    <Typography variant="h6" component="div" sx={{ fontWeight: 600, ml: 1 }}>
      {cache.labels.byId(cache.selectedLabelId)?.displayName}
    </Typography>

    <IconButton sx={{ left: -5, width: 35 }} size="large" onClick={onRefreshEmails} aria-label="Refresh thread list" title="Refresh thread list" disabled={refreshing || cache.loading}>
      <RefreshIcon fontSize="small" />
    </IconButton>

    <Button
      variant="contained"
      color="primary"
      startIcon={<CreateIcon />}
      onClick={onComposeClick}
      sx={{ mr: 1.5 }}
    >Compose</Button>

    <Box
      sx={{
        px: 1, borderRadius: 2,
        border: theme => `2px solid ${theme.palette.divider}`,
        bgcolor: theme => theme.palette.mode === 'dark' ? '#232323' : '#fafbfc',
      }}
    >
      {inThreadDetailView ? (
        <>
          <span title="Return to thread list">
            <IconButton
              aria-label="Return to thread list"
              size="small"
              onClick={() => navigate('/')}
            >
              <ArrowBackIcon />
            </IconButton>
          </span>

          <span title="Add thread to calendar">
            <IconButton aria-label="Add thread to calendar" size="small" onClick={() => currentThreadId && onAddToCalendar(currentThreadId)}>
              <EventNoteIcon />
            </IconButton>
          </span>

          <span title={isCurrentThreadRead ? 'Mark thread as unread' : 'Mark thread as read'}>
            <IconButton
              aria-label={isCurrentThreadRead ? 'Mark thread as unread' : 'Mark thread as read'}
              size="small"
              onClick={() => void onToggleCurrentThreadRead()}
              disabled={threadActionPending}
            >
              {isCurrentThreadRead ? <MarkEmailReadIcon /> : <MarkEmailUnreadIcon />}
            </IconButton>
          </span>

          <span title={cache.selectedLabelId === 'TRASH' ? 'Thread is already in Trash' : 'Move thread to trash'}>
            <IconButton
              aria-label="Move thread to trash"
              size="small"
              onClick={() => void onTrashCurrentThread()}
              disabled={threadActionPending || cache.selectedLabelId === 'TRASH'}
            >
              <DeleteOutlineIcon />
            </IconButton>
          </span>
        </>
      ) : (<>
        <span title={cache.selectedThreadsMarkAsRead === undefined && cache.checkedRowIds.ids.size ? 'Read state unavailable for some selected threads' : `Mark selected threads as ${cache.selectedThreadsMarkAsRead === false ? 'unread' : 'read'}`}>
          <IconButton
            aria-label={`Mark selected threads as ${cache.selectedThreadsMarkAsRead === false ? 'unread' : 'read'}`}
            size="small"
            onClick={() => void onMarkSelectedThreads()}
            disabled={cache.selectedThreadsMarkAsRead === undefined || threadActionPending || cache.trashingSelectedThreads || cache.movingSelectedThreads}
          >
            {cache.selectedThreadsMarkAsRead === false ? <MarkEmailUnreadIcon /> : <MarkEmailReadIcon />}
          </IconButton>
        </span>
        <span title={cache.selectedLabelId === 'TRASH' ? 'Threads are already in Trash' : 'Move selected threads to trash'}>
          <IconButton
            aria-label="Move selected threads to trash"
            size="small"
            onClick={() => void cache.trashSelectedThreads()}
            disabled={!cache.checkedRowIds.ids.size || cache.selectedLabelId === 'TRASH' || threadActionPending || cache.trashingSelectedThreads || cache.movingSelectedThreads}
          >
            <DeleteOutlineIcon />
          </IconButton>
        </span>
      </>)}

    </Box>

    <Box component="form" onSubmit={onSearchSubmit} sx={{ flexGrow: 1, mx: 2 }}>
      <Search>
        <SearchIconWrapper>
          <SearchIcon />
        </SearchIconWrapper>
        <SearchInput
          placeholder="Search threads…"
          inputProps={{ 'aria-label': 'search' }}
          value={searchQuery}
          onChange={onSearchChange}
          fullWidth
        />
      </Search>
    </Box>

    <IconButton size="large" onClick={onToggleCalendar} aria-label={calendarOpen ? 'Hide calendar' : 'Show calendar'} aria-expanded={calendarOpen} title={calendarOpen ? 'Hide calendar' : 'Show calendar'}>
      <CalendarMonthIcon />
    </IconButton>
    <IconButton sx={{ mx: -0.75 }} size="large" component="a" href="https://github.com/Beej126/gMaelstrom#readme" target="_blank" rel="noopener noreferrer" title="Help">
      <HelpOutlineIcon />
    </IconButton>

    <MenuSettings />

    <MenuProfile />

  </>;
};

export default Header;
