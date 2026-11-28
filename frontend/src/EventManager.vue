<script setup>
import { computed, onBeforeUnmount, ref } from 'vue'
import { createEvent, createEvents, deleteEvent, fetchEventOptions, formatEventDate, makeRandomEvents } from './events'

const props = defineProps({ events: Array, month: String, loading: Boolean, loadError: Boolean })
const emit = defineEmits(['opened', 'refresh'])
const dialog = ref(null)
const searchField = ref(null)
const view = ref('list')
const query = ref('')
const options = ref(null)
const optionsError = ref(false)
const loadingOptions = ref(false)
const pending = ref(false)
const confirmation = ref(null)
const message = ref(null)
const ageRatings = [0, 6, 12, 16, 18]
let optionsRequest
let randomBatch

function emptyForm() {
  return { title: '', artist_id: '', venue_id: '', genre_code: '', starts_at: '', ends_at: '', price_rub: 0, age_rating: 0, ticket_quota: 1 }
}

const form = ref(emptyForm())
const venueCapacity = computed(() => options.value?.venues.find(venue => venue.id === form.value.venue_id)?.capacity)
const canCreate = computed(() => !!(options.value?.artists.length && options.value?.venues.length && options.value?.genres.length))
const matches = computed(() => {
  const search = query.value.trim().toLocaleLowerCase('ru')
  return props.events.filter(event => event.title.toLocaleLowerCase('ru').includes(search))
})

function openDialog() {
  view.value = 'list'
  confirmation.value = null
  message.value = null
  options.value = null
  emit('opened')
  dialog.value.showModal()
}

function closeDialog() {
  if (!pending.value) dialog.value.close()
}

function cancelDialog(event) {
  if (pending.value) event.preventDefault()
}

function cancelOptionsRequest() {
  optionsRequest?.abort()
  optionsRequest = null
  loadingOptions.value = false
}

async function loadOptions() {
  cancelOptionsRequest()
  const controller = new AbortController()
  optionsRequest = controller
  optionsError.value = false
  loadingOptions.value = true

  try {
    const results = await fetchEventOptions(controller.signal)
    if (optionsRequest === controller) options.value = results
  } catch {
    if (optionsRequest === controller) optionsError.value = true
  } finally {
    if (optionsRequest === controller) loadingOptions.value = false
  }
}

function changeView(nextView) {
  view.value = nextView
  confirmation.value = null
  message.value = null
  if (nextView === 'create' && !options.value && !loadingOptions.value) loadOptions()
}

function moscowTimestamp(value) {
  return `${value}${value.length === 16 ? ':00' : ''}+03:00`
}

async function submitEvent() {
  if (pending.value || !canCreate.value) return

  const { starts_at, ends_at, ...details } = form.value
  const startsAt = moscowTimestamp(starts_at)
  const endsAt = moscowTimestamp(ends_at)
  if (!(Date.parse(startsAt) < Date.parse(endsAt))) {
    message.value = { error: true, text: 'Окончание должно быть позже начала.' }
    return
  }

  pending.value = true
  message.value = null
  try {
    await createEvent({ ...details, starts_at: startsAt, ends_at: endsAt, status: 'published' })
    form.value = emptyForm()
    message.value = { error: false, text: 'Событие добавлено.' }
    emit('refresh')
  } catch (error) {
    const text = error.code === 'QUOTA_EXCEEDS_CAPACITY'
      ? 'Квота превышает вместимость площадки.'
      : 'Не удалось добавить событие. Проверьте поля и попробуйте снова.'
    message.value = { error: true, text }
  } finally {
    pending.value = false
  }
}

async function addRandomEvents() {
  if (pending.value || loadingOptions.value) return
  pending.value = true
  confirmation.value = null
  message.value = null

  try {
    if (!randomBatch) {
      options.value ??= await fetchEventOptions()
      const venues = options.value.venues.filter(venue => venue.capacity >= 1)
      if (!canCreate.value || venues.length === 0) {
        message.value = { error: true, text: 'Нужен хотя бы один артист и площадка с ненулевой вместимостью.' }
        return
      }

      const key = Array.from(crypto.getRandomValues(new Uint32Array(4)), value => value.toString(16).padStart(8, '0')).join('')
      randomBatch = { key, events: makeRandomEvents({ ...options.value, venues }, props.month) }
    }

    await createEvents(randomBatch.events, randomBatch.key)
    randomBatch = null
    view.value = 'list'
    query.value = ''
    message.value = { error: false, text: 'Добавлено 10 тестовых событий.' }
    emit('refresh')
  } catch (error) {
    if (error.status >= 400 && error.status < 500) randomBatch = null
    message.value = { error: true, text: 'Не удалось добавить тестовые события. Попробуйте снова.' }
  } finally {
    pending.value = false
  }
}

function confirmDelete(event) {
  confirmation.value = event.id
  message.value = null
}

async function removeEvent(event) {
  if (pending.value) return

  pending.value = true
  message.value = null
  try {
    await deleteEvent(event.id)
    confirmation.value = null
    message.value = { error: false, text: 'Событие удалено.' }
    emit('refresh')
    searchField.value?.focus()
  } catch (error) {
    if (error.status === 404) {
      confirmation.value = null
      message.value = { error: true, text: 'Событие уже удалено.' }
      emit('refresh')
    } else {
      const text = error.code === 'RESOURCE_IN_USE'
        ? 'У события есть бронирования. Бэкенд запрещает его удалять.'
        : 'Не удалось удалить событие. Попробуйте снова.'
      message.value = { error: true, text }
    }
  } finally {
    pending.value = false
  }
}

onBeforeUnmount(cancelOptionsRequest)
</script>

<template>
  <button class="events-launch" type="button" aria-haspopup="dialog" @click="openDialog">События</button>

  <dialog ref="dialog" class="events-dialog" aria-labelledby="events-title" @cancel="cancelDialog" @close="cancelOptionsRequest">
    <div class="events-heading">
      <h2 id="events-title">События</h2>
      <button type="button" :disabled="pending" @click="closeDialog">Закрыть</button>
    </div>

    <div class="events-views" aria-label="Разделы событий">
      <button type="button" :aria-pressed="view === 'list'" :disabled="pending" @click="changeView('list')">Список</button>
      <button type="button" :aria-pressed="view === 'create'" :disabled="pending" @click="changeView('create')">Добавить событие</button>
      <button type="button" :disabled="pending || loadingOptions" @click="addRandomEvents">Добавить 10 случайных</button>
    </div>

    <p v-if="message" class="events-message" :role="message.error ? 'alert' : 'status'">{{ message.text }}</p>

    <section v-if="view === 'list'" aria-label="Список событий">
      <label class="events-field">Поиск по названию
        <input ref="searchField" v-model="query" type="search" :disabled="pending" @input="confirmation = null" />
      </label>
      <p v-if="loading" role="status">Загружаем события…</p>
      <div v-else-if="loadError">
        <p>Не удалось загрузить список.</p>
        <button type="button" @click="emit('refresh')">Повторить</button>
      </div>
      <p v-else-if="matches.length === 0">{{ query.trim() ? 'Ничего не найдено.' : 'Событий пока нет.' }}</p>
      <ul v-else class="events-list">
        <li v-for="event in matches" :key="event.id">
          <div class="event-details">
            <strong>{{ event.title }}</strong>
            <time :datetime="event.startsAt">{{ formatEventDate(event.startsAt) }} МСК</time>
          </div>
          <div v-if="confirmation === event.id" class="event-confirm" role="group" :aria-label="`Удалить ${event.title}?`">
            <span>Удалить?</span>
            <button type="button" :disabled="pending" @click="removeEvent(event)">Да</button>
            <button type="button" :disabled="pending" @click="confirmation = null">Отмена</button>
          </div>
          <button v-else type="button" :disabled="pending" :aria-label="`Удалить ${event.title}`" @click="confirmDelete(event)">Удалить</button>
        </li>
      </ul>
    </section>

    <section v-else aria-label="Добавление события">
      <p v-if="loadingOptions" role="status">Загружаем справочники…</p>
      <div v-else-if="optionsError">
        <p>Не удалось загрузить справочники.</p>
        <button type="button" @click="loadOptions">Повторить</button>
      </div>
      <p v-else-if="!canCreate">Для добавления события в базе нужны хотя бы один артист и одна площадка.</p>
      <form v-else @submit.prevent="submitEvent">
        <fieldset :disabled="pending">
          <label class="events-field events-wide">Название
            <input v-model.trim="form.title" required maxlength="250" />
          </label>
          <label class="events-field">Артист
            <select v-model="form.artist_id" required>
              <option value="" disabled>Выберите артиста</option>
              <option v-for="artist in options.artists" :key="artist.id" :value="artist.id">{{ artist.name }}</option>
            </select>
          </label>
          <label class="events-field">Площадка
            <select v-model="form.venue_id" required>
              <option value="" disabled>Выберите площадку</option>
              <option v-for="venue in options.venues" :key="venue.id" :value="venue.id">{{ venue.name }}</option>
            </select>
          </label>
          <label class="events-field">Жанр
            <select v-model="form.genre_code" required>
              <option value="" disabled>Выберите жанр</option>
              <option v-for="genre in options.genres" :key="genre.code" :value="genre.code">{{ genre.name }}</option>
            </select>
          </label>
          <label class="events-field">Возраст
            <select v-model="form.age_rating" required>
              <option v-for="rating in ageRatings" :key="rating" :value="rating">{{ rating }}+</option>
            </select>
          </label>
          <label class="events-field">Начало (МСК, UTC+3)
            <input v-model="form.starts_at" type="datetime-local" required />
          </label>
          <label class="events-field">Окончание (МСК, UTC+3)
            <input v-model="form.ends_at" type="datetime-local" required />
          </label>
          <label class="events-field">Цена билета, ₽
            <input v-model.number="form.price_rub" type="number" min="0" max="2147483647" required />
          </label>
          <label class="events-field">Квота билетов
            <input v-model.number="form.ticket_quota" type="number" min="1" :max="venueCapacity ?? 2147483647" required />
          </label>
          <button type="submit" class="events-primary events-wide">Сохранить событие</button>
        </fieldset>
      </form>
    </section>
  </dialog>
</template>

<style scoped>
.events-launch {
  position: fixed;
  z-index: 6;
  bottom: 8px;
  left: 12px;
  padding: 5px 9px;
  border: 1px solid var(--paper);
  background: var(--ink);
  color: var(--paper);
  font-size: .82rem;
  cursor: pointer;
}

.events-dialog {
  width: min(600px, calc(100% - 24px));
  max-height: calc(100dvh - 24px);
  padding: clamp(14px, 3vw, 24px);
  border: 2px solid var(--ink);
  background: var(--paper);
  color: var(--ink);
  font-size: .85rem;
}

.events-dialog::backdrop { background: #151411aa; }

.events-heading, .events-views, .event-confirm {
  display: flex;
  align-items: center;
  gap: 8px;
}

.events-heading { justify-content: space-between; gap: 12px; }
.events-heading h2 { margin: 0; font-size: 1.5rem; }
.events-views { flex-wrap: wrap; margin-block: 14px; }
.events-message { padding: 8px; border: 1px solid var(--rule); }
.events-dialog [role='alert'] { border-left: 4px solid var(--ink); }

.events-dialog button, .events-dialog input, .events-dialog select {
  padding: 6px 8px;
  border: 1px solid var(--ink);
  border-radius: 0;
  background: var(--paper);
  color: inherit;
  font: inherit;
}

.events-dialog button { cursor: pointer; }
.events-dialog button:disabled { cursor: default; opacity: .55; }
.events-dialog button[aria-pressed='true'], .events-dialog .events-primary { background: var(--ink); color: var(--paper); }

.events-dialog fieldset {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
  min-width: 0;
  margin: 0;
  padding: 0;
  border: 0;
}

.events-field { display: grid; min-width: 0; gap: 4px; }
.events-field input, .events-field select { width: 100%; min-width: 0; }
.events-wide { grid-column: 1 / -1; }

.events-list { max-height: min(48dvh, 360px); margin: 12px 0 0; padding: 0; overflow: auto; list-style: none; }
.events-list li { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 8px 0; border-top: 1px solid var(--rule); }
.event-details { display: grid; min-width: 0; gap: 3px; overflow-wrap: anywhere; }
.event-details time { font-size: .76rem; }
.event-confirm { flex-wrap: wrap; }

@media (max-width: 460px) {
  .events-dialog fieldset { grid-template-columns: 1fr; }
}
</style>
