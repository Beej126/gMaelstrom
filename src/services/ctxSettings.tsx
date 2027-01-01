
import { useMediaQuery } from '@mui/material';
import React, { createContext, useContext } from 'react';
import { EnumValue, makeStringEnum } from '../helpers/typeHelpers';
import { useLocalStorageState } from '../helpers/useStorageState';
import { getFromLocalStorage } from '../helpers/browserStorage';
import defaultLinkRules from '../defaultLinkRules.json';
import type { LinkRule } from '../helpers/linkRules';

export type ThreadListAutoSizeField = 'from' | 'subject' | 'date' | 'labels';
export type ThreadListColumnWidths = Partial<Record<ThreadListAutoSizeField, number>>;

interface SettingsContextType {
  participantNames: string[];
  setParticipantNames: (names: string[]) => void;
  showActualThreadDates: boolean;
  setShowActualThreadDates: (enabled: boolean) => void;
  cleanRedirectLinks: boolean;
  setCleanRedirectLinks: (enabled: boolean) => void;
  linkRules: LinkRule[];
  setLinkRules: (rules: LinkRule[]) => void;
  darkMode: boolean;
  toggleDarkMode: () => void;

  pollingIntervalSeconds: number;
  setPollingIntervalSeconds: (seconds: number) => void;

  threadMessagesNewestFirst: boolean;
  setThreadMessagesNewestFirst: (newestFirst: boolean) => void;

  threadListAutoSizeField: ThreadListAutoSizeField;
  setThreadListAutoSizeField: (field: ThreadListAutoSizeField) => void;

  threadListColumnWidths: ThreadListColumnWidths;
  setThreadListColumnWidths: (widths: ThreadListColumnWidths) => void;
}

const SettingsContext = createContext<SettingsContextType | undefined>(undefined);

export const useSettings = () => {
  const context = useContext(SettingsContext);
  if (context === undefined) throw new Error('useSettings must be used within a SettingsProvider');
  return context;
};

export const SettingName = makeStringEnum([...['DARK_MODE', 'POLLING_INTERVAL_SECONDS', 'THREAD_MESSAGES_NEWEST_FIRST', 'SYSTEM_LABEL_VISIBILITY', 'LABEL_ORDER', 'THREAD_LIST_AUTO_SIZE_FIELD', 'THREAD_LIST_COLUMN_WIDTHS', 'CLEAN_REDIRECT_LINKS', 'LINK_RULES', 'SHOW_ACTUAL_THREAD_DATES', 'PARTICIPANT_NAMES'] as const]);
export type SettingNameType = EnumValue<typeof SettingName>;


export const SettingsProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {

  const [participantNames, setParticipantNames] = useLocalStorageState<string[], SettingNameType>(SettingName.PARTICIPANT_NAMES, ['info', 'return']);
  const [showActualThreadDates, setShowActualThreadDates] = useLocalStorageState<boolean, SettingNameType>(SettingName.SHOW_ACTUAL_THREAD_DATES, false);
  const [cleanRedirectLinks, setCleanRedirectLinks] = useLocalStorageState<boolean, SettingNameType>(SettingName.CLEAN_REDIRECT_LINKS, true);
  const [linkRules, setLinkRules] = useLocalStorageState<LinkRule[], SettingNameType>(SettingName.LINK_RULES, defaultLinkRules);
  const prefersDarkMode = useMediaQuery('(prefers-color-scheme: dark)');
  const [darkMode, setDarkMode] = useLocalStorageState<boolean, SettingNameType>(SettingName.DARK_MODE, prefersDarkMode);
  const toggleDarkMode = () => setDarkMode(!darkMode);

  const [pollingIntervalSeconds, setPollingIntervalSeconds] = useLocalStorageState<number, SettingNameType>(SettingName.POLLING_INTERVAL_SECONDS, getFromLocalStorage<number>('INBOX_POLLING_INTERVAL_SECONDS') ?? 10);
  const [threadMessagesNewestFirst, setThreadMessagesNewestFirst] = useLocalStorageState<boolean, SettingNameType>(SettingName.THREAD_MESSAGES_NEWEST_FIRST, false);
  const [threadListAutoSizeField, setThreadListAutoSizeField] = useLocalStorageState<ThreadListAutoSizeField, SettingNameType>(SettingName.THREAD_LIST_AUTO_SIZE_FIELD, 'subject');
  const [threadListColumnWidths, setThreadListColumnWidths] = useLocalStorageState<ThreadListColumnWidths, SettingNameType>(SettingName.THREAD_LIST_COLUMN_WIDTHS, {});

  return (
    <SettingsContext.Provider value={{
      participantNames, setParticipantNames,
      showActualThreadDates, setShowActualThreadDates,
      cleanRedirectLinks, setCleanRedirectLinks, linkRules, setLinkRules,
      darkMode,
      toggleDarkMode,

      pollingIntervalSeconds,
      setPollingIntervalSeconds,

      threadMessagesNewestFirst,
      setThreadMessagesNewestFirst,

      threadListAutoSizeField,
      setThreadListAutoSizeField,

      threadListColumnWidths,
      setThreadListColumnWidths,
  }}>
      {children}
    </SettingsContext.Provider>
  );

};

