import React, { useRef, useState } from 'react';
import { DragDropContext, Droppable, Draggable, DropResult } from '@hello-pangea/dnd';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  List,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  Box,
  Checkbox,
  IconButton,
  InputBase,
  Skeleton,
} from '@mui/material';
import { useDataCache } from './services/ctxLabelAndThreadCoordinator';
import { useResizableWidth } from './helpers/useResizableWidth';
import DragIndicatorIcon from '@mui/icons-material/DragIndicator';
import CheckIcon from '@mui/icons-material/Check';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';

const LABEL_LIST_OPACITY = 0.7;

const LabelsSidePanel: React.FC = () => {

  const cache = useDataCache();
  const navigate = useNavigate();
  const location = useLocation();
  const [checkingLabelId, setCheckingLabelId] = useState<string>();
  const [failedCheckId, setFailedCheckId] = useState<string>();
  const [deletingLabelId, setDeletingLabelId] = useState<string>();
  const checkVersion = useRef(0);
  const deletingLabelRef = useRef(false);
  const [editingLabelId, setEditingLabelId] = useState<string>();
  const [editName, setEditName] = useState('');
  const [savingLabel, setSavingLabel] = useState(false);
  const savingLabelRef = useRef(false);

  const { containerRef, width, handleProps } = useResizableWidth('labelsSidePanelWidth', 240, 100, 300);

  const getUnreadCount = (labelId: string) => cache.labels.byId(labelId)?.unreadThreadCount ?? 0;

  const handleLabelClick = (labelId: string) => {
    if (cache.movingSelectedThreads || cache.trashingSelectedThreads || deletingLabelRef.current) return;
    if (cache.checkedRowIds.type === 'include' && cache.checkedRowIds.ids.size > 0) {
      if (labelId !== cache.selectedLabelId) void cache.moveSelectedThreadsToLabel(labelId);
      return;
    }
    if (labelId !== cache.selectedLabelId) {
      cache.setSelectedLabelId(labelId);
    }

    if (location.pathname !== '/' || location.search) {
      navigate('/');
    }
  };

  const checkLabel = async (labelId: string) => {
    const version = ++checkVersion.current;
    setCheckingLabelId(labelId);
    setFailedCheckId(undefined);
    try {
      await cache.labels.refreshThreadCount(labelId);
    } catch {
      if (version === checkVersion.current) setFailedCheckId(labelId);
    } finally {
      if (version === checkVersion.current) setCheckingLabelId(undefined);
    }
  };

  const deleteLabel = async (labelId: string) => {
    if (deletingLabelRef.current) return;
    deletingLabelRef.current = true;
    setDeletingLabelId(labelId);
    try {
      const wasSelected = cache.selectedLabelId === labelId;
      if (await cache.labels.deleteLabel(labelId) && wasSelected && (location.pathname !== '/' || location.search)) navigate('/');
    } catch {
      // Gmail API errors are reported by the API layer.
    } finally {
      deletingLabelRef.current = false;
      setDeletingLabelId(undefined);
    }
  };

  const saveLabelName = async (labelId: string) => {
    if (savingLabelRef.current) return;
    savingLabelRef.current = true;
    setSavingLabel(true);
    try {
      if (await cache.labels.renameLabel(labelId, editName)) setEditingLabelId(undefined);
    } catch {
      // Gmail API errors are reported by the API layer; keep the editor open.
    } finally {
      savingLabelRef.current = false;
      setSavingLabel(false);
    }
  };


  return (
    <Box ref={containerRef}
      sx={{
        position: 'relative',
        display: 'flex', flexDirection: 'column',
        height: '100%', minHeight: 0,
        width: width, minWidth: width, flexShrink: 0, zIndex: 1,
        boxSizing: 'border-box', paddingRight: '3px'
      }}>


      <Box
        onPointerDown={handleProps.onPointerDown}
        sx={{
          position: 'absolute', top: 0, right: -4, bottom: 0, width: 12,
          cursor: 'col-resize', touchAction: 'none', zIndex: 20, display: 'flex', alignItems: 'center', justifyContent: 'center', pointerEvents: 'auto'
        }}
      >
        <Box sx={{ width: 2, height: 28, borderRadius: 1, bgcolor: 'text.secondary', opacity: 0.28 }} />
      </Box>

      <DragDropContext onDragEnd={(result: DropResult) => {
        const { source, destination } = result;
        if (!destination || source.index === destination.index) return;

        cache.labels.moveLabel(source.index, destination.index);
      }}>
        <Droppable droppableId="labels-droppable">
          {(provided) => (
            <List
              ref={provided.innerRef}
              {...provided.droppableProps}
              component="nav"
              dense
              aria-label="mail categories"
              sx={{
                WebkitOverflowScrolling: 'touch',
                flex: 1,
                minWidth: 0,
                py: 0,
                overflowY: 'auto',
                overflowX: 'hidden'
              }}
            >
              {cache.labelsLoading && !cache.labels.sortedFiltered.length && (
                Array.from({ length: 8 }).map((_, index) => (
                  <Box key={index} sx={{ display: 'flex', alignItems: 'center', gap: 1, px: 0, py: 0.6 }}>
                    <Skeleton variant="circular" width={16} height={16} />
                    <Skeleton variant="text" width={`${70 - index * 4}%`} height={16} sx={{ fontSize: 13.7 }} />
                  </Box>
                ))
              )}
              {cache.labels?.sortedFiltered.map((label, index) => (
                <Draggable key={label.id} draggableId={String(label.id)} index={index} isDragDisabled={!cache.settingsEditMode || !!editingLabelId}>
                  {(providedDraggable, snapshot) => (
                    <div
                      ref={providedDraggable.innerRef}
                      {...providedDraggable.draggableProps}
                    >
                      <ListItemButton
                        dense
                        selected={cache.selectedLabelId === label.id}
                        onClick={() => handleLabelClick(label.id)}
                        onMouseEnter={() => { if (cache.settingsEditMode && !label.isSystem) void checkLabel(label.id); }}
                        onFocus={event => { if (event.target === event.currentTarget && cache.settingsEditMode && !label.isSystem) void checkLabel(label.id); }}
                        sx={{
                          px: 0,
                          bgcolor: cache.labels.polledLabelIds.has(label.id) ? 'action.hover' : undefined,
                          '& .label-action': { opacity: 0, pointerEvents: 'none' },
                          '&:hover .label-action, &:focus-within .label-action': { opacity: 1, pointerEvents: 'auto' },
                        }}
                      >
                        <ListItemIcon sx={{ mt: "-3px", minWidth: 24, display: 'flex', justifyContent: 'center', opacity: LABEL_LIST_OPACITY }}>
                          <Box sx={{ display: 'flex', alignItems: 'center' }}>
                            {label.icon}
                          </Box>
                        </ListItemIcon>

                        {/* Drag handle - visible in edit mode */}
                        {cache.settingsEditMode && (
                          <Box
                            {...providedDraggable.dragHandleProps}
                            sx={{ zIndex: 1, display: 'flex', alignItems: 'center', mt: "-3px", py: 0, color: 'text.secondary', cursor: snapshot.isDragging ? 'grabbing' : 'grab' }}
                          >
                            <DragIndicatorIcon sx={{ fontSize: 13.7 }} />
                          </Box>
                        )}

                        {cache.settingsEditMode && label.isSystem && (
                          <Box sx={{ height: "15px", fontSize: 11, borderRadius: '50%', mt: "-4px", mr: "5px", px: "5px", py: 0, bgcolor: "blue" }}>s</Box>
                        )}

                        {cache.settingsEditMode && editingLabelId === label.id ? (
                          <InputBase
                            autoFocus
                            value={editName}
                            readOnly={savingLabel}
                            onChange={event => setEditName(event.target.value)}
                            onClick={event => event.stopPropagation()}
                            onMouseDown={event => event.stopPropagation()}
                            onBlur={() => { if (!savingLabelRef.current) setEditingLabelId(undefined); }}
                            onKeyDown={event => {
                              event.stopPropagation();
                              if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                                event.preventDefault();
                                void saveLabelName(label.id);
                              } else if (event.key === 'Escape' && !savingLabelRef.current) {
                                event.preventDefault();
                                setEditingLabelId(undefined);
                              }
                            }}
                            inputProps={{ 'aria-label': `Rename ${label.name}` }}
                            sx={{ flex: 1, minWidth: 0, fontSize: 13.7, bgcolor: 'background.paper', border: 1, borderColor: 'primary.main', px: 0.5 }}
                          />
                        ) : <ListItemText
                          primary={(() => {
                            const unreadCount = getUnreadCount(label.id);
                            return (
                              <>
                                <Box component="span" sx={{ opacity: LABEL_LIST_OPACITY }}>
                                  {label.displayName}{unreadCount ? ' (' : ''}
                                </Box>
                                {unreadCount ? (
                                  <>
                                    <Box component="span">{unreadCount}</Box>
                                    <Box component="span" sx={{ opacity: LABEL_LIST_OPACITY }}>)</Box>
                                  </>
                                ) : null}
                              </>
                            );
                          })()}
                          slotProps={{
                            primary: {
                              noWrap: true,
                              fontWeight: 400,
                              fontSize: 13.7,
                              lineHeight: 1.1,
                              my: -0.4 // 'my' sets the vertical gap between labels
                            }
                          }}
                        />}

                        {cache.settingsEditMode && (
                          <Box component="span" className="label-action" title={label.isSystem ? 'System labels cannot be renamed' : 'Rename label'} onClick={event => event.stopPropagation()} onMouseDown={event => event.stopPropagation()} sx={{ display: 'inline-flex', alignItems: 'center' }}>
                            <IconButton
                              aria-label={`Rename ${label.displayName}`}
                              disabled={label.isSystem || savingLabel || !!deletingLabelId || cache.movingSelectedThreads || cache.trashingSelectedThreads}
                              size="small"
                              onClick={event => {
                                event.stopPropagation();
                                setEditName(label.name);
                                setEditingLabelId(label.id);
                              }}
                              sx={{ p: 0.2 }}
                            >
                              <EditOutlinedIcon sx={{ fontSize: 16 }} />
                            </IconButton>
                          </Box>
                        )}

                        {cache.settingsEditMode && (
                          <Box
                            component="span"
                            className="label-action"
                            title={label.isSystem ? 'System labels cannot be deleted' : checkingLabelId === label.id ? 'Checking label...' : failedCheckId === label.id || label.threadCount === undefined ? 'Unable to verify that the label is empty' : label.threadCount > 0 ? 'Label must be empty to delete' : 'Delete label'}
                            onClick={event => event.stopPropagation()}
                            onMouseDown={event => event.stopPropagation()}
                            sx={{ display: 'inline-flex', alignItems: 'center' }}
                          >
                            <IconButton
                              aria-label={`Delete ${label.displayName}`}
                              disabled={label.isSystem || checkingLabelId === label.id || failedCheckId === label.id || label.threadCount !== 0 || !!deletingLabelId || cache.movingSelectedThreads || cache.trashingSelectedThreads || savingLabel}
                              size="small"
                              onClick={event => {
                                event.stopPropagation();
                                void deleteLabel(label.id);
                              }}
                              sx={{ p: 0.2 }}
                            >
                              <DeleteOutlineIcon sx={{ fontSize: 16 }} />
                            </IconButton>
                          </Box>
                        )}

                        {cache.settingsEditMode && (
                          label.id === 'INBOX' ? (
                            <Box
                              sx={{
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                mr: 0.25,
                                color: 'primary.main'
                              }}
                              aria-label={`${label.displayName} is always visible`}
                            >
                              <CheckIcon sx={{ height: '15px' }} />
                            </Box>
                          ) : (
                            <Checkbox
                              sx={{
                                // alignSelf: 'center',
                                p: 0, // remove Checkbox padding
                                mr: 0.5,
                                '& .MuiSvgIcon-root': {
                                  height: '15px', // 15px is approximately equal to label font size 13.7px + lineHeight 1.1 set above
                                  // transform: 'scale(1.2)', // use >1 to enlarge the glyph inside the svg if it has internal whitespace
                                }
                              }}
                              size="small"
                              checked={label.isVisible}
                              onClick={(e) => e.stopPropagation()}
                              onMouseDown={(e) => e.stopPropagation()}
                              onChange={(e) => cache.labels.patchLabelItem(label, { isVisible: e.target.checked })}
                              inputProps={{ 'aria-label': `Toggle visibility for ${label.displayName}` }}
                            />
                          )
                        )}

                      </ListItemButton>
                    </div>
                  )}
                </Draggable>
              ))}
              {provided.placeholder}
            </List>
          )}
        </Droppable>
      </DragDropContext>
    </Box>
  );
};

export default LabelsSidePanel;
