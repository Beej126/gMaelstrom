import React, { useCallback, useEffect, useRef, useState } from 'react';
import gMailApi, { GLabel } from './gMailApi';
import { gmailApiLabelBatchFetch } from './gMailApiBatchFetch';
import { SettingName } from './ctxSettings';
import { getFromLocalStorage, saveToLocalStorage } from '../helpers/browserStorage';
import { useXCollectionState } from '../helpers/XCollection';
import { arrayToRecord } from '../helpers/typeHelpers';
import InboxIcon from '@mui/icons-material/Inbox';
import SendIcon from '@mui/icons-material/Send';
import DeleteIcon from '@mui/icons-material/Delete';
import ReportIcon from '@mui/icons-material/Report';
import DescriptionIcon from '@mui/icons-material/Description';
import StarOutlineIcon from '@mui/icons-material/StarOutline';
import { SvgIcon } from '@mui/material';
import { toast } from 'react-toastify';

type LabelCoordination = React.RefObject<{
  isBusy: () => boolean;
  selectedLabelId: () => string;
  selectLabel: (id: string) => void;
  forgetLabel: (id: string) => void;
}>;

export function useLabelCache(pollingIntervalSeconds: number, coordination: LabelCoordination) {
  const [labelsLoading, setLabelsLoading] = useState(true);
  const [settingsEditMode, setSettingsEditMode] = useState(false);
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
    if (!label || label.isSystem || coordination.current.isBusy()) return false;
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
    if (coordination.current.selectedLabelId() === labelId) {
      coordination.current.selectLabel(nextLabelId);
    }
    coordination.current.forgetLabel(labelId);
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

  const labelPollingInFlight = useRef(false);
  useEffect(() => {
    if (pollingIntervalSeconds <= 0) return;
    let cancelled = false;
    const pollLabelCounts = async () => {
      if (labelPollingInFlight.current) return;
      const ids = Array.from(new Set([...polledLabelIdsRef.current, coordination.current.selectedLabelId()]));
      if (!ids.length) return;
      const versions = new Map(ids.map(id => [id, labelCountVersions.current[id] ?? 0]));
      labelPollingInFlight.current = true;
      try {
        const refreshed = await gmailApiLabelBatchFetch(ids);
        if (cancelled) return;
        refreshed.forEach(label => {
          const current = labelCollectionRef.current.byId(label.id);
          if (!current || deletedLabelIds.current.has(label.id) || (labelCountVersions.current[label.id] ?? 0) !== versions.get(label.id)) return;
          const unreadThreadCount = label.threadsUnread ?? current.unreadThreadCount;
          const threadCount = label.threadsTotal ?? current.threadCount;
          if (current.unreadThreadCount !== unreadThreadCount || current.threadCount !== threadCount) {
            labelCollectionRef.current.patchItem(current, { unreadThreadCount, threadCount });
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

  return { labelsLoading, settingsEditMode, setSettingsEditMode, labelCollection, labelCollectionRef,
    labelCountVersions, deletedLabelIds, polledLabelIds, patchLabelItem, moveLabel,
    refreshLabelThreadCount, deleteLabel, renameLabel, adjustLabelUnreadCounts };
}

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
