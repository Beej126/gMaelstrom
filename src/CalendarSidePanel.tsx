import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Alert, Box, Button, CircularProgress, IconButton, Typography } from '@mui/material';
import { alpha } from '@mui/material/styles';
import CloseIcon from '@mui/icons-material/Close';
import RefreshIcon from '@mui/icons-material/Refresh';
import ChevronLeftIcon from '@mui/icons-material/ChevronLeft';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import type { calendar_v3 } from 'googleapis';
import { getCalendarEvents } from './services/gCalApi';

const dayStart = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate());
const dayKey = (date: Date) => `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
const eventStart = (event: calendar_v3.Schema$Event) => event.start?.date ? new Date(`${event.start.date}T00:00:00`) : new Date(event.start?.dateTime ?? '');
const eventLastDay = (event: calendar_v3.Schema$Event) => {
  const end = event.end?.date ? new Date(`${event.end.date}T00:00:00`) : new Date(event.end?.dateTime ?? '');
  if (Number.isNaN(end.getTime())) return undefined;
  // Calendar end times are exclusive, including the end date of all-day events.
  return new Date(end.getTime() - 1);
};
const eventKey = (event: calendar_v3.Schema$Event) => `${event.id ?? ''}:${event.start?.dateTime ?? event.start?.date ?? ''}`;
const isBirthday = (event: calendar_v3.Schema$Event) => event.eventType === 'birthday' &&
  (!event.birthdayProperties?.type || event.birthdayProperties.type === 'birthday' || event.birthdayProperties.type === 'self');
const isMultiDay = (event: calendar_v3.Schema$Event) => {
  const from = eventStart(event);
  const last = eventLastDay(event);
  return !!last && !Number.isNaN(from.getTime()) && last > from && dayKey(from) !== dayKey(last);
};
const eventColorKey = (event: calendar_v3.Schema$Event) =>
  isBirthday(event) ? undefined : event.recurringEventId ? `series:${event.recurringEventId}` : isMultiDay(event) ? `event:${eventKey(event)}` : undefined;
// Use the same regular weight and reduced contrast as read threads.
const eventTextStyle = { fontSize: '0.8125rem', fontWeight: 400, opacity: 0.7 } as const;
const spanColors = ['#ffeb3b', '#ff9aa2', '#a7e8bd', '#a8d8ff', '#d7b5ff', '#ffce91'];

function DayOutline() {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const measure = () => setSize({ width: element.clientWidth, height: element.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const width = Math.max(0, size.width - 2);
  const height = Math.max(0, size.height - 2);
  const perimeter = 2 * (width + height);
  return <Box ref={ref} aria-hidden="true" sx={{ position: 'absolute', inset: 0, pointerEvents: 'none', zIndex: 1, color: 'primary.main', '@media (prefers-reduced-motion: reduce)': { display: 'none' } }}>
    {perimeter > 0 && <Box component="svg" width="100%" height="100%" sx={{ display: 'block' }}>
      <Box component="rect" x="1" y="1" width={width} height={height} fill="none" stroke="currentColor" strokeWidth="2" sx={{
        strokeDasharray: `50 ${Math.max(0, perimeter - 50)}`,
        animation: 'calendarOutlineTravel 1.5s linear forwards',
        '@keyframes calendarOutlineTravel': { '0%': { strokeDashoffset: 0, opacity: 1 }, '95%': { opacity: 1 }, '100%': { strokeDashoffset: -perimeter, opacity: 0 } },
      }} />
    </Box>}
  </Box>;
}

function EventText({ summary, location, htmlLink }: { summary: string; location?: string | null; htmlLink?: string | null }) {
  const [expanded, setExpanded] = useState(false);
  const [truncated, setTruncated] = useState(false);
  const textRef = useRef<HTMLSpanElement>(null);
  const text = location ? `${summary} · ${location}` : summary;
  let eventUrl: string | undefined;
  try {
    if (htmlLink) {
      const url = new URL(htmlLink);
      if (url.protocol === 'https:' && (url.hostname === 'calendar.google.com' || (url.hostname === 'www.google.com' && url.pathname.startsWith('/calendar/')))) eventUrl = url.href;
    }
  } catch { /* Some events do not have a usable Calendar link. */ }

  useLayoutEffect(() => {
    const element = textRef.current;
    if (!element || expanded) return;
    const measure = () => setTruncated(element.scrollWidth > element.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [text, expanded]);

  return <Box sx={{ display: 'flex', alignItems: 'flex-start', minWidth: 0, position: 'relative', '&:hover .calendar-event-edit, &:focus-within .calendar-event-edit': { opacity: 1, pointerEvents: 'auto' } }}>
    <Box component="button" type="button" disabled={!truncated && !expanded}
      aria-expanded={truncated || expanded ? expanded : undefined} onClick={() => setExpanded(value => !value)}
      sx={{ ...eventTextStyle, display: 'block', flex: 1, minWidth: 0, p: 0, border: 0, background: 'none', color: 'inherit', textAlign: 'left', fontFamily: 'inherit', lineHeight: 1.43, cursor: truncated || expanded ? 'pointer' : 'default' }}>
      <Box component="span" ref={textRef} sx={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: expanded ? 'normal' : 'nowrap', overflowWrap: expanded ? 'anywhere' : 'normal' }}>{text}</Box>
    </Box>
    {eventUrl && <IconButton className="calendar-event-edit" component="a" href={eventUrl} target="_blank" rel="noopener noreferrer" size="small"
      aria-label={`Open ${summary} in Google Calendar in a new tab`} title="Open in Google Calendar"
      sx={{ position: 'absolute', right: 0, top: -3, p: 0, opacity: 0, pointerEvents: 'none', bgcolor: 'background.default', '&:hover': { bgcolor: 'background.paper' } }}>
      <EditOutlinedIcon sx={{ fontSize: 18 }} />
    </IconButton>}
  </Box>;
}

export default function CalendarSidePanel({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [selected, setSelected] = useState(() => dayStart(new Date()));
  const [month, setMonth] = useState(() => dayStart(new Date()));
  const [monthEvents, setMonthEvents] = useState<calendar_v3.Schema$Event[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [scrollRequest, setScrollRequest] = useState<Date | null>(null);
  const [flashingDay, setFlashingDay] = useState<{ key: string; sequence: number } | null>(null);
  const agendaRef = useRef<HTMLDivElement>(null);
  const dayRefs = useRef(new Map<string, HTMLElement>());
  const loadedMonth = useRef('');
  const monthYear = month.getFullYear();
  const monthIndex = month.getMonth();
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    const start = new Date(monthYear, monthIndex, 1);
    start.setDate(1 - start.getDay());
    const end = new Date(start); end.setDate(end.getDate() + 42);
    loadedMonth.current = '';
    setMonthEvents(null); setError(''); setLoading(true);
    getCalendarEvents(start, end, controller.signal).then(result => {
      if (!controller.signal.aborted) { loadedMonth.current = `${monthYear}-${monthIndex}`; setMonthEvents(result); }
    }).catch(e => {
      if (!controller.signal.aborted) setError(e instanceof Error ? e.message : 'Could not load calendar events.');
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [open, monthYear, monthIndex, refreshVersion]);
  const first = new Date(month.getFullYear(), month.getMonth(), 1);
  const gridStart = new Date(first); gridStart.setDate(1 - first.getDay());
  const spanColorByEvent = useMemo(() => {
    const colors = new Map<string, string>();
    const sorted = (list: calendar_v3.Schema$Event[]) => list.filter(event => event.status !== 'cancelled' && eventColorKey(event))
      .sort((a, b) => eventStart(a).getTime() - eventStart(b).getTime() || eventKey(a).localeCompare(eventKey(b)));
    for (const event of sorted(monthEvents ?? [])) {
      const key = eventColorKey(event)!;
      if (!colors.has(key)) colors.set(key, spanColors[colors.size % spanColors.length]);
    }
    return colors;
  }, [monthEvents]);
  const agendaEntries = useMemo(() => {
    const entries: { event: calendar_v3.Schema$Event; date: Date }[] = [];
    const startDate = new Date(monthYear, monthIndex, 1);
    startDate.setDate(1 - startDate.getDay());
    const end = new Date(startDate); end.setDate(end.getDate() + 42);
    for (let date = startDate; date < end; date = new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1)) {
      const next = new Date(date); next.setDate(next.getDate() + 1);
      const dayEvents = (monthEvents ?? []).filter(event => {
        if (event.status === 'cancelled') return false;
        const start = eventStart(event);
        const last = eventLastDay(event);
        return !Number.isNaN(start.getTime()) && start < next && (last && last > start ? last >= date : start >= date);
      }).sort((a, b) => eventStart(a).getTime() - eventStart(b).getTime());
      entries.push(...dayEvents.map(event => ({ event, date })));
    }
    return entries;
  }, [monthEvents, monthYear, monthIndex]);
  const agendaDays = useMemo(() => {
    const days: { date: Date; events: calendar_v3.Schema$Event[] }[] = [];
    for (const entry of agendaEntries) {
      let day = days[days.length - 1];
      if (!day || dayKey(day.date) !== dayKey(entry.date)) {
        day = { date: entry.date, events: [] };
        days.push(day);
      }
      day.events.push(entry.event);
    }
    return days;
  }, [agendaEntries]);
  useLayoutEffect(() => {
    if (!open || loading || !scrollRequest || !monthEvents || loadedMonth.current !== `${monthYear}-${monthIndex}`) return;
    const container = agendaRef.current;
    if (!container) return;
    const next = agendaEntries.find(entry => entry.date >= scrollRequest);
    const target = next && dayRefs.current.get(dayKey(next.date));
    if (target && next) {
      container.scrollTop += target.getBoundingClientRect().top - container.getBoundingClientRect().top;
      setFlashingDay(previous => ({ key: dayKey(next.date), sequence: (previous?.sequence ?? 0) + 1 }));
    } else container.scrollTop = container.scrollHeight;
    setScrollRequest(null);
  }, [open, loading, scrollRequest, monthEvents, monthYear, monthIndex, agendaEntries]);
  const dayCounts = useMemo(() => {
    const counts = new Map<string, number>();
    if (!monthEvents) return counts;
    const start = new Date(monthYear, monthIndex, 1);
    start.setDate(1 - start.getDay());
    for (const event of monthEvents) {
      if (event.status === 'cancelled' || isBirthday(event) || event.recurringEventId || isMultiDay(event)) continue;
      const eventFrom = eventStart(event);
      const eventTo = event.end?.date ? new Date(`${event.end.date}T00:00:00`) : new Date(event.end?.dateTime ?? '');
      if (Number.isNaN(eventFrom.getTime())) continue;
      for (let i = 0; i < 42; i++) {
        const date = new Date(start); date.setDate(start.getDate() + i);
        const next = new Date(date); next.setDate(next.getDate() + 1);
        const endsAfterDayStart = Number.isNaN(eventTo.getTime()) || eventTo <= eventFrom ? eventFrom >= date : eventTo > date;
        if (eventFrom < next && endsAfterDayStart) {
          const key = dayKey(date);
          counts.set(key, (counts.get(key) ?? 0) + 1);
        }
      }
    }
    return counts;
  }, [monthEvents, monthYear, monthIndex]);
  const specialDays = useMemo(() => {
    const birthdays = new Set<string>();
    const recurring = new Map<string, Set<string>>();
    const start = new Date(monthYear, monthIndex, 1);
    start.setDate(1 - start.getDay());
    for (const event of monthEvents ?? []) {
      const birthday = isBirthday(event);
      if (event.status === 'cancelled' || (!birthday && !event.recurringEventId)) continue;
      const from = eventStart(event);
      const last = eventLastDay(event);
      if (Number.isNaN(from.getTime())) continue;
      for (let i = 0; i < 42; i++) {
        const date = new Date(start); date.setDate(start.getDate() + i);
        const next = new Date(date); next.setDate(next.getDate() + 1);
        if (from < next && (last && last > from ? last >= date : from >= date)) {
          const key = dayKey(date);
          if (birthday) birthdays.add(key);
          else {
            const series = recurring.get(key) ?? new Set<string>();
            series.add(`series:${event.recurringEventId}`);
            recurring.set(key, series);
          }
        }
      }
    }
    return { birthdays, recurring };
  }, [monthEvents, monthYear, monthIndex]);
  const dayBands = useMemo(() => {
    const bands = new Map<string, { lane: number; color: string; isStart: boolean; isEnd: boolean }[]>();
    if (!monthEvents) return bands;
    const start = new Date(monthYear, monthIndex, 1);
    start.setDate(1 - start.getDay());
    const dates = Array.from({ length: 42 }, (_, i) => {
      const date = new Date(start); date.setDate(start.getDate() + i); return date;
    });
    const spans = monthEvents.flatMap(event => {
      if (event.status === 'cancelled') return [];
      const from = eventStart(event);
      const last = eventLastDay(event);
      if (!last || Number.isNaN(from.getTime()) || last <= from || dayKey(from) === dayKey(last)) return [];
      const indices = dates.flatMap((date, index) => {
        const next = new Date(date); next.setDate(next.getDate() + 1);
        return from < next && last >= date ? [index] : [];
      });
      return indices.length ? [{ from: indices[0], to: indices[indices.length - 1], id: event.id ?? '', start: from.getTime(), startDay: dayKey(from), endDay: dayKey(last), color: spanColorByEvent.get(eventColorKey(event) ?? '') ?? spanColors[0] }] : [];
    }).sort((a, b) => a.from - b.from || a.start - b.start || a.id.localeCompare(b.id));
    const laneEnds: number[] = [];
    for (const span of spans) {
      let lane = laneEnds.findIndex(end => end < span.from);
      if (lane < 0) lane = laneEnds.length;
      laneEnds[lane] = span.to;
      for (let i = span.from; i <= span.to; i++) {
        const key = dayKey(dates[i]);
        const lanes = bands.get(key) ?? [];
        lanes.push({ lane, color: span.color, isStart: key === span.startDay, isEnd: key === span.endDay });
        bands.set(key, lanes);
      }
    }
    return bands;
  }, [monthEvents, monthYear, monthIndex, spanColorByEvent]);
  const today = dayStart(new Date());
  const tomorrow = new Date(today); tomorrow.setDate(tomorrow.getDate() + 1);
  const navigateMonth = (offset: number) => {
    const destination = new Date(monthYear, monthIndex + offset, 1);
    const date = destination.getFullYear() === today.getFullYear() && destination.getMonth() === today.getMonth() ? today : destination;
    setMonth(date);
    setSelected(date);
    setScrollRequest(date);
  };
  let lastWeek = dayKey(gridStart);
  let nextMonthDividerShown = false;
  const nextMonth = new Date(monthYear, monthIndex + 1, 1);
  return <Box component="aside" aria-label="Calendar" aria-hidden={!open} inert={!open} sx={{
    width: open ? 320 : 0, flex: '0 0 auto', minWidth: 0, overflow: 'hidden',
    transition: 'width 220ms ease', '@media (prefers-reduced-motion: reduce)': { transition: 'none' },
  }}>
    <Box sx={{ width: 320, height: '100%', borderLeft: 1, borderColor: 'divider', display: 'flex', flexDirection: 'column' }}>
      <Box sx={{ display: 'flex', justifyContent: 'flex-end', px: 1, pt: 0.5 }}>
        <Button variant="outlined" size="small" onClick={() => { const today = dayStart(new Date()); setSelected(today); setMonth(today); setScrollRequest(today); }}>Today</Button>
        <IconButton size="small" aria-label="Refresh calendar" onClick={() => setRefreshVersion(version => version + 1)} disabled={loading}><RefreshIcon /></IconButton>
        <IconButton size="small" aria-label="Close calendar" onClick={onClose}><CloseIcon /></IconButton>
      </Box>
      <Box sx={{ px: 2, flexShrink: 0 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <IconButton aria-label="Previous month" onClick={() => navigateMonth(-1)}><ChevronLeftIcon /></IconButton>
          <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>{new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' }).format(month)}</Typography>
          <IconButton aria-label="Next month" onClick={() => navigateMonth(1)}><ChevronRightIcon /></IconButton>
        </Box>
        <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', textAlign: 'center', pb: 2, borderBottom: 1, borderColor: 'divider', '& .calendar-day': { border: theme => `0.5px solid ${alpha(theme.palette.text.primary, 0.14)}` } }}>
          {Array.from({ length: 7 }, (_, i) => <Typography key={i} variant="body2" sx={{ py: 0.5, fontSize: '0.8125rem' }}>{new Intl.DateTimeFormat(undefined, { weekday: 'short' }).format(new Date(2023, 0, 1 + i))}</Typography>)}
          {Array.from({ length: 42 }, (_, i) => {
            const date = new Date(gridStart); date.setDate(gridStart.getDate() + i);
            const chosen = dayKey(date) === dayKey(selected);
            const isToday = dayKey(date) === dayKey(today);
            const count = dayCounts.get(dayKey(date)) ?? 0;
            const recurring = [...(specialDays.recurring.get(dayKey(date)) ?? [])];
            const hasBirthday = specialDays.birthdays.has(dayKey(date));
            const bands = dayBands.get(dayKey(date)) ?? [];
            const activity = monthEvents ? `${count} non-repeating single-day ${count === 1 ? 'event' : 'events'}${recurring.length ? `, ${recurring.length} repeating series` : ''}${hasBirthday ? ', birthday' : ''}` : 'event activity unavailable';
            const intensity = count ? Math.min(0.12 + count * 0.09, 0.48) : 0;
            return <Button key={i} className="calendar-day" aria-label={`${date.toDateString()}${isToday ? ', today' : ''}, ${activity}${bands.length ? `, ${bands.length} multi-day ${bands.length === 1 ? 'event' : 'events'}` : ''}`} title={activity} aria-pressed={chosen} onClick={() => { setSelected(date); setScrollRequest(date); }} sx={{ position: 'relative', minWidth: 0, p: 0, height: 36, fontSize: '0.8125rem', borderRadius: 0, color: isToday ? '#123136' : date.getMonth() === month.getMonth() ? 'text.primary' : 'text.secondary', bgcolor: theme => isToday ? '#7fbcc2' : alpha(theme.palette.primary.main, intensity), backgroundImage: theme => isToday && count ? `linear-gradient(${alpha(theme.palette.primary.main, intensity)}, ${alpha(theme.palette.primary.main, intensity)})` : 'none', outline: chosen ? '1px dashed' : 'none', outlineColor: isToday ? '#123136' : 'text.primary', outlineOffset: '-3px', '&:hover': { bgcolor: theme => isToday ? '#a0d0d4' : alpha(theme.palette.primary.main, Math.max(intensity, 0.15)) } }}>
              {bands.map(({ lane, color, isStart, isEnd }) => <Box key={lane} component="span" aria-hidden="true" sx={{ position: 'absolute', top: lane * 2, left: 0, right: 0, height: 2, bgcolor: color, pointerEvents: 'none' }}>
                {isStart && <Box component="span" sx={{ position: 'absolute', left: 0, top: 0, width: 2, height: 15, bgcolor: color }} />}
                {isEnd && <Box component="span" sx={{ position: 'absolute', right: 0, top: 0, width: 2, height: 15, bgcolor: color }} />}
              </Box>)}
              {hasBirthday && <Box component="span" aria-hidden="true" sx={{ position: 'absolute', top: 1, right: 1, fontSize: 11, lineHeight: 1, zIndex: 1, pointerEvents: 'none' }}>🎉</Box>}
              {recurring.length > 0 && <Box component="span" aria-hidden="true" sx={{ position: 'absolute', top: 3, right: hasBirthday ? 14 : 3, maxWidth: hasBirthday ? '55%' : '80%', display: 'flex', flexWrap: 'wrap', justifyContent: 'flex-end', gap: '1px', zIndex: 1, pointerEvents: 'none' }}>
                {recurring.map(series => <Box key={series} component="span" sx={{ width: 5, height: 5, borderRadius: '50%', bgcolor: spanColorByEvent.get(series) ?? spanColors[0] }} />)}
              </Box>}
              {date.getDate()}
            </Button>;
          })}
        </Box>
      </Box>
      <Box ref={agendaRef} sx={{ flex: 1, minHeight: 0, overflowY: 'auto', px: 2, pb: 2 }}>
        {error && <Alert severity="error" sx={{ my: 2, fontSize: '0.8125rem' }}>{error}</Alert>}
        {loading && <Box sx={{ py: 2 }}><CircularProgress size={24} aria-label="Loading calendar" /></Box>}
        {!loading && !error && <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, color: 'text.secondary' }}>
          <Box sx={{ flex: 1, borderTop: 2, borderColor: 'divider' }} />
          <Typography variant="caption" sx={{ opacity: 0.7 }}>{gridStart.getDate()} {new Intl.DateTimeFormat(undefined, { month: 'short' }).format(gridStart)}</Typography>
          <Box sx={{ flex: 1, borderTop: 2, borderColor: 'divider' }} />
        </Box>}
        {!loading && !error && agendaEntries.length === 0 && <Typography variant="body2" color="text.secondary" sx={{ mt: 2 }}>No events in this period.</Typography>}
        {!loading && agendaDays.map(({ events, date }) => {
          const key = dayKey(date);
          const weekStart = new Date(date); weekStart.setDate(date.getDate() - date.getDay());
          const week = dayKey(weekStart);
          const showWeekDivider = !!lastWeek && week !== lastWeek;
          lastWeek = week;
          const emphasizeWeek = showWeekDivider && !nextMonthDividerShown && weekStart.getFullYear() === nextMonth.getFullYear() && weekStart.getMonth() === nextMonth.getMonth();
          if (emphasizeWeek) nextMonthDividerShown = true;
          const relativeHeading = key === dayKey(today) ? 'TODAY' : key === dayKey(tomorrow) ? 'TOMORROW' : undefined;
          const day = date.getDate();
          const monthName = new Intl.DateTimeFormat(undefined, { month: 'short' }).format(date);
          const weekday = new Intl.DateTimeFormat(undefined, { weekday: 'short' }).format(date);
          return <React.Fragment key={key}>
            {showWeekDivider && <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, color: 'text.secondary' }}>
              <Box sx={{ flex: 1, borderTop: emphasizeWeek ? 3 : 2, borderColor: emphasizeWeek ? 'text.secondary' : 'divider' }} />
              <Typography variant="caption" sx={{ fontSize: emphasizeWeek ? '0.875rem' : undefined, opacity: emphasizeWeek ? 1 : 0.7, fontWeight: emphasizeWeek ? 700 : 400, color: emphasizeWeek ? 'text.primary' : 'inherit' }}>{weekStart.getDate()} {new Intl.DateTimeFormat(undefined, { month: 'short' }).format(weekStart)}</Typography>
              <Box sx={{ flex: 1, borderTop: emphasizeWeek ? 3 : 2, borderColor: emphasizeWeek ? 'text.secondary' : 'divider' }} />
            </Box>}
            <Box ref={(element: HTMLDivElement | null) => { if (element) dayRefs.current.set(key, element); else dayRefs.current.delete(key); }} sx={{ position: 'relative' }}>
              {flashingDay?.key === key && <DayOutline key={flashingDay.sequence} />}
              <Typography variant="subtitle2" sx={{ fontSize: '0.875rem', fontWeight: 700, mb: 1 }}>
                {day} {monthName} <Box component="span" sx={{ fontWeight: 400 }}>({weekday}{relativeHeading ? ` - ${relativeHeading}` : ''})</Box>
              </Typography>
              {events.map((event, index) => {
                const start = eventStart(event);
                const time = event.start?.date ? 'All day' : dayKey(start) !== key ? 'Continues' : new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(start);
                const eventEndDay = eventLastDay(event);
                const span = eventEndDay && eventEndDay > start && dayKey(eventEndDay) !== dayKey(start)
                  ? `${new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: eventEndDay.getFullYear() !== start.getFullYear() ? 'numeric' : undefined }).format(start)}–${new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: eventEndDay.getFullYear() !== start.getFullYear() ? 'numeric' : undefined }).format(eventEndDay)}`
                  : undefined;
                return <Box key={eventKey(event) || index} sx={{ display: 'flex', alignItems: 'stretch', pb: 1.5 }}>
                  <Typography variant="body2" sx={{ ...eventTextStyle, width: 59, flexShrink: 0, whiteSpace: 'nowrap' }}>{time}</Typography>
                  <Box sx={{ borderLeft: 6, borderColor: spanColorByEvent.get(eventColorKey(event) ?? '') ?? 'primary.main', pl: 1, minWidth: 0, flex: 1 }}>
                    <EventText summary={`${event.summary || '(No title)'}${span ? ` (${span})` : ''}`} location={event.location} htmlLink={event.htmlLink} />
                  </Box>
                </Box>;
              })}
            </Box>
          </React.Fragment>;
        })}
      </Box>
    </Box>
  </Box>;
}
