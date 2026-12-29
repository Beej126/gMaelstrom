import React, { useRef } from 'react';
import { GridRowSelectionModel } from '@mui/x-data-grid';
import { Attachment, InlineAttachment } from '../helpers/emailParser';
import { GMessage, GThreadHeader } from './gMailApi';
import { createContextBundle } from '../helpers/contextFactory';
import { useSettings } from './ctxSettings';
import { ExtendedLabel, useLabelCache } from './ctxLabelCache';
import { useThreadListCache } from './threads/ctxThreadCache';
import { useThreadActions } from './threads/threadActions';

export type { ExtendedLabel } from './ctxLabelCache';

export type IDataCache = {
  loading: boolean;
  labelsLoading: boolean;
  refreshCurrentView: () => Promise<void>;

  messageAttachments: Map<string, Attachment[]>;
  inlineAttachments: Map<string, Record<string, InlineAttachment>>;

  checkedRowIds: GridRowSelectionModel;
  setCheckedRowIds: (selection: GridRowSelectionModel) => void;
  markCheckedRowIdsAsRead: (asRead: boolean) => Promise<void>;
  selectedThreadsMarkAsRead: boolean | undefined;
  movingSelectedThreads: boolean;
  moveSelectedThreadsToLabel: (labelId: string) => Promise<void>;
  trashThreadById: (threadId: string) => Promise<void>;
  trashingSelectedThreads: boolean;
  trashSelectedThreads: () => Promise<void>;
  labels: {
    sortedFiltered: ExtendedLabel[];
    polledLabelIds: ReadonlySet<string>;
    byId: (key: string | undefined) => ExtendedLabel | undefined;
    patchLabelItem: (label: ExtendedLabel, value: Partial<ExtendedLabel>) => void;
    moveLabel: (source: number, destination: number) => void;
    refreshThreadCount: (labelId: string) => Promise<void>;
    deleteLabel: (labelId: string) => Promise<boolean>;
    renameLabel: (labelId: string, name: string) => Promise<boolean>;
  };
  settingsEditMode: boolean;
  setSettingsEditMode: React.Dispatch<React.SetStateAction<boolean>>;
  selectedLabelId: string | undefined;
  setSelectedLabelId: (labelId: string) => void;
  currentPage: number;
  setCurrentPage: React.Dispatch<React.SetStateAction<number>>;
  pageSize: number;
  setPageSize: (pageSize: number) => void;

  getCachedThreadMessages: (threadId: string) => Promise<GMessage[]>;
  totalThreads: number;
  hasNextPage: boolean;
  currentPageThreads: GThreadHeader[];
  updatePageThread: (threadId: string, patch: Partial<GThreadHeader>) => void;
  setCachedThreadReadState: (threadId: string, asRead: boolean) => void;
};

const { Provider: DataCacheProvider, useCtx: useDataCache } = createContextBundle<IDataCache>();
export { useDataCache };

export const DataCacheProviderComponent: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { pollingIntervalSeconds } = useSettings();
  const coordination = useRef({
    isBusy: (): boolean => false,
    selectedLabelId: (): string => 'INBOX',
    selectLabel: (_id: string) => {},
    forgetLabel: (_id: string) => {},
  });
  const labels = useLabelCache(pollingIntervalSeconds, coordination);
  const threads = useThreadListCache(pollingIntervalSeconds);
  const actions = useThreadActions(threads, labels);
  coordination.current = {
    isBusy: () => threads.movingSelectedThreadsRef.current || threads.trashingSelectedThreadsRef.current,
    selectedLabelId: () => threads.selectedLabelId,
    selectLabel: threads.setSelectedLabelId,
    forgetLabel: id => { threads.labelThreadCaches.current.delete(id); },
  };
  const value: IDataCache = {
    loading: threads.loading, refreshCurrentView: threads.refreshCurrentView,
    messageAttachments: threads.messageAttachments, inlineAttachments: threads.inlineAttachments,
    checkedRowIds: threads.checkedRowIds, setCheckedRowIds: threads.setCheckedRowIds,
    selectedThreadsMarkAsRead: threads.selectedThreadsMarkAsRead, movingSelectedThreads: threads.movingSelectedThreads,
    trashingSelectedThreads: threads.trashingSelectedThreads, selectedLabelId: threads.selectedLabelId,
    setSelectedLabelId: threads.setSelectedLabelId, currentPage: threads.currentPage, setCurrentPage: threads.setCurrentPage,
    pageSize: threads.pageSize, setPageSize: threads.setPageSize, getCachedThreadMessages: threads.getCachedThreadMessages,
    totalThreads: threads.totalThreads, hasNextPage: threads.hasNextPage, currentPageThreads: threads.currentPageThreads,
    updatePageThread: threads.updatePageThread, ...actions,
    labelsLoading: labels.labelsLoading,
    settingsEditMode: labels.settingsEditMode,
    setSettingsEditMode: labels.setSettingsEditMode,
    labels: {
      sortedFiltered: labels.labelCollection.sortedFiltered, polledLabelIds: labels.polledLabelIds,
      byId: labels.labelCollection.byId, patchLabelItem: labels.patchLabelItem, moveLabel: labels.moveLabel,
      refreshThreadCount: labels.refreshLabelThreadCount, deleteLabel: labels.deleteLabel, renameLabel: labels.renameLabel,
    },
  };
  return <DataCacheProvider value={value}>{children}</DataCacheProvider>;
};
