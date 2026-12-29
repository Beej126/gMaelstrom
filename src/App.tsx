import React from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import './AppGlobal.scss';
import { Box, Paper, Portal, Toolbar, Typography } from '@mui/material';
import Header from './Header';
import LabelsSidePanel from './LabelsSidePanel';
import { AuthFailed } from './AuthFailed';
import ThreadList from './ThreadList';
import ThreadDetail from './ThreadDetail';
import { useDataCache } from './services/ctxLabelAndThreadCoordinator';

const App: React.FC = () => {
  const { checkedRowIds, movingSelectedThreads, trashingSelectedThreads } = useDataCache();
  const hasSelectedThreads = checkedRowIds.type === 'include' && checkedRowIds.ids.size > 0;
  return (
    <Router>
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
          <Header />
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

        </Box>

      </div>
    </Router>
  );
};

export default App;
