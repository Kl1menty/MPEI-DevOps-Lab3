export const days = [
  { short: 'Пн', full: 'Понедельник' },
  { short: 'Вт', full: 'Вторник' },
  { short: 'Ср', full: 'Среда' },
  { short: 'Чт', full: 'Четверг' },
  { short: 'Пт', full: 'Пятница' },
  { short: 'Сб', full: 'Суббота' },
  { short: 'Вс', full: 'Воскресенье' },
]

const DAY_INDEX = { Mon: 0, Tue: 1, Wed: 2, Thu: 3, Fri: 4, Sat: 5, Sun: 6 }
const moscowTime = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Moscow',
  year: 'numeric',
  month: '2-digit',
  weekday: 'short',
  hour: '2-digit',
  hourCycle: 'h23',
})
const monthName = new Intl.DateTimeFormat('ru', {
  timeZone: 'UTC',
  month: 'long',
  year: 'numeric',
})
const eventDate = new Intl.DateTimeFormat('ru', {
  timeZone: 'Europe/Moscow',
  dateStyle: 'medium',
  timeStyle: 'short',
})
const eventPlural = new Intl.PluralRules('ru')
const eventForms = { one: 'событие', few: 'события', many: 'событий', other: 'события' }

export function formatHour(hour) {
  return `${String(hour).padStart(2, '0')}:00`
}

export function eventCount(count) {
  return `${count} ${eventForms[eventPlural.select(count)]}`
}

export function monthLabel(month) {
  const label = monthName.format(new Date(`${month}-01T00:00:00Z`))
  return label.charAt(0).toUpperCase() + label.slice(1)
}

export function formatEventDate(timestamp) {
  return eventDate.format(new Date(timestamp))
}

function toMoscowSlot(event) {
  const start = new Date(event.starts_at)
  if (Number.isNaN(start.getTime())) {
    throw new Error('Invalid event start time')
  }

  const parts = Object.fromEntries(moscowTime.formatToParts(start).map(({ type, value }) => [type, value]))
  return {
    id: event.id,
    title: event.title,
    startsAt: event.starts_at,
    month: `${parts.year.padStart(4, '0')}-${parts.month}`,
    hour: Number(parts.hour),
    day: DAY_INDEX[parts.weekday],
  }
}

async function requestApi(path, options) {
  const response = await fetch(`/api/v1/${path}`, options)
  if (!response.ok) {
    const body = await response.json().catch(() => null)
    throw Object.assign(new Error(`HTTP ${response.status}`), {
      status: response.status,
      code: body?.error?.code,
    })
  }

  if (response.status !== 204) return response.json()
}

async function fetchPages(path, signal, sort) {
  const pageSize = 100
  const entries = new Map()

  for (let page = 1; ; page += 1) {
    const query = new URLSearchParams({ page, page_size: pageSize, sort })
    const { data, meta } = await requestApi(`${path}?${query}`, { signal })

    if (!Array.isArray(data) || !Number.isInteger(meta?.total) || meta.total < 0) {
      throw new Error(`Invalid ${path} page`)
    }

    for (const entry of data) entries.set(entry.id, entry)
    if (data.length === 0 || page * pageSize >= meta.total) break
  }

  return Array.from(entries.values())
}

export async function fetchEventSlots(signal) {
  return (await fetchPages('events', signal, 'starts_at')).map(toMoscowSlot)
}

export async function fetchEventOptions(signal) {
  const [artists, venues, genres] = await Promise.all([
    fetchPages('artists', signal, 'name'),
    fetchPages('venues', signal, 'name'),
    requestApi('meta/genres', { signal }),
  ])
  return { artists, venues, genres: genres.data }
}

export function createEvent(event) {
  return requestApi('events', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(event),
  })
}

function calendarDate(year, month, day, hour = 0, minute = 0) {
  const date = new Date(0)
  date.setUTCFullYear(year, month, day)
  date.setUTCHours(hour, minute)
  return date
}

export function makeRandomEvents({ artists, venues, genres }, requestedMonth) {
  const now = Object.fromEntries(moscowTime.formatToParts(new Date()).map(({ type, value }) => [type, value]))
  const [year, month] = (requestedMonth || `${now.year}-${now.month}`).split('-').map(Number)
  const daysInMonth = calendarDate(year, month, 0).getUTCDate()
  const random = size => Math.floor(Math.random() * size)
  const choose = items => items[random(items.length)]
  const timestamp = date => `${date.toISOString().slice(0, 19)}+03:00`

  return Array.from({ length: 10 }, (_, index) => {
    const genre = choose(genres)
    const date = 1 + random(daysInMonth)
    const hour = 9 + random(13)
    const minutes = 15 * random(4)
    const start = calendarDate(year, month - 1, date, hour, minutes)
    const end = new Date(start.getTime() + (60 + 30 * random(3)) * 60000)

    return {
      title: `Тестовое событие ${index + 1} · ${genre.name}`,
      artist_id: choose(artists).id,
      venue_id: choose(venues).id,
      genre_code: genre.code,
      starts_at: timestamp(start),
      ends_at: timestamp(end),
      price_rub: 0,
      age_rating: 0,
      ticket_quota: 1,
      status: 'published',
    }
  })
}

export function createEvents(events, idempotencyKey) {
  return requestApi('events/bulk', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Idempotency-Key': idempotencyKey },
    body: JSON.stringify({ dry_run: false, operations: events.map(fields => ({ op: 'create', fields })) }),
  })
}

export function deleteEvent(id) {
  return requestApi(`events/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

export function buildHeatmap(slots, month) {
  const cells = Array.from({ length: 24 }, () => Array(7).fill(0))
  let max = 0

  for (const slot of slots) {
    if (month && slot.month !== month) continue
    const count = ++cells[slot.hour][slot.day]
    max = Math.max(max, count)
  }

  return { cells, max }
}
