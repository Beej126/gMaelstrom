import React, { useMemo, useCallback, useRef } from 'react';
import { Box, IconButton, MenuItem, Typography } from '@mui/material';
import { DataGrid, GridColDef, GridColumnMenu, GridColumnMenuItemProps, GridColumnMenuProps, GridColumnResizeParams, GridRenderCellParams, GridRowParams } from '@mui/x-data-grid';
import type { GridLocaleText } from '@mui/x-data-grid';
import { formatDistanceToNow } from 'date-fns';
import { useNavigate } from 'react-router-dom';
import AttachFileIcon from '@mui/icons-material/AttachFile';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import CompareArrows from '@mui/icons-material/CompareArrows';
import SubdirectoryArrowRightIcon from '@mui/icons-material/SubdirectoryArrowRight';
import { useDataCache } from './services/ctxLabelAndThreadCoordinator';
import { getHeaderValue, getSubject, getDate } from './helpers/emailParser';
import useMuiGridHelpers from './helpers/useMuiGridHelpers';
import { GThreadHeader } from './services/gMailApi';
import { ThreadListAutoSizeField, ThreadListColumnWidths, useSettings } from './services/ctxSettings';
import { useUser } from './services/gAuthApi';
import { formatParticipantAddress } from './helpers/participantNames';
import SenderFavicon from './SenderFavicon';

const emailRowHeight = 26;
const MAX_VISIBLE_PARTICIPANTS = 5;
const READ_ROW_OPACITY = 0.7;
const formatThreadDate = (date: string, showActualDate: boolean): string => {
  if (!date) return '';
  return showActualDate ? new Date(date).toLocaleDateString() : formatDistanceToNow(date).replace(/^about\s+/, '~');
};
const THREAD_GRID_LOCALE_TEXT: Partial<GridLocaleText> = {
  paginationDisplayedRows: ({ from, to, count, estimated }) =>
    `${from}–${to} of ${count !== -1 ? count : estimated && estimated > to ? `~${estimated}` : `more than ${to}`}`,
};
const DEFAULT_THREAD_LIST_COLUMN_WIDTHS: Record<ThreadListAutoSizeField, number> = {
  from: 150,
  subject: 360,
  date: 120,
  labels: 180,
};

type ParsedMailbox = {
  name: string;
  address?: string;
};

const isEmailLike = (value: string): boolean => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());

const splitAddressHeader = (rawHeaderValue: string): string[] => {
  if (!rawHeaderValue.trim()) return [];

  const parts = rawHeaderValue.match(/(?:[^,"<]|"[^"]*"|<[^>]*>)+/g);
  return (parts ?? []).map(part => part.trim()).filter(Boolean);
};

const parseMailbox = (rawPart: string): ParsedMailbox => {
  const bracketMatch = rawPart.match(/^\s*(?:["']?(.+?)["']?\s*)?<([^>]+)>\s*$/);
  if (bracketMatch) {
    const name = (bracketMatch[1] ?? '').trim();
    const address = bracketMatch[2].trim();
    const resolvedName = isEmailLike(name) ? '' : name;
    return {
      name: resolvedName,
      address,
    };
  }

  const trimmed = rawPart.trim();
  if (isEmailLike(trimmed)) {
    return { name: '', address: trimmed };
  }

  return { name: trimmed };
};

const getThreadParticipants = (thread: GThreadHeader, currentUserEmail: string | undefined, names: string[]): string => {
  const message = thread.latestMessage;
  const rawParticipants = ['from', 'to', 'cc']
    .flatMap(header => splitAddressHeader(getHeaderValue(message, header)));

  const normalizedUserEmail = currentUserEmail?.trim().toLowerCase();
  const uniqueParticipants: string[] = [];
  const seen = new Set<string>();
  let includesCurrentUser = false;

  rawParticipants.forEach(rawParticipant => {
    const participant = parseMailbox(rawParticipant);
    const normalizedAddress = participant.address?.trim().toLowerCase();
    const isMe = !!normalizedUserEmail && !!normalizedAddress && normalizedAddress === normalizedUserEmail;
    if (isMe) {
      includesCurrentUser = true;
      return;
    }
    const localPart = participant.address?.slice(0, participant.address.lastIndexOf('@'));
    const displayNameIsUsername = !!localPart && participant.name.toLowerCase() === localPart.toLowerCase();
    const display = ((participant.name && !displayNameIsUsername) ? participant.name : formatParticipantAddress(participant.address, names)).trim();
    if (!display) return;

    const dedupeKey = normalizedAddress || display.toLowerCase();
    if (seen.has(dedupeKey)) return;
    seen.add(dedupeKey);
    uniqueParticipants.push(display);
  });

  if (uniqueParticipants.length === 0 && includesCurrentUser) uniqueParticipants.push('me');

  if (uniqueParticipants.length > MAX_VISIBLE_PARTICIPANTS) {
    return [...uniqueParticipants.slice(0, MAX_VISIBLE_PARTICIPANTS), '...'].join(', ');
  }

  return uniqueParticipants.join(', ');
};

type ThreadListColumnMenuAutoSizeItemProps = GridColumnMenuItemProps & {
  autoSizeField?: ThreadListAutoSizeField;
  onSetAutoSizeField?: (field: ThreadListAutoSizeField) => void;
};

const ThreadListColumnMenuAutoSizeItem: React.FC<ThreadListColumnMenuAutoSizeItemProps> = ({
  autoSizeField,
  colDef,
  onClick,
  onSetAutoSizeField,
}) => {
  const handleClick = useCallback((event: React.MouseEvent<HTMLLIElement>) => {
    if (!onSetAutoSizeField) return;
    onSetAutoSizeField(colDef.field as ThreadListAutoSizeField);
    onClick(event);
  }, [colDef.field, onClick, onSetAutoSizeField]);

  return (
    <MenuItem selected={autoSizeField === colDef.field} onClick={handleClick}>
      <CompareArrows fontSize="small" style={{ marginRight: 16 }} />
      Auto-size
    </MenuItem>
  );
};

type ThreadListColumnMenuProps = GridColumnMenuProps & {
  autoSizeField?: ThreadListAutoSizeField;
  onSetAutoSizeField?: (field: ThreadListAutoSizeField) => void;
};

const ThreadListColumnMenu: React.FC<ThreadListColumnMenuProps> = ({ autoSizeField, onSetAutoSizeField, ...props }) => (
  <GridColumnMenu
    {...props}
    slots={{
      columnMenuAutoSizeItem: ThreadListColumnMenuAutoSizeItem,
    }}
    slotProps={{
      columnMenuAutoSizeItem: {
        autoSizeField,
        displayOrder: 25,
        onSetAutoSizeField,
      },
    }}
  />
);

const ThreadList: React.FC = () => {
  const cache = useDataCache();
  const cacheRef = useRef(cache);
  cacheRef.current = cache;
  const settings = useSettings();
  const user = useUser();
  const navigate = useNavigate();
  const refGrid = useMuiGridHelpers(emailRowHeight, cache.setPageSize);

  const onTrashThread = useCallback(async (event: React.MouseEvent, threadId: string) => {
    event.stopPropagation();
    try { await cacheRef.current.trashThreadById(threadId); } catch { /* The API reports the error. */ }
  }, []);

  const labelNames = JSON.stringify(cache.labels.sortedFiltered.map(label => [label.id, label.displayName, label.isSystem]));
  const selectedLabelId = cache.selectedLabelId;
  const paginationMeta = useMemo(() => ({ hasNextPage: cache.hasNextPage }), [cache.hasNextPage]);
  const labelThreadCount = cache.labels.byId(cache.selectedLabelId)?.threadCount;
  const estimatedThreadCount = labelThreadCount !== undefined && labelThreadCount > (cache.currentPage * cache.pageSize + cache.currentPageThreads.length)
    ? labelThreadCount : cache.totalThreads;

  const getStoredWidth = useCallback((field: ThreadListAutoSizeField) => {
    return settings.threadListColumnWidths[field] ?? DEFAULT_THREAD_LIST_COLUMN_WIDTHS[field];
  }, [settings.threadListColumnWidths]);

  const onColumnWidthChange = useCallback((params: GridColumnResizeParams) => {
    const field = params.colDef.field as ThreadListAutoSizeField;
    if (!['from', 'subject', 'date', 'labels'].includes(field)) return;

    const nextWidth = Math.round(params.width);
    if (settings.threadListColumnWidths[field] === nextWidth) return;

    settings.setThreadListColumnWidths({
      ...settings.threadListColumnWidths,
      [field]: nextWidth,
    } satisfies ThreadListColumnWidths);
  }, [settings]);

  const renderHeaderLabel = useCallback((label: string, field: ThreadListAutoSizeField) => (
    <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5 }}>
      <Box component="span">{label}</Box>
      {settings.threadListAutoSizeField === field ? <CompareArrows fontSize="small" titleAccess="Auto-sized column" /> : null}
    </Box>
  ), [settings.threadListAutoSizeField]);

  const columns = useMemo<GridColDef<GThreadHeader>[]>(() => [
    {
      field: 'from',
      headerName: 'From',
      renderHeader: () => renderHeaderLabel('From', 'from'),
      ...(settings.threadListAutoSizeField === 'from' ? { flex: 1, minWidth: 150 } : { width: getStoredWidth('from') }),
      valueGetter: (_unused, row) => getThreadParticipants(row, user?.email, settings.participantNames),
      renderCell: params => {
        return <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, minWidth: 0, height: '100%', opacity: params.row.hasUnread ? 1 : READ_ROW_OPACITY, fontWeight: params.row.hasUnread ? 700 : 400 }}>
          <SenderFavicon message={params.row.latestMessage} darkMode={settings.darkMode} />
          <Box component="span" sx={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{getThreadParticipants(params.row, user?.email, settings.participantNames)}</Box>
        </Box>;
      },
      resizable: true,
    },
    {
      field: 'subject',
      headerName: 'Subject',
      renderHeader: () => renderHeaderLabel('Subject', 'subject'),
      ...(settings.threadListAutoSizeField === 'subject' ? { flex: 1, minWidth: 360 } : { width: getStoredWidth('subject') }),
      resizable: true,
      renderCell: (params: GridRenderCellParams<GThreadHeader>) => (
        <Box sx={{ width: '100%', overflow: 'hidden' }}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, minWidth: 0 }}>
            {params.row.attachmentCount > 0 ? (
              <Box sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.15, flexShrink: 0, opacity: 1 }} title={`${params.row.attachmentCount} attachment${params.row.attachmentCount === 1 ? '' : 's'}`}>
                {params.row.attachmentCount > 1 ? <Box component="span" sx={{ fontSize: '0.85em', fontWeight: 700 }}>{params.row.attachmentCount}</Box> : null}
                <AttachFileIcon fontSize="inherit" titleAccess="Attachment" sx={{ fontSize: '1.05em' }} />
              </Box>
            ) : null}
            <Typography
              variant="body2"
              sx={{
                display: 'flex',
                alignItems: 'center',
                gap: 0.5,
                flex: 1,
                minWidth: 0,
                opacity: params.row.hasUnread ? 1 : READ_ROW_OPACITY,
                fontWeight: params.row.hasUnread ? 700 : 400,
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              <Box component="span" sx={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {getSubject(params.row.latestMessage) || '(No subject)'}
              </Box>
              {params.row.messageCount > 1 ? (
                <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', ml: 0.5, fontSize: '0.95em' }}>
                  
                  [<SubdirectoryArrowRightIcon sx={{ fontSize: '1.05em', mr: 0.125 }} />{params.row.messageCount}]
                </Box>
              ) : null}
            </Typography>
            <Box className="thread-row-actions" sx={{ display: 'flex', alignItems: 'center', flexShrink: 0, transform: 'translateY(-2px)'}}>
              <IconButton
                size="small"
                aria-label="Move thread to trash"
                title={selectedLabelId === 'TRASH' ? 'Thread is already in Trash' : 'Move thread to trash'}
                disabled={selectedLabelId === 'TRASH'}
                onClick={event => void onTrashThread(event, params.row.id)}
                onMouseDown={event => event.stopPropagation()}
              >
                <DeleteOutlineIcon fontSize="small" />
              </IconButton>
            </Box>
          </Box>
          <Typography
            variant="caption"
            color="text.secondary"
            sx={{
              display: 'block',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}
          >
            {params.row.snippet}
          </Typography>
        </Box>
      ),
    },
    {
      field: 'date',
      headerName: 'Date',
      renderHeader: () => renderHeaderLabel('Date', 'date'),
      ...(settings.threadListAutoSizeField === 'date' ? { flex: 1, minWidth: 120 } : { width: getStoredWidth('date') }),
      valueGetter: (_unused, row) => {
        const date = getDate(row.latestMessage);
        return formatThreadDate(date, settings.showActualThreadDates);
      },
      renderCell: params => {
        const date = getDate(params.row.latestMessage);
        return (
          <Box sx={{ opacity: params.row.hasUnread ? 1 : READ_ROW_OPACITY, fontWeight: params.row.hasUnread ? 700 : 400, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {formatThreadDate(date, settings.showActualThreadDates)}
          </Box>
        );
      },
      resizable: true,
    },
    {
      field: 'labels',
      headerName: 'Labels',
      renderHeader: () => renderHeaderLabel('Labels', 'labels'),
      ...(settings.threadListAutoSizeField === 'labels' ? { flex: 1, minWidth: 160 } : { width: getStoredWidth('labels') }),
      renderCell: (params: GridRenderCellParams<GThreadHeader>) => {
        const labels = (params.row.labelIds ?? [])
          .map(labelId => cacheRef.current.labels.byId(labelId))
          .filter((label): label is NonNullable<ReturnType<typeof cacheRef.current.labels.byId>> => !!label);

        const userLabels = labels
          .filter(label => !label.isSystem)
          .map(label => label.displayName)
          .sort();

        const systemLabels = labels
          .filter(label => label.isSystem)
          .map(label => label.displayName)
          .sort();

        return (
          <Box sx={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {userLabels.length ? userLabels.join(', ') : null}
            {systemLabels.length ? (
              <Box component="span" sx={{ fontSize: '0.82em', opacity: 0.72 }}>
                {userLabels.length ? ` - ${systemLabels.join(', ')}` : systemLabels.join(', ')}
              </Box>
            ) : null}
          </Box>
        );
      },
      resizable: true,
    },
  ], [selectedLabelId, labelNames, getStoredWidth, onTrashThread, renderHeaderLabel, settings.threadListAutoSizeField, settings.showActualThreadDates, settings.participantNames, settings.darkMode, user?.email]);

  const onRowClick = useCallback((params: GridRowParams<GThreadHeader>) => {
    if (cache.checkedRowIds.type === 'include' && cache.checkedRowIds.ids.size > 0) return;
    navigate(`/thread/${params.row.id}`);
  }, [cache.checkedRowIds, navigate]);

  return (
    <Box sx={{ flex: 1, minHeight: 0, overflow: 'hidden', pointerEvents: cache.movingSelectedThreads || cache.trashingSelectedThreads ? 'none' : undefined }} ref={refGrid}>
      <DataGrid
        autoHeight={false}
        loading={cache.loading}
        rows={cache.currentPageThreads}
        rowHeight={emailRowHeight}
        rowCount={cache.hasNextPage ? -1 : cache.totalThreads}
        estimatedRowCount={cache.hasNextPage && estimatedThreadCount > 0 ? estimatedThreadCount : undefined}
        paginationMeta={paginationMeta}
        localeText={THREAD_GRID_LOCALE_TEXT}
        onRowClick={onRowClick}
        onColumnWidthChange={onColumnWidthChange}
        getRowClassName={params => params.row.hasUnread ? 'email-unread' : 'email-read'}
        columns={columns}
        slots={{
          columnMenu: ThreadListColumnMenu,
        }}
        slotProps={{
          columnMenu: {
            autoSizeField: settings.threadListAutoSizeField,
            onSetAutoSizeField: settings.setThreadListAutoSizeField,
          } as ThreadListColumnMenuProps,
        }}
        checkboxSelection={true}
        disableRowSelectionExcludeModel
        keepNonExistentRowsSelected
        disableRowSelectionOnClick={true}
        rowSelectionModel={cache.checkedRowIds}
        onRowSelectionModelChange={cache.setCheckedRowIds}
        disableColumnFilter={true}
        disableColumnSorting={true}
        sortingOrder={[]}
        paginationMode="server"
        paginationModel={{ page: cache.currentPage, pageSize: cache.pageSize }}
        onPaginationModelChange={({ page, pageSize }) => {
          cache.setPageSize(pageSize);
          if (page !== cache.currentPage) cache.setCurrentPage(page);
        }}
        pageSizeOptions={[cache.pageSize]}
        sx={{
          '--DataGrid-checkboxSelectionColWidth': '26px',
          '& .thread-row-actions': {
            opacity: 0,
            pointerEvents: 'none',
            transition: 'opacity 140ms ease-in-out',
          },
          '& .MuiDataGrid-row:hover .thread-row-actions': {
            opacity: 1,
            pointerEvents: 'auto',
          },
          '& .MuiDataGrid-columnHeaderTitle': {
            fontWeight: 400,
            opacity: READ_ROW_OPACITY,
          },
          '& .MuiDataGrid-cell, & .MuiDataGrid-cell.Mui-selected, & .MuiDataGrid-cell.Mui-selected:hover': {
            fontWeight: 400,
            backgroundColor: 'transparent !important',
          },
          '& .MuiDataGrid-row.email-unread .MuiDataGrid-cell': {
            fontWeight: 700,
          },
          '& .MuiDataGrid-cellContent': { opacity: READ_ROW_OPACITY },
          '& .MuiDataGrid-row.email-unread .MuiDataGrid-cellContent': { opacity: 1 },
          '& .MuiDataGrid-cellCheckbox, & .MuiDataGrid-columnHeaderCheckbox': {
            px: 0,
            width: 26,
            minWidth: '26px !important',
            maxWidth: '26px !important',
          },
          '& .MuiDataGrid-cellCheckbox .MuiCheckbox-root, & .MuiDataGrid-columnHeaderCheckbox .MuiCheckbox-root': {
            p: 0,
            m: 0,
            opacity: 0.1,
            transition: 'opacity 140ms ease-in-out',
          },
          '& .MuiDataGrid-row:hover .MuiDataGrid-cellCheckbox .MuiCheckbox-root, & .MuiDataGrid-cellCheckbox:hover .MuiCheckbox-root, & .MuiDataGrid-columnHeaderCheckbox:hover .MuiCheckbox-root': {
            opacity: 1,
          },
          '& .MuiDataGrid-cellCheckbox .MuiCheckbox-root.Mui-checked': {
            opacity: 1,
          },
          '& .MuiDataGrid-row, & .MuiDataGrid-row:hover, & .MuiDataGrid-row.Mui-hovered, & .MuiDataGrid-row.Mui-selected, & .MuiDataGrid-row.Mui-selected:hover, & .MuiDataGrid-row[aria-selected="true"], & .MuiDataGrid-row[aria-selected="true"]:hover': {
            cursor: 'pointer',
            backgroundColor: theme => `${theme.palette.background.default} !important`,
          },
          '& .MuiDataGrid-cell:focus, & .MuiDataGrid-cell:focus-within': {
            outline: 'none',
          },
        }}
      />
    </Box>
  );
};

export default ThreadList;
