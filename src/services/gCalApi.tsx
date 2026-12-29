import type { calendar_v3 } from 'googleapis';
import { getAuthedUser, getCalendarAuthedUser, CALENDAR_READ_SCOPE } from './gAuthApi';

const CALENDAR_URL = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';

export async function getCalendarEvents(timeMin: Date, timeMax: Date, signal?: AbortSignal): Promise<calendar_v3.Schema$Event[]> {
  let user = await getCalendarAuthedUser();
  const events: calendar_v3.Schema$Event[] = [];
  let pageToken: string | undefined;
  do {
    signal?.throwIfAborted();
    const params = new URLSearchParams({ timeMin: timeMin.toISOString(), timeMax: timeMax.toISOString(), singleEvents: 'true', orderBy: 'startTime', maxResults: '250' });
    if (pageToken) params.set('pageToken', pageToken);
    const url = `${CALENDAR_URL}?${params}`;
    let response = await fetch(url, { signal, headers: { Authorization: `Bearer ${user.accessToken}` } });
    if (response.status === 401) {
      user = await getAuthedUser(true);
      if (!user.scopes?.includes(CALENDAR_READ_SCOPE)) throw new Error('Google Calendar access was not granted.');
      signal?.throwIfAborted();
      response = await fetch(url, { signal, headers: { Authorization: `Bearer ${user.accessToken}` } });
    }
    if (!response.ok) {
      const body = await response.json().catch(() => undefined);
      throw new Error(body?.error?.message || `Calendar request failed (${response.status}).`);
    }
    const data: calendar_v3.Schema$Events = await response.json();
    events.push(...(data.items ?? []));
    pageToken = data.nextPageToken ?? undefined;
  } while (pageToken);
  return events;
}
