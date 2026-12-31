import type { calendar_v3 } from 'googleapis';
import { getAuthedUser } from './gAuthApi';
import { gApiFetchJson } from './gMailApi';

const CALENDAR_URL = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';

export async function getCalendarEvents(timeMin: Date, timeMax: Date, signal?: AbortSignal): Promise<calendar_v3.Schema$Event[]> {
  const events: calendar_v3.Schema$Event[] = [];
  let pageToken: string | undefined;
  do {
    signal?.throwIfAborted();
    const params = { timeMin: timeMin.toISOString(), timeMax: timeMax.toISOString(), singleEvents: 'true', orderBy: 'startTime', maxResults: '250', pageToken };
    const data = await gApiFetchJson<calendar_v3.Schema$Events>(CALENDAR_URL, 'GET', params, undefined, true, {
      signal,
      silentErrors: true,
      getToken: async forceRefresh => (await getAuthedUser(forceRefresh, 'read')).accessToken,
    });
    events.push(...(data.items ?? []));
    pageToken = data.nextPageToken ?? undefined;
  } while (pageToken);
  return events;
}

export async function createCalendarEvent(event: calendar_v3.Schema$Event): Promise<calendar_v3.Schema$Event> {
  return gApiFetchJson<calendar_v3.Schema$Event>(CALENDAR_URL, 'POST', event, undefined, true, {
    silentErrors: true,
    getToken: async forceRefresh => (await getAuthedUser(forceRefresh, 'write')).accessToken,
  });
}
