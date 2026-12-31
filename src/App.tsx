import React, { useEffect, useRef, useState } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import './AppGlobal.scss';
import { Backdrop, Box, CircularProgress, Paper, Portal, Toolbar, Typography } from '@mui/material';
import Header from './Header';
import LabelsSidePanel from './LabelsSidePanel';
import { AuthFailed } from './AuthFailed';
import ThreadList from './ThreadList';
import ThreadDetail from './ThreadDetail';
import { useDataCache } from './services/ctxLabelAndThreadCoordinator';
import { useWaitingForAuthPopup } from './services/gAuthApi';
import CalendarSidePanel from './CalendarSidePanel';
import { useLocalStorageState } from './helpers/useStorageState';
import { getSubject } from './helpers/emailParser';

const AppContent: React.FC = () => {
  const [calendarOpen, setCalendarOpen] = useLocalStorageState<boolean>('calendarPanelOpen', false);
  const { checkedRowIds, movingSelectedThreads, trashingSelectedThreads, selectedLabelId, getCachedThreadMessages } = useDataCache();
  const location = useLocation();
  const draftSequence = useRef(0);
  const [calendarDraft, setCalendarDraft] = useState<{ id: number; threadId: string; locationKey: string; labelId?: string; title: string | null } | null>(null);
  const activeDraft = calendarDraft?.locationKey === location.key && calendarDraft.labelId === selectedLabelId ? calendarDraft : null;
  const draftId = activeDraft?.id;
  const draftThreadId = activeDraft?.threadId;
  useEffect(() => {
    setCalendarDraft(draft => draft && (draft.locationKey !== location.key || draft.labelId !== selectedLabelId) ? null : draft);
  }, [location.key, selectedLabelId]);
  useEffect(() => {
    if (draftId === undefined || !draftThreadId) return;
    let cancelled = false;
    void getCachedThreadMessages(draftThreadId).then(messages => {
      if (cancelled) return;
      const ordered = [...messages].sort((a, b) => Number(a.internalDate ?? 0) - Number(b.internalDate ?? 0));
      const latest = ordered[ordered.length - 1];
      setCalendarDraft(draft => draft?.id === draftId ? { ...draft, title: getSubject(latest) || '(No subject)' } : draft);
    }).catch(() => { if (!cancelled) setCalendarDraft(draft => draft?.id === draftId ? { ...draft, title: '' } : draft); });
    return () => { cancelled = true; };
  }, [draftId, draftThreadId, getCachedThreadMessages]);
  const waitingForAuthPopup = useWaitingForAuthPopup();
  const hasSelectedThreads = checkedRowIds.type === 'include' && checkedRowIds.ids.size > 0;
  return (
    <>
      <Backdrop open={waitingForAuthPopup} sx={{ zIndex: theme => theme.zIndex.modal + 2 }}>
        <Paper role="status" aria-live="polite" elevation={12} sx={{ p: 4, mx: 2, textAlign: 'center', maxWidth: 440 }}>
          <CircularProgress sx={{ mb: 2 }} />
          <Typography variant="h5" component="h2" gutterBottom>
            Waiting for Google sign-in
          </Typography>
          <Typography>
            Complete sign-in in the Google popup window to continue. Check behind this window if you don&apos;t see it.
          </Typography>
        </Paper>
      </Backdrop>
      {hasSelectedThreads && (
        <Portal>
          <Paper
            role="status"
            elevation={12}
            sx={{
              position: 'fixed', top: 16, left: '50%', transform: 'translateX(-50%)',
              zIndex: theme => theme.zIndex.modal + 1, pointerEvents: 'none',
              px: 3, py: 2, border: 2, borderColor: 'primary.main', borderRadius: 2,
              maxWidth: 'calc(100vw - 32px)', textAlign: 'center',
            }}
          >
            <Typography variant="h6" component="div" sx={{ fontWeight: 700 }}>
              {trashingSelectedThreads ? 'Moving selected threads to Trash…' : movingSelectedThreads ? 'Moving selected threads…' : 'Select a label to MOVE selected threads'}
            </Typography>
          </Paper>
        </Portal>
      )}
      <div style={{
        height: "100vh",
        minHeight: 0,
        display: "flex", flexDirection: "column",
        overflow: 'hidden',
      }}>

        <Toolbar 
          disableGutters // removes the default left/right inset
          sx={{ px: 1.5 }} >
          <Header calendarOpen={calendarOpen} onToggleCalendar={() => { if (calendarOpen) setCalendarDraft(null); setCalendarOpen(!calendarOpen); }} onAddToCalendar={threadId => { setCalendarDraft({ id: ++draftSequence.current, threadId, locationKey: location.key, labelId: selectedLabelId, title: null }); setCalendarOpen(true); }} />
        </Toolbar>

        <Box sx={{
          flex: 1, minHeight: 0,
          overflow: 'hidden',
          display: 'flex'
        }}>

          <LabelsSidePanel />

          <Box sx={{
            flex: 1, minWidth: 0, minHeight: 0,
            overflow: 'hidden',
            display: 'flex', flexDirection: 'column'
          }}>
            <AuthFailed />

            <Routes>
              <Route path="/" element={<ThreadList />} />
              <Route path="/thread/:threadId" element={<ThreadDetail />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>

          </Box>

          <CalendarSidePanel open={calendarOpen} onClose={() => { setCalendarDraft(null); setCalendarOpen(false); }} emailDraft={activeDraft} onCancelEmailDraft={() => setCalendarDraft(null)} />

        </Box>

      </div>
    </>
  );
};

const App: React.FC = () => <Router><AppContent /></Router>;
export default App;
