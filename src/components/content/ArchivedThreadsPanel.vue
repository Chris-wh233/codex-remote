<template>
  <section class="archived-panel">
    <header class="archived-toolbar">
      <label class="archived-search">
        <IconTablerSearch class="archived-search-icon" />
        <input
          v-model="searchQuery"
          class="archived-search-input"
          type="search"
          :placeholder="t('Search archived threads')"
        >
      </label>
      <button
        class="archived-refresh"
        type="button"
        :title="t('Refresh archived threads')"
        :disabled="isLoading"
        @click="loadArchivedThreads(true)"
      >
        <IconTablerArrowBackUp class="archived-refresh-icon" :class="{ 'is-loading': isLoading }" />
      </button>
    </header>

    <p v-if="loadError" class="archived-error" role="alert">{{ loadError }}</p>
    <p v-if="isLoading && !hasLoaded" class="archived-state">{{ t('Loading archived threads...') }}</p>
    <p v-else-if="hasLoaded && filteredGroups.length === 0" class="archived-state">
      {{ searchQuery.trim() ? t('No matching archived threads') : t('No archived threads') }}
    </p>

    <div v-else class="archived-groups">
      <section v-for="group in filteredGroups" :key="group.projectName" class="archived-group">
        <header class="archived-group-header">
          <IconTablerFolder class="archived-group-icon" />
          <h2 class="archived-group-title">{{ group.projectName }}</h2>
          <span class="archived-group-count">{{ group.threads.length }}</span>
        </header>

        <ul class="archived-thread-list">
          <li v-for="thread in group.threads" :key="thread.id" class="archived-thread-row">
            <div class="archived-thread-main">
              <h3 class="archived-thread-title">{{ thread.title }}</h3>
              <p v-if="thread.preview" class="archived-thread-preview">{{ thread.preview }}</p>
              <p class="archived-thread-meta" :title="thread.cwd">
                <span>{{ thread.cwd || t('Projectless') }}</span>
                <span>{{ formatUpdatedAt(thread.updatedAtIso) }}</span>
              </p>
            </div>
            <div class="archived-thread-actions">
              <button
                class="archived-restore"
                type="button"
                :disabled="restoringByThreadId[thread.id] === true || deletingByThreadId[thread.id] === true"
                :title="t('Restore thread')"
                @click="restoreThread(thread)"
              >
                <IconTablerArrowBackUp class="archived-restore-icon" />
                <span>{{ restoringByThreadId[thread.id] ? t('Restoring...') : t('Restore') }}</span>
              </button>
              <button
                class="archived-delete"
                type="button"
                :data-confirming="deleteConfirmThreadId === thread.id ? 'true' : 'false'"
                :disabled="restoringByThreadId[thread.id] === true || deletingByThreadId[thread.id] === true"
                :title="deleteConfirmThreadId === thread.id ? t('Confirm permanent delete') : t('Delete permanently')"
                @click="deleteThreadPermanently(thread)"
              >
                <IconTablerTrash class="archived-delete-icon" />
                <span>{{ deletingByThreadId[thread.id] ? t('Deleting...') : deleteConfirmThreadId === thread.id ? t('Confirm') : t('Delete') }}</span>
              </button>
            </div>
          </li>
        </ul>
      </section>

      <button
        v-if="nextCursor"
        class="archived-load-more"
        type="button"
        :disabled="isLoading"
        @click="loadArchivedThreads(false)"
      >
        {{ isLoading ? t('Loading...') : t('Load more') }}
      </button>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { deleteArchivedThread, getArchivedThreadGroupsPage, unarchiveThread } from '../../api/codexGateway'
import { useUiLanguage } from '../../composables/useUiLanguage'
import type { UiProjectGroup, UiThread } from '../../types/codex'
import IconTablerArrowBackUp from '../icons/IconTablerArrowBackUp.vue'
import IconTablerFolder from '../icons/IconTablerFolder.vue'
import IconTablerSearch from '../icons/IconTablerSearch.vue'
import IconTablerTrash from '../icons/IconTablerTrash.vue'

const emit = defineEmits<{
  restored: [thread: UiThread]
}>()
const props = defineProps<{
  refreshRevision: number
}>()

const { t } = useUiLanguage()
const ARCHIVED_REFRESH_DEBOUNCE_MS = 220
const groups = ref<UiProjectGroup[]>([])
const nextCursor = ref<string | null>(null)
const searchQuery = ref('')
const isLoading = ref(false)
const hasLoaded = ref(false)
const loadError = ref('')
const restoringByThreadId = ref<Record<string, boolean>>({})
const deletingByThreadId = ref<Record<string, boolean>>({})
const deleteConfirmThreadId = ref('')
let refreshTimer: number | null = null
let refreshPending = false

const filteredGroups = computed(() => {
  const query = searchQuery.value.trim().toLowerCase()
  if (!query) return groups.value
  return groups.value.flatMap((group) => {
    const threads = group.threads.filter((thread) => (
      group.projectName.toLowerCase().includes(query)
      || thread.title.toLowerCase().includes(query)
      || thread.preview.toLowerCase().includes(query)
      || thread.cwd.toLowerCase().includes(query)
    ))
    return threads.length > 0 ? [{ ...group, threads }] : []
  })
})

function mergeThreadGroupPages(previous: UiProjectGroup[], incoming: UiProjectGroup[]): UiProjectGroup[] {
  const threadById = new Map<string, UiThread>()
  for (const group of [...previous, ...incoming]) {
    for (const thread of group.threads) threadById.set(thread.id, thread)
  }

  const threadsByProject = new Map<string, UiThread[]>()
  for (const thread of threadById.values()) {
    const projectThreads = threadsByProject.get(thread.projectName) ?? []
    projectThreads.push(thread)
    threadsByProject.set(thread.projectName, projectThreads)
  }

  return Array.from(threadsByProject.entries())
    .map(([projectName, threads]) => ({
      projectName,
      threads: threads.sort((first, second) => Date.parse(second.updatedAtIso) - Date.parse(first.updatedAtIso)),
    }))
    .sort((first, second) => Date.parse(second.threads[0]?.updatedAtIso ?? '') - Date.parse(first.threads[0]?.updatedAtIso ?? ''))
}

function removeThread(threadId: string): void {
  groups.value = groups.value.flatMap((group) => {
    const threads = group.threads.filter((thread) => thread.id !== threadId)
    return threads.length > 0 ? [{ ...group, threads }] : []
  })
}

async function loadArchivedThreads(reset: boolean): Promise<void> {
  if (isLoading.value) return
  isLoading.value = true
  loadError.value = ''
  try {
    const page = await getArchivedThreadGroupsPage(reset ? null : nextCursor.value)
    groups.value = reset ? page.groups : mergeThreadGroupPages(groups.value, page.groups)
    nextCursor.value = page.nextCursor
    hasLoaded.value = true
    if (reset) deleteConfirmThreadId.value = ''
  } catch (error) {
    loadError.value = error instanceof Error ? error.message : t('Failed to load archived threads')
  } finally {
    isLoading.value = false
    if (refreshPending && refreshTimer === null) queueArchivedRefresh()
  }
}

function queueArchivedRefresh(): void {
  refreshPending = true
  if (refreshTimer !== null || typeof window === 'undefined') return
  refreshTimer = window.setTimeout(() => {
    refreshTimer = null
    if (isLoading.value) return
    refreshPending = false
    void loadArchivedThreads(true)
  }, ARCHIVED_REFRESH_DEBOUNCE_MS)
}

async function restoreThread(thread: UiThread): Promise<void> {
  if (restoringByThreadId.value[thread.id]) return
  restoringByThreadId.value = { ...restoringByThreadId.value, [thread.id]: true }
  loadError.value = ''
  try {
    await unarchiveThread(thread.id)
    removeThread(thread.id)
    if (deleteConfirmThreadId.value === thread.id) deleteConfirmThreadId.value = ''
    emit('restored', thread)
  } catch (error) {
    loadError.value = error instanceof Error ? error.message : t('Failed to restore thread')
  } finally {
    const { [thread.id]: _removed, ...remaining } = restoringByThreadId.value
    restoringByThreadId.value = remaining
  }
}

async function deleteThreadPermanently(thread: UiThread): Promise<void> {
  if (restoringByThreadId.value[thread.id] || deletingByThreadId.value[thread.id]) return
  if (deleteConfirmThreadId.value !== thread.id) {
    deleteConfirmThreadId.value = thread.id
    return
  }

  deletingByThreadId.value = { ...deletingByThreadId.value, [thread.id]: true }
  loadError.value = ''
  try {
    await deleteArchivedThread(thread.id)
    removeThread(thread.id)
    if (deleteConfirmThreadId.value === thread.id) deleteConfirmThreadId.value = ''
  } catch (error) {
    loadError.value = error instanceof Error ? error.message : t('Failed to delete archived thread')
  } finally {
    const { [thread.id]: _removed, ...remaining } = deletingByThreadId.value
    deletingByThreadId.value = remaining
  }
}

function formatUpdatedAt(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(date)
}

onMounted(() => {
  void loadArchivedThreads(true)
})

watch(() => props.refreshRevision, queueArchivedRefresh)

onBeforeUnmount(() => {
  if (refreshTimer !== null) window.clearTimeout(refreshTimer)
})
</script>

<style scoped>
@reference "tailwindcss";

.archived-panel {
  @apply flex h-full min-h-0 w-full flex-col overflow-hidden px-3 pb-3 sm:px-5 sm:pb-5;
}

.archived-toolbar {
  @apply flex shrink-0 items-center gap-2 border-b border-zinc-200 py-3;
}

.archived-search {
  @apply flex min-w-0 max-w-xl flex-1 items-center gap-2 rounded-md border border-zinc-200 bg-white px-3;
}

.archived-search-icon {
  @apply h-4 w-4 shrink-0 text-zinc-400;
}

.archived-search-input {
  @apply h-9 min-w-0 flex-1 border-0 bg-transparent text-sm text-zinc-900 outline-none placeholder:text-zinc-400;
}

.archived-refresh {
  @apply flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-zinc-200 text-zinc-500 transition hover:bg-zinc-100 hover:text-zinc-900 disabled:cursor-wait disabled:opacity-60;
}

.archived-refresh-icon,
.archived-restore-icon,
.archived-delete-icon {
  @apply h-4 w-4;
}

.archived-refresh-icon.is-loading {
  @apply animate-spin;
}

.archived-error {
  @apply mt-3 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700;
}

.archived-state {
  @apply flex flex-1 items-center justify-center text-sm text-zinc-500;
}

.archived-groups {
  @apply min-h-0 flex-1 overflow-y-auto;
}

.archived-group {
  @apply border-b border-zinc-200 py-2;
}

.archived-group-header {
  @apply flex h-9 items-center gap-2 px-2 text-zinc-500;
}

.archived-group-icon {
  @apply h-4 w-4 shrink-0;
}

.archived-group-title {
  @apply min-w-0 flex-1 truncate text-sm font-semibold text-zinc-700;
}

.archived-group-count {
  @apply text-xs tabular-nums;
}

.archived-thread-list {
  @apply m-0 list-none p-0;
}

.archived-thread-row {
  @apply grid min-h-20 grid-cols-[minmax(0,1fr)_auto] items-center gap-3 border-t border-zinc-100 px-2 py-3;
}

.archived-thread-main {
  @apply min-w-0;
}

.archived-thread-title {
  @apply truncate text-sm font-semibold text-zinc-900;
}

.archived-thread-preview {
  @apply mt-1 line-clamp-2 text-sm text-zinc-600;
}

.archived-thread-meta {
  @apply mt-1 flex min-w-0 flex-wrap gap-x-3 gap-y-0.5 text-xs text-zinc-500;
}

.archived-thread-meta span:first-child {
  @apply min-w-0 max-w-full truncate;
}

.archived-restore {
  @apply flex h-8 min-w-24 items-center justify-center gap-1.5 rounded-md border border-zinc-300 px-2.5 text-sm font-medium text-zinc-700 transition hover:bg-zinc-100 hover:text-zinc-950 disabled:cursor-wait disabled:opacity-60;
}

.archived-thread-actions {
  @apply flex shrink-0 items-center gap-2;
}

.archived-delete {
  @apply flex h-8 min-w-24 items-center justify-center gap-1.5 rounded-md border border-rose-200 px-2.5 text-sm font-medium text-rose-600 transition hover:bg-rose-50 hover:text-rose-700 disabled:cursor-wait disabled:opacity-60;
}

.archived-delete[data-confirming='true'] {
  @apply border-rose-600 bg-rose-600 text-white hover:bg-rose-700 hover:text-white;
}

.archived-load-more {
  @apply mx-auto my-4 flex h-9 min-w-28 items-center justify-center rounded-md border border-zinc-300 px-4 text-sm font-medium text-zinc-700 transition hover:bg-zinc-100 disabled:cursor-wait disabled:opacity-60;
}

@media (max-width: 640px) {
  .archived-thread-row {
    @apply grid-cols-1;
  }

  .archived-thread-actions {
    @apply grid w-full grid-cols-2 gap-2;
  }

  .archived-restore,
  .archived-delete {
    @apply min-w-0 w-full;
  }
}
</style>
