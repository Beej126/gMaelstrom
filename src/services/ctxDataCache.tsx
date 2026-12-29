import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import gMailApi, { GLabel, GMessage, GThread, GThreadHeader, GThreadWithMessages } from './gMailApi';
import { gmailApiThreadBatchFetch, gmailApiLabelBatchFetch, gmailApiTrashThreads, gmailApiMoveThreads } from './gMailApiBatchFetch';
import { SettingName, useSettings } from './ctxSettings';
import { getFromLocalStorage, saveToLocalStorage } from '../helpers/browserStorage';
import InboxIcon from '@mui/icons-material/Inbox';
import SendIcon from '@mui/icons-material/Send';
import DeleteIcon from '@mui/icons-material/Delete';
import ReportIcon from '@mui/icons-material/Report';
import DescriptionIcon from '@mui/icons-material/Description';
import StarOutlineIcon from '@mui/icons-material/StarOutline';
import { SvgIcon } from '@mui/material';
import { GridRowSelectionModel } from '@mui/x-data-grid';
import { Attachment, extractAttachments, extractInlineAttachments, getMessageDateValue, hasAttachments, InlineAttachment } from '../helpers/emailParser';
import { createContextBundle } from '../helpers/contextFactory';
import { useXCollectionState } from '../helpers/XCollection';
import { arrayToRecord } from '../helpers/typeHelpers';
import { reconcileThreadList, SuppressedThreadState } from '../helpers/threadListRefresh';
import { getSelectedThreadReadAction } from '../helpers/selectedThreadReadAction';
import { getThreadResultCount, updateThreadPageCache, updateThreadPageTokens } from '../helpers/threadPagination';
import { toast } from 'react-toastify';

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

const createEmptySelection = (): GridRowSelectionModel => ({ type: 'include', ids: new Set() });
const stalePagedRequest = Symbol('stalePagedRequest');

type PagedRequestScope = {
  isCurrent: () => boolean;
  ensureCurrent: () => void;
  commit: (action: () => void) => boolean;
};

type LabelThreadCache = {
  pageSize: number;
  threads: GThread[];
  pageTokens: Array<string | null>;
  total: number;
};

const applyReadState = (message: GMessage, asRead: boolean): GMessage => ({
  ...message,
  labelIds: asRead
    ? (message.labelIds ?? []).filter(labelId => labelId !== 'UNREAD')
    : Array.from(new Set([...(message.labelIds ?? []), 'UNREAD'])),
});

const buildThreadHeader = (thread: GThreadWithMessages): GThreadHeader | null => {
  const messages = (thread.messages ?? []).filter(
    (message): message is GMessage =>
      !!message &&
      typeof message.id === 'string' &&
      typeof message.threadId === 'string' &&
      typeof message.snippet === 'string' &&
      Array.isArray(message.labelIds)
  );

  if (!messages.length) return null;

  const orderedMessages = [...messages].sort((left, right) => getMessageDateValue(left) - getMessageDateValue(right));
  const latestMessage = orderedMessages[orderedMessages.length - 1] ?? messages[messages.length - 1];
  return {
    id: thread.id,
    snippet: thread.snippet,
    latestMessage,
    labelIds: Array.from(new Set(messages.flatMap(message => message.labelIds ?? []))),
    messageCount: messages.length,
    hasUnread: messages.some(message => (message.labelIds ?? []).includes('UNREAD')),
    hasAttachments: messages.some(message => hasAttachments(message)),
    attachmentCount: messages.reduce((count, message) => count + (message.payload ? extractAttachments(message.payload).length : 0), 0),
  };
};

const getSelectionIds = (selection: GridRowSelectionModel): string[] =>
  selection.type === 'include' ? Array.from(selection.ids) as string[] : [];

const removeIdFromSelection = (selection: GridRowSelectionModel, id: string): GridRowSelectionModel => {
  if (selection.type !== 'include' || !selection.ids.has(id)) return selection;

  const nextIds = new Set(selection.ids);
  nextIds.delete(id);
  return { ...selection, ids: nextIds };
};

export const DataCacheProviderComponent: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { pollingIntervalSeconds } = useSettings();
  const [loading, setLoading] = useState<boolean>(false);
  const [labelsLoading, setLabelsLoading] = useState<boolean>(true);
  const [settingsEditMode, setSettingsEditMode] = useState(false);

  const [messageAttachments, setEmailAttachments] = useState<Map<string, Attachment[]>>(new Map());
  const [inlineAttachments, setInlineAttachments] = useState<Map<string, Record<string, InlineAttachment>>>(new Map());

  const [currentPage, setCurrentPage] = useState<number>(0);
  const [pageSize, setPageSizeState] = useState<number>(-1);

  const [threadRefsCache, setThreadRefsCache] = useState<GThread[]>([]);
  const threadDetailsCache = useRef<Record<string, GMessage[]>>({});
  const threadHeaderDetailsCache = useRef<Record<string, GThreadHeader>>({});
  const inflightThreadHeaderIds = useRef<Set<string>>(new Set());
  const [threadPageTokens, setThreadPageTokens] = useState<Array<string | null>>([null]);
  const [totalThreads, setTotalThreads] = useState<number>(0);
  const [threadHeaderCacheVersion, setThreadHeaderCacheVersion] = useState(0);
  const threadRefsCacheRef = useRef<GThread[]>([]);
  const threadPageTokensRef = useRef<Array<string | null>>([null]);
  const totalThreadsRef = useRef<number>(0);
  const labelThreadCaches = useRef(new Map<string, LabelThreadCache>());
  const refreshSelectedLabel = useRef(false);
  const hasLoadedThreads = useRef(false);
  const pendingSingleTrash = useRef(new Set<string>());
  const suppressedThreads = useRef(new Map<string, Map<string, SuppressedThreadState>>());
  const viewVersion = useRef(0);
  const refreshAfterTrash = useRef(false);
  const [trashRefreshVersion, setTrashRefreshVersion] = useState(0);

  const inflightFetchKeys = useRef<Set<string>>(new Set());
  const pagedViewVersion = useRef(0);

  const createPagedRequestScope = useCallback((): PagedRequestScope => {
    const requestVersion = pagedViewVersion.current;
    const isCurrent = () => pagedViewVersion.current === requestVersion;

    return {
      isCurrent,
      ensureCurrent: () => {
        if (!isCurrent()) throw stalePagedRequest;
      },
      commit: (action: () => void) => {
        if (!isCurrent()) return false;
        action();
        return true;
      },
    };
  }, []);

  // Kind of a stretch to bring MUI row-selection state in here, but this remains the shared list selection source.
  const [checkedRowIds, setCheckedRowIds] = useState<GridRowSelectionModel>(createEmptySelection);
  const [movingSelectedThreads, setMovingSelectedThreads] = useState(false);
  const movingSelectedThreadsRef = useRef(false);
  const [trashingSelectedThreads, setTrashingSelectedThreads] = useState(false);
  const trashingSelectedThreadsRef = useRef(false);
  const currentPageRef = useRef(currentPage);
  currentPageRef.current = currentPage;

  const labelCollection = useXCollectionState<string, ExtendedLabel, string>(
    'id',
    // Ranks are computed from the default order and saved moves when labels load.
    label => String(label.sortNum).padStart(10, '0') + '~' + label.id,
    label => label.isVisible,
    !settingsEditMode
  );
  const labelCollectionRef = useRef(labelCollection);
  labelCollectionRef.current = labelCollection;
  const labelCountVersions = useRef<Record<string, number>>({});
  const deletedLabelIds = useRef(new Set<string>());
  const polledLabelIds = pollingIntervalSeconds > 0
    ? getPolledLabelIds(labelCollection.allValues, getFromLocalStorage<Record<string, number>>(SettingName.LABEL_ORDER) ?? {})
    : new Set<string>();
  const polledLabelIdsRef = useRef(polledLabelIds);
  polledLabelIdsRef.current = polledLabelIds;

  // Default straight to INBOX (never hidden) so the thread list can load without waiting on the labels fetch.
  const [selectedLabelId, setSelectedLabelIdState] = useState<string>('INBOX');
  const selectedLabelIdRef = useRef(selectedLabelId);
  selectedLabelIdRef.current = selectedLabelId;

  useEffect(() => {
    threadRefsCacheRef.current = threadRefsCache;
  }, [threadRefsCache]);

  useEffect(() => {
    threadPageTokensRef.current = threadPageTokens;
  }, [threadPageTokens]);

  useEffect(() => {
    totalThreadsRef.current = totalThreads;
  }, [totalThreads]);

  // On mount, fetch Gmail labels and merge with persisted visibility/order preferences.
  useEffect(() => {
    let cancelled = false;

    const loadLabels = async () => {
      setLabelsLoading(true);
      try {
        const gmailLabels = await gMailApi.getApiLabels();
        if (cancelled) return;

        const detailedLabels = await gmailApiLabelBatchFetch(gmailLabels.map(label => label.id));
        if (cancelled) return;

        labelCollection.setEntries(buildExtendedLabels(
          detailedLabels,
          getFromLocalStorage<Record<string, boolean>>(SettingName.SYSTEM_LABEL_VISIBILITY) ?? {},
          getFromLocalStorage<Record<string, number>>(SettingName.LABEL_ORDER) ?? {}
        ));
      } finally {
        if (!cancelled) setLabelsLoading(false);
      }
    };

    void loadLabels();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const resetPagedViewState = useCallback(() => {
    viewVersion.current += 1;
    pagedViewVersion.current += 1;
    inflightFetchKeys.current.clear();
    threadRefsCacheRef.current = [];
    threadPageTokensRef.current = [null];
    totalThreadsRef.current = 0;
    hasLoadedThreads.current = false;
    setThreadRefsCache([]);
    setThreadPageTokens([null]);
    setTotalThreads(0);
    setLoading(false);
    setCurrentPage(0);
    setCheckedRowIds(createEmptySelection());
    threadDetailsCache.current = {};
    inflightThreadHeaderIds.current.clear();
    setEmailAttachments(new Map());
    setInlineAttachments(new Map());
    setThreadHeaderCacheVersion(version => version + 1);
  }, []);

  const setSelectedLabelId = useCallback((labelId: string) => {
    if (labelId === selectedLabelId) return;
    if (pageSize !== -1 && selectedLabelId && hasLoadedThreads.current) {
      labelThreadCaches.current.set(selectedLabelId, {
        pageSize,
        threads: [...threadRefsCacheRef.current],
        pageTokens: [...threadPageTokensRef.current],
        total: totalThreadsRef.current,
      });
    }
    const cached = labelThreadCaches.current.get(labelId);
    resetPagedViewState();
    if (cached && cached.pageSize === pageSize) {
      threadRefsCacheRef.current = cached.threads;
      threadPageTokensRef.current = cached.pageTokens;
      totalThreadsRef.current = cached.total;
      hasLoadedThreads.current = true;
      setThreadRefsCache(cached.threads);
      setThreadPageTokens(cached.pageTokens);
      setTotalThreads(cached.total);
      refreshSelectedLabel.current = true;
    } else {
      refreshSelectedLabel.current = false;
    }
    setSelectedLabelIdState(labelId);
  }, [pageSize, resetPagedViewState, selectedLabelId]);

  const setPageSize = useCallback((nextPageSize: number) => {
    if (pageSize === nextPageSize) return;

    // Gmail page tokens are tied to the list query shape, so changing page size invalidates the token chain.
    labelThreadCaches.current.clear();
    refreshSelectedLabel.current = false;
    resetPagedViewState();
    setPageSizeState(nextPageSize);
  }, [pageSize, resetPagedViewState]);

  const patchLabelItem = useCallback((existing: ExtendedLabel, patch: Partial<ExtendedLabel>) => {
    labelCollection.patchItem(existing, patch);

    if (patch.isVisible !== undefined) {
      // Save user label visibility changes to the Google backend so the official Gmail UI reflects them as well.
      // Unfortunately Google doesn't provide a public API to change visibility of system labels.
      // Nugget: some system labels do survive the set-visibility API call, but this code intentionally treats them consistently.
      if (!existing.isSystem) gMailApi.setApiLabelVisibility(existing.id, patch.isVisible ? 'labelShow' : 'labelHide');

      // Save hidden system labels to local storage since those can't be persisted to the Google backend.
      else saveToLocalStorage<Record<string, boolean>>(SettingName.SYSTEM_LABEL_VISIBILITY,
        arrayToRecord(labelCollection.sortedFiltered.filter(label => label.isSystem && !label.isVisible), 'id', 'isVisible')!);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const moveLabel = (source: number, destination: number) => {
    const labels = [...labelCollection.sortedFiltered];
    if (source < 0 || source >= labels.length || destination < 0 || destination >= labels.length) return;
    const [moved] = labels.splice(source, 1);
    labels.splice(destination, 0, moved);

    const stored = getFromLocalStorage<Record<string, number>>(SettingName.LABEL_ORDER) ?? {};
    stored[moved.id] = destination;
    const order: Record<string, number> = {};
    labels.forEach((label, index) => {
      if (Object.prototype.hasOwnProperty.call(stored, label.id)) order[label.id] = index;
    });
    saveToLocalStorage(SettingName.LABEL_ORDER, order);
    labelCollection.setEntries(labels.map((label, index) => [label.id, { ...label, sortNum: index }]));
  };

  const refreshLabelThreadCount = async (labelId: string) => {
    const result = await gMailApi.getApiLabel(labelId);
    const current = labelCollectionRef.current.byId(labelId);
    if (current && !deletedLabelIds.current.has(labelId)) labelCollectionRef.current.patchItem(current, { threadCount: result.threadsTotal ?? undefined });
  };

  const deleteLabel = async (labelId: string): Promise<boolean> => {
    const label = labelCollectionRef.current.byId(labelId);
    if (!label || label.isSystem || movingSelectedThreadsRef.current || trashingSelectedThreadsRef.current) return false;
    const latest = await gMailApi.getApiLabel(labelId);
    if (latest.threadsTotal !== 0) {
      const current = labelCollectionRef.current.byId(labelId);
      if (current) labelCollectionRef.current.patchItem(current, { threadCount: latest.threadsTotal ?? undefined });
      toast.info(latest.threadsTotal == null ? 'Unable to verify that the label is empty.' : 'Label must be empty to delete');
      return false;
    }
    await gMailApi.deleteApiLabel(labelId);
    deletedLabelIds.current.add(labelId);
    const ordered = [...labelCollectionRef.current.allValues].sort((a, b) => a.sortNum - b.sortNum);
    const deletedIndex = ordered.findIndex(item => item.id === labelId);
    const nextLabelId = ordered[deletedIndex + 1]?.id ?? ordered[deletedIndex - 1]?.id ?? 'INBOX';
    const remaining = ordered.filter(item => item.id !== labelId);
    const saved = getFromLocalStorage<Record<string, number>>(SettingName.LABEL_ORDER) ?? {};
    const order: Record<string, number> = {};
    remaining.forEach((item, index) => {
      if (Object.prototype.hasOwnProperty.call(saved, item.id)) order[item.id] = index;
    });
    saveToLocalStorage(SettingName.LABEL_ORDER, order);
    labelCollectionRef.current.setEntries(remaining.map((item, index) => [item.id, { ...item, sortNum: index }]));
    if (selectedLabelIdRef.current === labelId) {
      setSelectedLabelId(nextLabelId);
    }
    labelThreadCaches.current.delete(labelId);
    return true;
  };

  const renameLabel = async (labelId: string, name: string): Promise<boolean> => {
    const label = labelCollectionRef.current.byId(labelId);
    if (!label || label.isSystem || deletedLabelIds.current.has(labelId)) return false;
    if (!name.trim()) {
      toast.info('Label name cannot be empty.');
      return false;
    }
    if (name === label.name) return true;
    const reserved = labelCollectionRef.current.allValues.some(item => item.isSystem && item.name.toLowerCase() === name.toLowerCase());
    if (reserved) {
      toast.info('That name is reserved for a Gmail system label.');
      return false;
    }
    const updated = await gMailApi.renameApiLabel(labelId, name);
    const current = labelCollectionRef.current.byId(labelId);
    if (!current || deletedLabelIds.current.has(labelId)) return true;
    const labels = labelCollectionRef.current.allValues.map(item => item.id === labelId
      ? { ...item, name: updated.name, displayName: buildLabelDisplayName(updated.name) }
      : item);
    const order = getFromLocalStorage<Record<string, number>>(SettingName.LABEL_ORDER) ?? {};
    labelCollectionRef.current.setEntries(orderExtendedLabels(labels, order));
    return true;
  };

  const adjustLabelUnreadCounts = useCallback((labelIds: string[], delta: number) => {
    if (!delta) return;

    for (const labelId of labelIds) {
      const existingLabel = labelCollection.byId(labelId);
      if (!existingLabel) continue;

      labelCountVersions.current[labelId] = (labelCountVersions.current[labelId] ?? 0) + 1;
      labelCollection.patchItem(existingLabel, {
        unreadThreadCount: Math.max(0, (existingLabel.unreadThreadCount ?? 0) + delta),
      });
    }
  }, [labelCollection]);

  const processEmailAttachments = useCallback((emails: GMessage[]) => {
    const attachmentsMap = new Map<string, Attachment[]>();
    const inlineAttachmentsMap = new Map<string, Record<string, InlineAttachment>>();

    emails.forEach(email => {
      if (hasAttachments(email) && email.payload && email.id) {
        const attachments = extractAttachments(email.payload);
        if (attachments.length > 0) attachmentsMap.set(email.id, attachments);
      }

      if (email.payload && email.id) {
        const inline = extractInlineAttachments(email.id, email.payload);
        if (Object.keys(inline).length > 0) inlineAttachmentsMap.set(email.id, inline);
      }
    });

    setEmailAttachments(attachmentsMap);
    setInlineAttachments(inlineAttachmentsMap);
  }, []);

  const syncThreadHeaderAttachmentState = useCallback((threadId: string, threadMessages: GMessage[]) => {
    const existingThreadHeader = threadHeaderDetailsCache.current[threadId];
    if (!existingThreadHeader) return;

    const nextHasAttachments = threadMessages.some(message => hasAttachments(message));
    const nextAttachmentCount = threadMessages.reduce((count, message) => count + (message.payload ? extractAttachments(message.payload).length : 0), 0);
    if (existingThreadHeader.hasAttachments === nextHasAttachments && existingThreadHeader.attachmentCount === nextAttachmentCount) return;

    threadHeaderDetailsCache.current[threadId] = {
      ...existingThreadHeader,
      hasAttachments: nextHasAttachments,
      attachmentCount: nextAttachmentCount,
    };
    setThreadHeaderCacheVersion(version => version + 1);
  }, []);

  const getCachedThreadMessages = useCallback(async (threadId: string) => {
    let threadMessages = threadDetailsCache.current[threadId];
    if (!threadMessages) {
      threadMessages = await gMailApi.getApiThreadMessages(threadId);
      threadDetailsCache.current[threadId] = threadMessages;
      processEmailAttachments(threadMessages);
    }
    syncThreadHeaderAttachmentState(threadId, threadMessages);
    return threadMessages;
  }, [processEmailAttachments, syncThreadHeaderAttachmentState]);

  const enrichThreadHeaders = useCallback(async (threadRefs: GThread[], refresh = false) => {
    if (movingSelectedThreadsRef.current || trashingSelectedThreadsRef.current || pendingSingleTrash.current.size) return;
    const requestScope = createPagedRequestScope();
    const missingIds = threadRefs
      .map(thread => thread.id)
      .filter(threadId => (refresh || !threadHeaderDetailsCache.current[threadId]) && !inflightThreadHeaderIds.current.has(threadId));

    if (!missingIds.length) return;

    const previousHeaders = new Map(missingIds.map(id => [id, threadHeaderDetailsCache.current[id]]));
    missingIds.forEach(threadId => inflightThreadHeaderIds.current.add(threadId));
    try {
      const headers = (await gmailApiThreadBatchFetch(missingIds))
        .map(buildThreadHeader)
        .filter((thread): thread is GThreadHeader => thread !== null);
      requestScope.commit(() => {
        let updated = false;
        headers.forEach(header => {
          if (threadHeaderDetailsCache.current[header.id] === previousHeaders.get(header.id)) {
            threadHeaderDetailsCache.current[header.id] = header;
            updated = true;
          }
        });
        if (updated) setThreadHeaderCacheVersion(version => version + 1);
      });
    } finally {
      if (requestScope.isCurrent()) missingIds.forEach(threadId => inflightThreadHeaderIds.current.delete(threadId));
    }
  }, [createPagedRequestScope]);

  const fetchThreads = useCallback(async (page: number, nextPageSize: number, force = false, quiet = false): Promise<void> => {
    if (nextPageSize === -1 || !selectedLabelId || movingSelectedThreadsRef.current || trashingSelectedThreadsRef.current || pendingSingleTrash.current.size) return;

    const requestScope = createPagedRequestScope();
    const requestKey = `threads:${selectedLabelId}:${page}:${nextPageSize}:${force ? 'force' : 'cache'}`;
    if (inflightFetchKeys.current.has(requestKey)) return;

    const start = page * nextPageSize;
    const end = start + nextPageSize;
    const cacheSlice = threadRefsCacheRef.current.slice(start, end);
    const cachedSuppression = suppressedThreads.current.get(selectedLabelId);
    const cacheHit = !force && cacheSlice.length === nextPageSize && Array.from(cacheSlice).every(thread => !!thread && !cachedSuppression?.has(thread.id));

    if (cacheHit) {
      if (!quiet) setLoading(false);
      return;
    }

    if (!quiet) setLoading(true);
    inflightFetchKeys.current.add(requestKey);
    try {
      const ensureCurrentPage = () => {
        requestScope.ensureCurrent();
        if (currentPageRef.current !== page) throw stalePagedRequest;
      };
      const saveTokens = (tokens: Array<string | null>) => {
        const current = threadPageTokensRef.current;
        if (tokens.length === current.length && tokens.every((token, index) => token === current[index])) return;
        threadPageTokensRef.current = tokens;
        setThreadPageTokens(tokens);
      };
      let tokens = [...threadPageTokensRef.current];
      while (tokens.length <= page) {
        if (tokens.length > 1 && tokens[tokens.length - 1] === null) break;
        const prevResult = await gMailApi.getApiThreadsByLabelId(selectedLabelId, nextPageSize, tokens[tokens.length - 1], force);
        ensureCurrentPage();
        tokens = [...tokens, prevResult.nextPageToken || null];
      }

      ensureCurrentPage();
      requestScope.commit(() => saveTokens(tokens));

      if (page > 0 && !tokens[page]) {
        setCurrentPage(Math.max(0, tokens.length - 2));
        return;
      }

      let threadPageChanged = true;
      const result = await gMailApi.getApiThreadsByLabelId(selectedLabelId, nextPageSize, tokens[page] ?? null, force);
      ensureCurrentPage();
      requestScope.commit(() => {
        const serverThreads = result.threads ?? [];
        const suppressed = suppressedThreads.current.get(selectedLabelId);
        const nextThreads = reconcileThreadList(serverThreads, suppressed);
        if (suppressed) {
          if (!suppressed.size) suppressedThreads.current.delete(selectedLabelId);
        }
        hasLoadedThreads.current = true;
        const currentThreads = threadRefsCacheRef.current.slice(start, end);
        threadPageChanged = currentThreads.length !== nextThreads.length || nextThreads.some((thread, index) => {
          const currentThread = currentThreads[index];
          return currentThread?.id !== thread.id || currentThread?.snippet !== thread.snippet;
        });
        const nextTokens = updateThreadPageTokens(tokens, page, result.nextPageToken, threadPageChanged);
        saveTokens(nextTokens);
        const estimate = typeof result.resultSizeEstimate === 'number' ? Math.max(0, result.resultSizeEstimate - (serverThreads.length - nextThreads.length)) : undefined;
        const nextTotalThreads = getThreadResultCount(page, nextPageSize, nextThreads.length, estimate, totalThreadsRef.current, !!result.nextPageToken);
        totalThreadsRef.current = nextTotalThreads;
        setTotalThreads(nextTotalThreads);
        if (quiet && !threadPageChanged) return;
        const nextCache = updateThreadPageCache(threadRefsCacheRef.current, page, nextPageSize, nextThreads);
        threadRefsCacheRef.current = nextCache;
        setThreadRefsCache(nextCache);
      });

      ensureCurrentPage();
      await enrichThreadHeaders((result.threads ?? []).filter(thread => !suppressedThreads.current.get(selectedLabelId)?.has(thread.id)), force);
    } catch (error) {
      if (error === stalePagedRequest || currentPageRef.current !== page) return;
      if (quiet) return;
      requestScope.commit(() => {
        threadRefsCacheRef.current = [];
        totalThreadsRef.current = 0;
        setThreadRefsCache([]);
        setTotalThreads(0);
      });
    } finally {
      if (requestScope.isCurrent()) inflightFetchKeys.current.delete(requestKey);
      if (currentPageRef.current === page) requestScope.commit(() => setLoading(false));
    }
  }, [createPagedRequestScope, enrichThreadHeaders, selectedLabelId]);

  useEffect(() => {
    const refresh = refreshSelectedLabel.current || refreshAfterTrash.current;
    refreshSelectedLabel.current = false;
    refreshAfterTrash.current = false;
    fetchThreads(currentPage, pageSize, refresh, refresh);
  }, [currentPage, fetchThreads, pageSize, selectedLabelId, trashRefreshVersion]);

  const currentPageThreadRefs = useMemo(() => {
    if (pageSize === -1) return [];
    const start = currentPage * pageSize;
    return threadRefsCache.slice(start, start + pageSize).filter((thread): thread is GThread => !!thread);
  }, [currentPage, pageSize, threadRefsCache]);

  useEffect(() => {
    if (!currentPageThreadRefs.length) return;
    enrichThreadHeaders(currentPageThreadRefs);
  }, [currentPageThreadRefs, enrichThreadHeaders]);

  const currentPageThreads = useMemo(() => {
    void threadHeaderCacheVersion;
    return currentPageThreadRefs
      .map(thread => threadHeaderDetailsCache.current[thread.id])
      .filter((thread): thread is GThreadHeader => thread !== undefined);
  }, [currentPageThreadRefs, threadHeaderCacheVersion]);

  const selectedThreadIds = getSelectionIds(checkedRowIds);
  const selectedThreadsMarkAsRead = getSelectedThreadReadAction(
    selectedThreadIds.map(id => threadHeaderDetailsCache.current[id]?.hasUnread)
  );

  useEffect(() => {
    const missing = getSelectionIds(checkedRowIds)
      .filter(id => !threadHeaderDetailsCache.current[id])
      .map(id => ({ id, snippet: '' }));
    if (missing.length) void enrichThreadHeaders(missing).catch(error => console.warn('[gMaelstrom] Failed to load selected thread states:', error));
  }, [checkedRowIds, enrichThreadHeaders, threadHeaderCacheVersion]);

  const updatePageThread = useCallback((threadId: string, patch: Partial<GThreadHeader>) => {
    const existingThread = threadHeaderDetailsCache.current[threadId];
    if (!existingThread) return;
    threadHeaderDetailsCache.current[threadId] = { ...existingThread, ...patch };
    setThreadHeaderCacheVersion(version => version + 1);
  }, []);

  const setCachedThreadReadState = useCallback((threadId: string, asRead: boolean) => {
    const existingThread = threadHeaderDetailsCache.current[threadId];
    if (!existingThread) return;

    const nextHasUnread = !asRead;
    if (existingThread.hasUnread !== nextHasUnread) {
      adjustLabelUnreadCounts(existingThread.labelIds ?? [], nextHasUnread ? 1 : -1);
    }

    threadHeaderDetailsCache.current[threadId] = {
      ...existingThread,
      hasUnread: nextHasUnread,
      latestMessage: applyReadState(existingThread.latestMessage, asRead),
    };
    setThreadHeaderCacheVersion(version => version + 1);
  }, [adjustLabelUnreadCounts]);

  const trashThreadById = useCallback(async (threadId: string) => {
    if (!threadId || !selectedLabelId || selectedLabelId === 'TRASH' || pendingSingleTrash.current.has(threadId) || movingSelectedThreadsRef.current || trashingSelectedThreadsRef.current) return;
    const sourceLabelId = selectedLabelId;

    const existingThreadIndex = threadRefsCacheRef.current.findIndex(thread => thread?.id === threadId);
    if (existingThreadIndex === -1) return;

    const sourceViewVersion = viewVersion.current;
    pendingSingleTrash.current.add(threadId);
    const suppressed = suppressedThreads.current.get(sourceLabelId) ?? new Map<string, SuppressedThreadState>();
    suppressed.set(threadId, 'pending');
    suppressedThreads.current.set(sourceLabelId, suppressed);
    // Invalidate list and header requests that started before the mutation.
    pagedViewVersion.current += 1;
    inflightFetchKeys.current.clear();
    inflightThreadHeaderIds.current.clear();
    setLoading(false);

    const existingThreadRef = threadRefsCacheRef.current[existingThreadIndex];
    const existingThreadHeader = threadHeaderDetailsCache.current[threadId];
    const existingThreadDetails = threadDetailsCache.current[threadId];
    const wasSelected = checkedRowIds.type === 'include' && checkedRowIds.ids.has(threadId);

    const nextCache = [...threadRefsCacheRef.current];
    nextCache.splice(existingThreadIndex, 1);
    threadRefsCacheRef.current = nextCache;
    setThreadRefsCache(nextCache);
    delete threadDetailsCache.current[threadId];
    if (existingThreadHeader?.hasUnread) {
      adjustLabelUnreadCounts(existingThreadHeader.labelIds ?? [], -1);
    }
    totalThreadsRef.current = Math.max(0, totalThreadsRef.current - 1);
    setTotalThreads(totalThreadsRef.current);
    setCheckedRowIds(prev => removeIdFromSelection(prev, threadId));

    try {
      await gMailApi.trashThread(threadId);
      suppressed.set(threadId, 'removed');
      if (viewVersion.current !== sourceViewVersion) labelThreadCaches.current.delete(sourceLabelId);
    } catch (error) {
      suppressed.delete(threadId);
      if (!suppressed.size) suppressedThreads.current.delete(sourceLabelId);
      if (viewVersion.current !== sourceViewVersion) {
        if (sourceLabelId) labelThreadCaches.current.delete(sourceLabelId);
        if (existingThreadDetails) threadDetailsCache.current[threadId] = existingThreadDetails;
        if (existingThreadHeader?.hasUnread) adjustLabelUnreadCounts(existingThreadHeader.labelIds ?? [], 1);
        throw error;
      }
      if (existingThreadRef) {
        setThreadRefsCache(prev => {
          if (prev.some(thread => thread?.id === threadId)) return prev;

          const nextCache = [...prev];
          nextCache.splice(existingThreadIndex, 0, existingThreadRef);
          threadRefsCacheRef.current = nextCache;
          return nextCache;
        });
      }

      if (existingThreadHeader) threadHeaderDetailsCache.current[threadId] = existingThreadHeader;
      if (existingThreadDetails) threadDetailsCache.current[threadId] = existingThreadDetails;
      if (existingThreadHeader?.hasUnread) {
        adjustLabelUnreadCounts(existingThreadHeader.labelIds ?? [], 1);
      }
      setThreadHeaderCacheVersion(version => version + 1);
      setTotalThreads(prev => {
        const nextTotalThreads = prev + 1;
        totalThreadsRef.current = nextTotalThreads;
        return nextTotalThreads;
      });

      if (wasSelected) {
        setCheckedRowIds(prev => {
          if (prev.type !== 'include') return prev;
          const nextIds = new Set(prev.ids);
          nextIds.add(threadId);
          return { ...prev, ids: nextIds };
        });
      }

      throw error;
    } finally {
      pendingSingleTrash.current.delete(threadId);
      if (!pendingSingleTrash.current.size) {
        // Page tokens and cached preceding pages can shift after a trash operation.
        threadPageTokensRef.current = [null];
        setThreadPageTokens([null]);
        refreshAfterTrash.current = true;
        setTrashRefreshVersion(version => version + 1);
      }
    }
  }, [adjustLabelUnreadCounts, checkedRowIds, selectedLabelId]);

  const markCheckedRowIdsAsRead = useCallback(async (asRead: boolean) => {
    const ids = getSelectionIds(checkedRowIds);
    if (!ids.length) return;

    await gMailApi.markThreadIdsAsRead(ids, asRead);
    ids.forEach(threadId => setCachedThreadReadState(threadId, asRead));

    setCheckedRowIds(createEmptySelection());
  }, [checkedRowIds, setCachedThreadReadState]);

  const trashSelectedThreads = useCallback(async () => {
    const ids = getSelectionIds(checkedRowIds);
    if (!ids.length || !selectedLabelId || selectedLabelId === 'TRASH' || trashingSelectedThreadsRef.current || movingSelectedThreadsRef.current || pendingSingleTrash.current.size) return;
    trashingSelectedThreadsRef.current = true;
    setTrashingSelectedThreads(true);
    pagedViewVersion.current += 1;
    inflightFetchKeys.current.clear();
    inflightThreadHeaderIds.current.clear();
    setLoading(false);
    const requestScope = createPagedRequestScope();
    const affectedLabels = new Set<string>([selectedLabelId, 'TRASH']);
    let succeeded = 0;
    let failed = 0;
    try {
      await gmailApiTrashThreads(ids, results => {
        const successfulIds = results.filter(result => result.success).map(result => result.id);
        succeeded += successfulIds.length;
        failed += results.length - successfulIds.length;
        if (!successfulIds.length) return;
        const suppressed = suppressedThreads.current.get(selectedLabelId) ?? new Map<string, SuppressedThreadState>();
        successfulIds.forEach(id => suppressed.set(id, 'removed'));
        suppressedThreads.current.set(selectedLabelId, suppressed);
        const successful = new Set(successfulIds);
        successfulIds.forEach(id => {
          const header = threadHeaderDetailsCache.current[id];
          header?.labelIds.forEach(labelId => affectedLabels.add(labelId));
          delete threadHeaderDetailsCache.current[id];
          delete threadDetailsCache.current[id];
        });
        affectedLabels.forEach(labelId => { labelCountVersions.current[labelId] = (labelCountVersions.current[labelId] ?? 0) + 1; });
        if (!requestScope.isCurrent()) {
          labelThreadCaches.current.delete(selectedLabelId);
          return;
        }
        const next = [...threadRefsCacheRef.current];
        for (let index = next.length - 1; index >= 0; index--) {
          if (next[index] && successful.has(next[index].id)) next.splice(index, 1);
        }
        threadRefsCacheRef.current = next;
        setThreadRefsCache(next);
        totalThreadsRef.current = Math.max(0, totalThreadsRef.current - successfulIds.length);
        setTotalThreads(totalThreadsRef.current);
        setCheckedRowIds(selection => successfulIds.reduce(removeIdFromSelection, selection));
        setThreadHeaderCacheVersion(version => version + 1);
      });
    } catch (error) {
      failed = ids.length - succeeded;
      console.warn('[gMaelstrom] Failed to trash selected threads:', error);
    } finally {
      trashingSelectedThreadsRef.current = false;
      setTrashingSelectedThreads(false);
      if (failed) toast.error(`${failed} ${failed === 1 ? 'thread could' : 'threads could'} not be moved to Trash. They remain selected.`);
      if (succeeded) {
        const labelIds = Array.from(affectedLabels);
        const versions = new Map(labelIds.map(id => [id, labelCountVersions.current[id] ?? 0]));
        void gmailApiLabelBatchFetch(labelIds).then(labels => labels.forEach(label => {
          const current = labelCollectionRef.current.byId(label.id);
          if (current && !deletedLabelIds.current.has(label.id) && typeof label.threadsUnread === 'number' && (labelCountVersions.current[label.id] ?? 0) === versions.get(label.id)) {
            labelCollectionRef.current.patchItem(current, { unreadThreadCount: label.threadsUnread });
          }
        })).catch(error => console.warn('[gMaelstrom] Failed to refresh label unread counts:', error));
      }
      if (requestScope.isCurrent()) {
        if (succeeded) {
          threadPageTokensRef.current = [null];
          setThreadPageTokens([null]);
          const next = [...threadRefsCacheRef.current];
          for (let index = 0; index < currentPageRef.current * pageSize; index++) delete next[index];
          threadRefsCacheRef.current = next;
          setThreadRefsCache(next);
        }
        void fetchThreads(currentPageRef.current, pageSize, true, true);
      }
    }
  }, [checkedRowIds, createPagedRequestScope, fetchThreads, pageSize, selectedLabelId]);

  const moveSelectedThreadsToLabel = useCallback(async (targetLabelId: string) => {
    const sourceLabelId = selectedLabelId;
    const ids = getSelectionIds(checkedRowIds);
    if (!sourceLabelId || sourceLabelId === targetLabelId || !ids.length || movingSelectedThreadsRef.current || trashingSelectedThreadsRef.current || pendingSingleTrash.current.size) return;

    movingSelectedThreadsRef.current = true;
    setMovingSelectedThreads(true);
    pagedViewVersion.current += 1;
    inflightFetchKeys.current.clear();
    inflightThreadHeaderIds.current.clear();
    setLoading(false);
    const requestScope = createPagedRequestScope();
    const movedIds: string[] = [];
    try {
      await gmailApiMoveThreads(ids, sourceLabelId, targetLabelId, results => {
        movedIds.push(...results.filter(result => result.success).map(result => result.id));
      });
    } catch (error) {
      console.warn('[gMaelstrom] Failed to move selected threads:', error);
    } finally {
      movingSelectedThreadsRef.current = false;
      setMovingSelectedThreads(false);
      const failedCount = ids.length - movedIds.length;
      if (failedCount) toast.error(`${failedCount} ${failedCount === 1 ? 'thread could' : 'threads could'} not be moved. They remain selected.`);
      if (movedIds.length) {
        const moved = new Set(movedIds);
        const suppressed = suppressedThreads.current.get(sourceLabelId) ?? new Map<string, SuppressedThreadState>();
        movedIds.forEach(id => {
          suppressed.set(id, 'removed');
          const header = threadHeaderDetailsCache.current[id];
          if (header) {
            const updateLabels = (labelIds: string[]) => Array.from(new Set([...labelIds.filter(labelId => labelId !== sourceLabelId), targetLabelId]));
            threadHeaderDetailsCache.current[id] = {
              ...header,
              labelIds: updateLabels(header.labelIds),
              latestMessage: { ...header.latestMessage, labelIds: updateLabels(header.latestMessage.labelIds) },
            };
          }
          delete threadDetailsCache.current[id];
        });
        suppressedThreads.current.set(sourceLabelId, suppressed);
        for (const labelId of [sourceLabelId, targetLabelId]) {
          labelCountVersions.current[labelId] = (labelCountVersions.current[labelId] ?? 0) + 1;
        }
        if (requestScope.isCurrent()) {
          const next = [...threadRefsCacheRef.current];
          for (let index = next.length - 1; index >= 0; index--) {
            if (next[index] && moved.has(next[index].id)) next.splice(index, 1);
          }
          threadRefsCacheRef.current = next;
          setThreadRefsCache(next);
          totalThreadsRef.current = Math.max(0, totalThreadsRef.current - movedIds.length);
          setTotalThreads(totalThreadsRef.current);
          setCheckedRowIds(selection => movedIds.reduce(removeIdFromSelection, selection));
          setThreadHeaderCacheVersion(version => version + 1);
        } else {
          labelThreadCaches.current.delete(sourceLabelId);
        }
        const labelIds = [sourceLabelId, targetLabelId];
        const versions = new Map(labelIds.map(id => [id, labelCountVersions.current[id] ?? 0]));
        void gmailApiLabelBatchFetch(labelIds).then(labels => {
          labels.forEach(label => {
            const current = labelCollectionRef.current.byId(label.id);
            if (current && typeof label.threadsUnread === 'number' && (labelCountVersions.current[label.id] ?? 0) === versions.get(label.id)) {
              labelCollectionRef.current.patchItem(current, { unreadThreadCount: label.threadsUnread });
            }
          });
        }).catch(error => console.warn('[gMaelstrom] Failed to refresh label unread counts:', error));
      }
      if (requestScope.isCurrent()) {
        if (movedIds.length) {
          threadPageTokensRef.current = [null];
          setThreadPageTokens([null]);
          // Earlier pages may have shifted; discard them while keeping the current page visible.
          const next = [...threadRefsCacheRef.current];
          for (let index = 0; index < currentPageRef.current * pageSize; index++) delete next[index];
          threadRefsCacheRef.current = next;
          setThreadRefsCache(next);
        }
        void fetchThreads(currentPageRef.current, pageSize, true, true);
      }
    }
  }, [checkedRowIds, createPagedRequestScope, fetchThreads, pageSize, selectedLabelId]);

  const refreshCurrentView = useCallback(async () => {
    await fetchThreads(currentPage, pageSize, true);
  }, [currentPage, fetchThreads, pageSize]);

  const threadPollingInFlight = useRef(false);

  useEffect(() => {
    if (!selectedLabelId || pageSize === -1 || pollingIntervalSeconds <= 0) return;

    const pollCurrentThreads = async () => {
      if (threadPollingInFlight.current) return;

      threadPollingInFlight.current = true;
      try {
        await fetchThreads(currentPage, pageSize, true, true);
      } finally {
        threadPollingInFlight.current = false;
      }
    };

    const pollingInterval = window.setInterval(pollCurrentThreads, pollingIntervalSeconds * 1000);
    return () => window.clearInterval(pollingInterval);
  }, [currentPage, fetchThreads, pollingIntervalSeconds, pageSize, selectedLabelId]);

  const labelPollingInFlight = useRef(false);
  useEffect(() => {
    if (pollingIntervalSeconds <= 0) return;
    let cancelled = false;
    const pollLabelCounts = async () => {
      if (labelPollingInFlight.current) return;
      const ids = Array.from(polledLabelIdsRef.current);
      if (!ids.length) return;
      const versions = new Map(ids.map(id => [id, labelCountVersions.current[id] ?? 0]));
      labelPollingInFlight.current = true;
      try {
        const refreshed = await gmailApiLabelBatchFetch(ids);
        if (cancelled) return;
        refreshed.forEach(label => {
          const current = labelCollectionRef.current.byId(label.id);
          if (!current || deletedLabelIds.current.has(label.id) || typeof label.threadsUnread !== 'number' || (labelCountVersions.current[label.id] ?? 0) !== versions.get(label.id)) return;
          if (current.unreadThreadCount !== label.threadsUnread) {
            labelCollectionRef.current.patchItem(current, { unreadThreadCount: label.threadsUnread });
          }
        });
      } catch (error) {
        console.warn('[gMaelstrom] Failed to refresh label unread counts:', error);
      } finally {
        labelPollingInFlight.current = false;
      }
    };
    const timer = window.setInterval(() => { void pollLabelCounts(); }, pollingIntervalSeconds * 1000);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, [pollingIntervalSeconds]);

  const value: IDataCache = {
    loading,
    labelsLoading,
    refreshCurrentView,

    messageAttachments,
    inlineAttachments,

    checkedRowIds,
    setCheckedRowIds,
    markCheckedRowIdsAsRead,
    selectedThreadsMarkAsRead,
    movingSelectedThreads,
    moveSelectedThreadsToLabel,
    trashThreadById,
    trashingSelectedThreads,
    trashSelectedThreads,
    labels: { sortedFiltered: labelCollection.sortedFiltered, polledLabelIds, byId: labelCollection.byId, patchLabelItem, moveLabel, refreshThreadCount: refreshLabelThreadCount, deleteLabel, renameLabel },
    settingsEditMode,
    setSettingsEditMode,
    selectedLabelId,
    setSelectedLabelId,
    currentPage,
    setCurrentPage,
    pageSize,
    setPageSize,

    getCachedThreadMessages,
    totalThreads,
    hasNextPage: threadPageTokens[currentPage + 1] !== null,
    currentPageThreads,
    updatePageThread,
    setCachedThreadReadState,
  };

  return <DataCacheProvider value={value}>{children}</DataCacheProvider>;
};

interface PersistedLabelSettings { sortNum: number; isVisible: boolean; }

export type ExtendedLabel = Omit<GLabel, 'labelListVisibility' | 'type'> & PersistedLabelSettings & {
  isSystem: boolean;
  displayName: string;
  unreadThreadCount: number;
  threadCount?: number;
  icon?: React.ReactElement<typeof SvgIcon>;
};

const mainLabelIcons: Record<string, React.ReactElement<typeof SvgIcon>> = {
  INBOX: <InboxIcon sx={{ fontSize: 18 }} />,
  SENT: <SendIcon sx={{ fontSize: 18 }} />,
  DRAFT: <DescriptionIcon sx={{ fontSize: 18 }} />,
  SPAM: <ReportIcon sx={{ fontSize: 18 }} />,
  TRASH: <DeleteIcon sx={{ fontSize: 18 }} />,
  IMPORTANT: <StarOutlineIcon sx={{ fontSize: 18 }} />,
};

const buildLabelDisplayName = (labelRawName: string): string => {
  let displayName = labelRawName.replace(/^CATEGORY_/, '').replace(/_/g, ' ');
  displayName = displayName.replace(/\w\S*/g, txt => txt.charAt(0).toUpperCase() + txt.slice(1).toLowerCase());
  return displayName;
};

const compareDefaultLabels = (a: ExtendedLabel, b: ExtendedLabel) => {
  const compareText = (left: string, right: string) => left < right ? -1 : left > right ? 1 : 0;
  return Number(b.isSystem) - Number(a.isSystem) || compareText(a.displayName.toLowerCase(), b.displayName.toLowerCase()) || compareText(a.id, b.id);
};

const getPolledLabelIds = (labels: ExtendedLabel[], savedOrder: Record<string, number>): Set<string> => {
  const defaults = [...labels].sort(compareDefaultLabels);
  const defaultPositions = new Map(defaults.map((label, index) => [label.id, index]));
  const boundary = labels.reduce((last, label) => {
    const defaultPosition = defaultPositions.get(label.id);
    return Object.prototype.hasOwnProperty.call(savedOrder, label.id) && defaultPosition !== undefined && label.sortNum < defaultPosition
      ? Math.max(last, label.sortNum) : last;
  }, -1);
  return new Set(labels.filter(label => label.sortNum <= boundary).map(label => label.id));
};

const orderExtendedLabels = (labels: ExtendedLabel[], storedOrder: Record<string, number>): Array<[string, ExtendedLabel]> => {
  const defaults = [...labels].sort(compareDefaultLabels);
  const moved = defaults.filter(label => Number.isInteger(storedOrder[label.id]) && storedOrder[label.id] >= 0)
    .sort((a, b) => storedOrder[a.id] - storedOrder[b.id] || a.id.localeCompare(b.id));
  const ordered = defaults.filter(label => !moved.includes(label));
  moved.forEach(label => ordered.splice(Math.min(storedOrder[label.id], ordered.length), 0, label));
  return ordered.map((label, index) => [label.id, { ...label, sortNum: index }]);
};

const buildExtendedLabels = (gLabels: GLabel[], storedVis: Record<string, boolean>, storedOrder: Record<string, number>): Array<[string, ExtendedLabel]> => {
  const labels = gLabels.map(label => {
    const isSystem = label.type === 'system';
    const stored = storedVis[label.id];
    const backend = label.labelListVisibility === undefined || !(label.labelListVisibility !== 'labelShow');

    return {
      id: label.id,
      name: label.name,
      threadsUnread: label.threadsUnread,
      displayName: buildLabelDisplayName(label.name),
      unreadThreadCount: label.threadsUnread ?? 0,
      threadCount: label.threadsTotal ?? undefined,
      icon: mainLabelIcons[label.id],
      sortNum: 0,
      isVisible: isSystem ? (stored ?? backend) : (backend ?? stored),
      isSystem,
    };
  });
  return orderExtendedLabels(labels, storedOrder);
};
